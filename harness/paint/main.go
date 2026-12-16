// agent1-paint: bat paints Claude Code's replies as Pandoc Markdown.
//
// Claude Code's MessageDisplay hook hands `agent1-paint hook` a few finished
// lines of a reply at a time. bat colors them with the Pandoc Markdown syntax
// and the pandoc-dark theme carried in this program, and the colored lines go
// back as displayContent. bat only colors: every marker stays on screen.
// Display only: the transcript and the model keep the original text.
//
// The painter holds a reply back until its last batch, then runs the reply
// pipeline (pipeline.go) on the whole of it and shows it once: programs fix
// what they can, lint what is left, and format it within 80 characters. A
// reply that lint still faults is not shown, because the Stop hook
// (`hook.ts reply`) sends it back for a rewrite; `agent1-paint lint` gives
// that hook the same findings.
//
// One thing bat cannot do alone:
//   - Stop Claude Code reading the painted text as Markdown once more and
//     eating the markers. Each marker character gets a backslash, which
//     Claude Code removes again when it draws the line.
//
// A tool that is missing is skipped, and bat missing leaves the reply
// unpainted. Bad input or the switch off prints nothing and exits 0, and
// Claude Code shows the reply as it came.
package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"os/signal"
	"syscall"
	"time"
)

//go:embed bat/syntaxes/Pandoc.sublime-syntax bat/themes/pandoc-dark.tmTheme
var assets embed.FS

var short = fmt.Sprintf(`usage: agent1-paint hook|lint|on|off|markers|status|show|help

Shows each Claude Code reply once, when it is complete: fixed, linted,
formatted within 80 characters and painted by bat as Pandoc Markdown,
with the mark extension on: ==text== is a highlight. Color spans paint
words in true color: [text]{.red} by name, one of
%s,
or [text]{color=#ff8800} by hex. Color divs, ::: {.red} or
::: {color=#ff8800}, paint all the text inside them, with no bar.

  hook     handle one MessageDisplay event: JSON on stdin, JSON on stdout
  lint     print what no program could fix in the reply on stdin, as JSON
  on, off  turn painting on or off, from the next reply (/paint on|off)
  markers  show|hide: keep the Markdown markers (** * > and the rest) or render
           them away; hidden by default
  status   say whether it is on, markers too, and whether bat is found
  show     print every Markdown example raw, then as itself, for Claude to
           repeat; show GROUP for one group, show --html for the web page
  selftest run    print the steps the main Claude follows: rounds, fixes
  selftest round  run one round in a new Rex tab with its own Claude, wait
                  up to 10 min for its result, close the tab, print it
  selftest guide  print the steps that round's Claude follows
  help     long help

  -h, --help  this text

example: agent1-paint status
`, colorWords())

var long = short + `
A bare call prints this usage and exits 1; hook, lint, on, off, markers,
status, show and selftest run, round and guide.

Files
  read     ~/.local/state/agent1/paint.json   {"enabled": bool, "markers": "show"|"hide"};
                                              absent means on and hidden
  written  ~/.local/state/agent1/paint.json   by on, off and markers
           ~/.cache/agent1/paint/bat/         the syntax, the theme and bat's
                                              compiled cache, rebuilt when this
                                              program's copy changes
           ~/.cache/agent1/paint/show.html    the page show builds and opens
           ~/.cache/agent1/paint/state/       a reply held until it ends
                                              (removed then, or after 1 h), and
                                              one not shown because it is sent
                                              back for a rewrite
  read     ~/.local/state/agent1/sessions/<session_id>.reply.json
                                              the Stop hook's verdict on the
                                              last reply: block or show

Programs run when installed, skipped when not: rumdl (fix, lint), panache
(lint, format), bat (color).

Environment
  HOME     where the files above live
  PATH     where bat, rumdl and panache are looked up

Exit codes
  0  done; for hook also "left unpainted" (off, bat missing, bad input)
  1  bare call, unknown command, or on/off could not write the switch
`

func home(parts ...string) string {
	dir, _ := os.UserHomeDir()
	return filepath.Join(append([]string{dir}, parts...)...)
}

func switchPath() string { return home(".local", "state", "agent1", "paint.json") }
func cacheDir() string   { return home(".cache", "agent1", "paint") }

// settings is the switch file: whether the painter runs, and whether it
// shows the Markdown markers. Absent or malformed means on and hidden.
type settings struct {
	Enabled *bool  `json:"enabled,omitempty"`
	Markers string `json:"markers,omitempty"`
}

func readSettings() settings {
	var config settings
	if data, err := os.ReadFile(switchPath()); err == nil {
		_ = json.Unmarshal(data, &config)
	}
	return config
}

func writeSettings(config settings) error {
	if err := os.MkdirAll(filepath.Dir(switchPath()), 0o755); err != nil {
		return err
	}
	data, _ := json.MarshalIndent(config, "", "  ")
	return os.WriteFile(switchPath(), append(data, '\n'), 0o644)
}

func enabled() bool {
	config := readSettings()
	return config.Enabled == nil || *config.Enabled
}

func setEnabled(on bool) error {
	config := readSettings()
	config.Enabled = &on
	return writeSettings(config)
}

// markersHidden: the reply is rendered, its Markdown markers left out.
func markersHidden() bool { return readSettings().Markers != "show" }

// batEnv writes the carried syntax and theme under the cache folder and has
// bat compile them, once per version of this program's copy. It returns the
// environment that points bat at that private setup, so the user's own bat
// config is neither read nor changed.
func batEnv() ([]string, error) {
	root := filepath.Join(cacheDir(), "bat")
	sum := sha256.New()
	files := map[string][]byte{}
	err := fs.WalkDir(assets, "bat", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		data, err := assets.ReadFile(path)
		files[path] = data
		sum.Write([]byte(path))
		sum.Write(data)
		return err
	})
	if err != nil {
		return nil, err
	}
	version, _ := exec.Command("bat", "--version").Output()
	sum.Write(version) // a new bat cannot read an old bat's cache
	env := []string{"BAT_CONFIG_DIR=" + root, "BAT_CACHE_PATH=" + filepath.Join(root, "cache"),
		"COLORTERM=truecolor"}
	for _, pair := range os.Environ() { // the user's own bat settings stay out
		if !strings.HasPrefix(pair, "BAT_") && !strings.HasPrefix(pair, "COLORTERM=") {
			env = append(env, pair)
		}
	}
	stamp, want := filepath.Join(root, "stamp"), hex.EncodeToString(sum.Sum(nil))
	if have, _ := os.ReadFile(stamp); string(have) == want {
		return env, nil
	}
	for path, data := range files {
		dest := filepath.Join(cacheDir(), path)
		if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
			return nil, err
		}
		if err := os.WriteFile(dest, data, 0o644); err != nil {
			return nil, err
		}
	}
	build := exec.Command("bat", "cache", "--build")
	build.Env, build.Dir = env, "/" // not from a folder that holds a `cache` folder
	if out, err := build.CombinedOutput(); err != nil {
		return nil, fmt.Errorf("bat cache --build: %v: %s", err, out)
	}
	return env, os.WriteFile(stamp, []byte(want), 0o644)
}

var (
	fence   = regexp.MustCompile("^\\s*(```+|~~~+)[^`]*$")
	divOpen = regexp.MustCompile(`^\s*:::+\s*[^\s:]`) // not a longer bare closer: ::::: closes
	divEnd  = regexp.MustCompile(`^\s*:::+\s*$`)
)

// stillOpen returns the lines that opened the blocks still open after lines,
// outermost first. open holds the ones open before them. A code or math
// block hides everything inside it; a div can hold further blocks.
func stillOpen(lines []string, open []string) []string {
	open = append([]string{}, open...)
	for _, line := range lines {
		text, mark, top := strings.TrimSpace(line), fence.FindStringSubmatch(line), ""
		if len(open) > 0 {
			top = strings.TrimSpace(open[len(open)-1])
		}
		switch {
		case top == "$$":
			if text == "$$" {
				open = open[:len(open)-1]
			}
		case strings.HasPrefix(top, "`") || strings.HasPrefix(top, "~"):
			// a closer is a bare fence of the same character, at least as long as the opener's
			if mark != nil && text == mark[1] && mark[1][0] == top[0] && len(mark[1]) >= len(fence.FindStringSubmatch(top)[1]) {
				open = open[:len(open)-1]
			}
		case mark != nil || text == "$$" || divOpen.MatchString(line):
			open = append(open, line)
		case top != "" && divEnd.MatchString(line):
			open = open[:len(open)-1]
		}
	}
	return open
}

// highlightMark is the theme's color for ==highlight== (#fefe01, used for
// nothing else); highlightOn is black text on a yellow background.
const (
	highlightMark = "38;2;254;254;1m"
	highlightOn   = "38;2;0;0;0;48;2;255;215;95m"
)

// paint has bat color lines as if they came after the open lines.
func paint(lines []string, open []string, env []string) ([]string, bool) {
	input := append(append([]string{}, open...), lines...)
	bat := exec.Command("bat", "-l", "Pandoc Markdown", "--theme", "pandoc-dark", "-p",
		"--color=always", "--wrap=never", "--italic-text=always")
	bat.Env, bat.Stdin = env, strings.NewReader(strings.Join(input, "\n")+"\n")
	out, err := bat.Output()
	if err != nil {
		return nil, false
	}
	// bat drops a theme's background, so highlight carries a marker color
	// that becomes black on yellow here.
	out = []byte(strings.ReplaceAll(string(out), highlightMark, highlightOn))
	painted := strings.Split(string(out), "\n")
	if len(painted) < len(open)+len(lines) {
		return nil, false
	}
	if painted = painted[len(open):]; len(painted) < len(lines) {
		return nil, false
	}
	return painted[:len(lines)], true
}

var (
	ansi    = regexp.MustCompile(`\x1b\[[0-9;]*m`)
	url     = regexp.MustCompile(`https?://[^\s<>)\]]+`)
	marker  = regexp.MustCompile("[\\\\`*_#>|~\\[\\]<]")
	urlEdge = regexp.MustCompile(`(https?://[^\s\x1b]+)(\x1b)`)
)

// outside applies change to the stretches of text that pattern does not match.
func outside(pattern *regexp.Regexp, text string, change func(string) string) string {
	var out strings.Builder
	last := 0
	for _, at := range pattern.FindAllStringIndex(text, -1) {
		out.WriteString(change(text[last:at[0]]))
		out.WriteString(text[at[0]:at[1]])
		last = at[1]
	}
	out.WriteString(change(text[last:]))
	return out.String()
}

// escape backslashes the Markdown characters in the text of a painted line,
// not in a color code or a URL. A color code that touches the end of a URL
// would be swallowed with it, so a hair space goes between them.
func escape(line string) string {
	line = outside(ansi, line, func(text string) string {
		return outside(url, text, func(plain string) string {
			return marker.ReplaceAllString(plain, `\$0`)
		})
	})
	return urlEdge.ReplaceAllString(line, "$1 $2")
}

type event struct {
	SessionID string `json:"session_id"`
	MessageID string `json:"message_id"`
	Delta     string `json:"delta"`
	Final     bool   `json:"final"`
}

// maxRewrites is how many times in a row a reply is sent back before it is
// shown anyway. hook.ts keeps the same number.
const maxRewrites = 2

// verdict is what the Stop hook wrote about the last reply it judged: its
// rewrites so far, and that reply's hash and decision, "block" or "show".
type verdict struct {
	Rewrites int    `json:"rewrites"`
	Hash     string `json:"hash"`
	Decision string `json:"decision"`
}

func name(id string) string { return regexp.MustCompile(`[^\w-]`).ReplaceAllString(id, "_") }

func hashOf(text string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(text)))
	return hex.EncodeToString(sum[:])
}

// stopVerdict is absent until the Stop hook has judged one reply of the
// session; a session started before that hook was installed never has one.
func stopVerdict(session string) (verdict, bool) {
	var v verdict
	data, err := os.ReadFile(home(".local", "state", "agent1", "sessions", name(session)+".reply.json"))
	return v, err == nil && json.Unmarshal(data, &v) == nil
}

// sentBack says whether the Stop hook sends text back for a rewrite. When the
// hook has judged this very text, its decision; before that, what it will
// decide: it blocks a reply with findings until maxRewrites in a row. With no
// verdict yet, nothing says the hook runs in this session, so the reply is
// shown rather than risk hiding one that is never sent back.
func sentBack(session, text string) bool {
	v, ok := stopVerdict(session)
	if !ok {
		return false
	}
	if v.Hash == hashOf(text) {
		return v.Decision == "block"
	}
	return v.Rewrites < maxRewrites
}

// withheld is a reply the painter did not show, because lint had findings and
// the Stop hook sends it back, or because the gate failed its question.
type withheld struct {
	Hash   string `json:"hash"`
	Shown  string `json:"shown"`
	Judged bool   `json:"judged,omitempty"`
}

// askHeading finds a question the reply asks the user: a heading led by ❓.
var askHeading = regexp.MustCompile(`(?m)^#{1,6}[ \t]+❓`)

// gateCommand runs the question judge on a reply, the session id appended:
// hook.ts judge-gate prints block or show. Tests replace it.
var gateCommand = []string{"node", "--experimental-strip-types", "--no-warnings",
	home("repos", "agent1", "harness", "hook.ts"), "judge-gate"}

// gateBlocks says whether the question judge fails the question in text, so
// the user never sees it: the Stop hook sends it back. Any error shows it.
func gateBlocks(session, text string) bool {
	if session == "" || !askHeading.MatchString(text) {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	args := append(append([]string{}, gateCommand[1:]...), session)
	cmd := exec.CommandContext(ctx, gateCommand[0], args...)
	cmd.Stdin = strings.NewReader(text)
	got, err := cmd.Output()
	return err == nil && strings.TrimSpace(string(got)) == "block"
}

func show(out io.Writer, text string) {
	var reply bytes.Buffer
	encoder := json.NewEncoder(&reply)
	encoder.SetEscapeHTML(false)
	encoder.Encode(map[string]any{"hookSpecificOutput": map[string]string{
		"hookEventName": "MessageDisplay", "displayContent": text}})
	out.Write(reply.Bytes())
}

// colored has bat paint the whole reply. Unpainted text comes back as it is.
func colored(text string) string {
	raw := restoreCells(text)
	if _, err := exec.LookPath("bat"); err != nil {
		return raw
	}
	env, err := batEnv()
	if err != nil {
		return raw
	}
	hide := markersHidden()
	if hide {
		text = prose(markTables(liftCode(text)))
	} else {
		text = raw
	}
	lines := strings.Split(text, "\n")
	painted, ok := paint(strings.Split(strings.ReplaceAll(text, quoteHeld, ""), "\n"), nil, env)
	if !ok {
		return raw // never the half rendered text, whose added ** would show
	}
	for i := range painted {
		painted[i] = restoreCells(painted[i])
	}
	if hide {
		drawBoxes(painted)
	}
	var out []string
	var open []string
	for i := 0; i < len(painted); i++ {
		line := painted[i]
		if len(open) == 0 {
			if level, text := headingOf(lines, i); level > 0 {
				if hide {
					text = attrsAtEnd.ReplaceAllString(text, "") // {#id .class} is a marker
					text = headingMarks(text)
				}
				out = append(out, headingBox(level, text)...)
				if level <= 2 && !heading.MatchString(lines[i]) {
					open = stillOpen(lines[i:i+2], open)
					i++ // the setext underline is drawn by the box
					continue
				}
				open = stillOpen(lines[i:i+1], open)
				continue
			}
		}
		if hide && fence.MatchString(lines[i]) {
			was := len(open)
			if now := stillOpen(lines[i:i+1], open); len(now) != was {
				open = now // a code block's fence is a marker, hidden with its language, as pandoc does
				continue
			}
		}
		if hide && divFence.MatchString(line) {
			open = stillOpen(lines[i:i+1], open)
			continue // a div's ::: lines are markers too
		}
		if hide {
			line = hideMarkers(line, inCode(open))
			if strings.TrimSpace(ansi.ReplaceAllString(line, "")) == "" && strings.TrimSpace(lines[i]) != "" {
				open = stillOpen(lines[i:i+1], open)
				continue // a line that held only markers, such as $$
			}
		}
		if strings.TrimSpace(line) != "" {
			line = escape(line)
		}
		if hide {
			line = styled(line)
			around, shown := open, strings.TrimSpace(lines[i]) != ""
			if top := len(open) - 1; inCode(open) {
				line = "\x1b[38;2;95;135;95m┃\x1b[0m " + line // the fences are hidden: a green bar marks the code
				if n := strings.Count(open[top], quoteHeld); n > 0 {
					line = quoteBars(n) + line
				}
				around, shown = open[:top], true
			} else if top >= 0 && strings.TrimSpace(open[top]) == "$$" {
				line = "\x1b[38;2;215;135;255m┋\x1b[0m " + line // display math: a dotted magenta bar, unlike code's
				around, shown = open[:top], true
			}
			if div := barDiv(around); div != "" && shown { // a color div colors its text, with no bar of its own
				bar := "│" // thin, as a quote's, in the status color
				if divColor(div) == divGrey {
					bar = "┆" // a div of any other class: dashed, unlike a quote's solid │
				}
				line = "\x1b[38;2;" + divColor(div) + "m" + bar + "\x1b[0m " + line // the div's ::: are hidden: a bar shows where it is
			}
		}
		out = append(out, line)
		open = stillOpen(lines[i:i+1], open)
	}
	return strings.Join(out, "\n")
}

var setextLine = regexp.MustCompile(`^(=+|-+)\s*$`)

// setext reports whether line is a heading's text, underlined by next.
func setext(line, next string) bool {
	return strings.TrimSpace(line) != "" && !heading.MatchString(line) &&
		!strings.HasPrefix(strings.TrimSpace(line), "|") && setextLine.MatchString(next)
}

var heading = regexp.MustCompile(`^(#{1,6})\s+(\S.*?)\s*$`)

// headingOf returns the level and text of the heading at lines[i], or 0.
func headingOf(lines []string, i int) (int, string) {
	if m := heading.FindStringSubmatch(lines[i]); m != nil {
		return len(m[1]), m[2]
	}
	if i+1 < len(lines) && setext(lines[i], lines[i+1]) {
		if strings.TrimSpace(lines[i+1])[0] == '=' {
			return 1, strings.TrimSpace(lines[i])
		}
		return 2, strings.TrimSpace(lines[i])
	}
	return 0, ""
}

// The fills are greys from the 256-color cube: Claude Code rounds a true
// color to it, and a dark purple rounds to a bright one.
// boxStyle draws a heading's box, by level: wider, brighter and filled at
// the top, lighter as the level goes down.
type boxStyle struct {
	color, fill    string // RGB, as "r;g;b"; fill "" for none
	bold           bool
	width          int // inner columns; 0 fits the text
	tl, tr, bl, br string
	h, v           string
}

var boxStyles = []boxStyle{
	{"255;135;255", "", true, 0, "╔", "╗", "╚", "╝", "═", "║"},
	{"135;175;255", "", true, 0, "┏", "┓", "┗", "┛", "━", "┃"},
	{"175;135;215", "", true, 0, "┌", "┐", "└", "┘", "─", "│"},
	{"175;175;215", "", false, 0, "╭", "╮", "╰", "╯", "┄", "┆"},
}

// cols is how many terminal columns text takes: emoji take 2, a variation
// selector none.
func cols(text string) int {
	n := 0
	for _, r := range text {
		switch {
		case r == 0xFE0F:
		case r >= 0x1F000 && r < tokenBase, r == 0x2B50, r >= 0x2600 && r <= 0x27BF, wide(r):
			n += 2
		default:
			n++
		}
	}
	return n
}

// attrsAtEnd finds a heading's {#id .class} attributes, drawn dim.
var attrsAtEnd = regexp.MustCompile(`\s\{[^}]*\}$`)

// headingBox is the three lines that draw a heading of level in its box.
func headingBox(level int, text string) []string {
	st := boxStyles[min(level, len(boxStyles))-1]
	marked := text
	text = unmarked(text) // a span's marks take no columns
	w := max(st.width, cols(text)+2) // each box fits its text
	lead := " "
	if st.fill != "" {
		w += 2 // a filled box gets a little more room, on both sides
		lead = "\u00a0\u00a0"
	}
	fg := "\x1b[38;2;" + st.color + "m"
	body := fg
	if st.bold {
		body = "\x1b[1;38;2;" + st.color + "m"
	}
	if st.fill != "" {
		// one code, as the mod starts a fresh style at each one
		body = strings.TrimSuffix(body, "m") + ";48;2;" + st.fill + "m"
	}
	end := "\x1b[0m"
	// the padding is no-break spaces: the mod trims a run's trailing spaces,
	// and the fill would stop short of the right border
	title, attrs := marked, ""
	if m := attrsAtEnd.FindStringSubmatchIndex(marked); m != nil {
		title, attrs = marked[:m[0]], marked[m[0]:]
	}
	title = headingStyle(title, st.color, st.bold)
	// a span's reset gives the heading its own style back
	title = styled(strings.ReplaceAll(strings.ReplaceAll(title, dimOff, end+body), linkOff, end+body))
	dim := "\x1b[38;2;108;108;108m"
	if st.fill != "" {
		dim = "\x1b[38;2;108;108;108;48;2;" + st.fill + "m"
	}
	mid := escape(fg + st.v + end + body + lead + title + end + dim + attrs +
		strings.Repeat("\u00a0", w-cols(text)-cols(lead)) + end + fg + st.v + end)
	return []string{
		fg + st.tl + strings.Repeat(st.h, w) + st.tr + end,
		mid,
		fg + st.bl + strings.Repeat(st.h, w) + st.br + end,
	}
}

// hook holds a reply back until its last batch, then runs the pipeline on the
// whole of it and shows it once. Nothing is printed while the switch is off,
// and Claude Code then shows the reply as it came.
//
// A reply with findings that the Stop hook sends back is not shown: the
// rewrite takes its place. It is kept, and shown in front of the next reply
// if the Stop hook did not send it back after all - a note before a tool call
// is never judged by that hook.
//
// A reply that asks the user a question (a heading led by ❓) goes through
// the gate first: hook.ts judge-gate runs the question judge, and a question
// it fails is never shown, not even in front of the next reply.
func hook(in io.Reader, out io.Writer) {
	var batch event
	if json.NewDecoder(in).Decode(&batch) != nil || !enabled() {
		return
	}
	stateDir := filepath.Join(cacheDir(), "state")
	os.MkdirAll(stateDir, 0o755)
	held := filepath.Join(stateDir, name(batch.MessageID)+".held")
	before, _ := os.ReadFile(held)
	text := string(before) + batch.Delta
	if !batch.Final {
		if os.WriteFile(held, []byte(text), 0o644) != nil {
			return // cannot hold: this batch is shown as it came
		}
		// an interrupted reply never sends final: drop what it left behind
		old, _ := filepath.Glob(filepath.Join(stateDir, "*.held"))
		for _, path := range old {
			if info, err := os.Stat(path); err == nil && time.Since(info.ModTime()) > time.Hour {
				os.Remove(path)
			}
		}
		show(out, "")
		return
	}
	os.Remove(held)
	defer func() { // whatever goes wrong, the reply is shown
		if recover() != nil {
			show(out, text)
		}
	}()

	var parts []string
	kept := filepath.Join(stateDir, name(batch.SessionID)+".withheld")
	if data, err := os.ReadFile(kept); err == nil {
		var last withheld
		v, _ := stopVerdict(batch.SessionID)
		if json.Unmarshal(data, &last) == nil && !last.Judged && !(v.Hash == last.Hash && v.Decision == "block") {
			parts = append(parts, last.Shown)
		}
		os.Remove(kept)
	}
	if strings.TrimSpace(text) != "" {
		shown, found := process(text)
		judged := gateBlocks(batch.SessionID, text)
		if judged || len(found) > 0 && batch.SessionID != "" && sentBack(batch.SessionID, text) {
			data, _ := json.Marshal(withheld{hashOf(text), shown, judged})
			if os.WriteFile(kept, data, 0o644) != nil {
				parts = append(parts, shown)
			}
		} else {
			parts = append(parts, shown)
		}
	}
	show(out, colored(strings.Join(parts, "\n\n")))
}

// lintCommand prints what the pipeline could not fix in the reply on stdin,
// as JSON, for the Stop hook.
func lintCommand(in io.Reader, out io.Writer) {
	text, _ := io.ReadAll(in)
	_, found := process(string(text))
	if found == nil {
		found = []finding{}
	}
	json.NewEncoder(out).Encode(map[string]any{"findings": found})
}

func status() string {
	state, bat := "off", "bat MISSING: replies stay unpainted"
	if enabled() {
		state = "on"
	}
	if path, err := exec.LookPath("bat"); err == nil {
		bat = "bat at " + path
	}
	markers := "hidden"
	if !markersHidden() {
		markers = "shown"
	}
	return fmt.Sprintf("paint: %s, markers %s - %s; switch %s", state, markers, bat, switchPath())
}

func main() {
	if len(os.Args) < 2 {
		fmt.Fprint(os.Stderr, short)
		os.Exit(1)
	}
	switch command := os.Args[1]; command {
	case "-h", "--help":
		fmt.Print(short)
	case "help":
		fmt.Print(long)
	case "hook":
		hook(os.Stdin, os.Stdout)
	case "lint":
		lintCommand(os.Stdin, os.Stdout)
	case "on", "off":
		if err := setEnabled(command == "on"); err != nil {
			fmt.Fprintf(os.Stderr, "agent1-paint: %v\n", err)
			os.Exit(1)
		}
		fmt.Println(status())
	case "markers":
		if len(os.Args) < 3 || (os.Args[2] != "show" && os.Args[2] != "hide") {
			fmt.Fprintln(os.Stderr, "agent1-paint: markers takes show or hide, e.g. 'agent1-paint markers show'")
			os.Exit(1)
		}
		config := readSettings()
		config.Markers = os.Args[2]
		if err := writeSettings(config); err != nil {
			fmt.Fprintf(os.Stderr, "agent1-paint: %v\n", err)
			os.Exit(1)
		}
		fmt.Println(status())
	case "status":
		fmt.Println(status())
	case "show":
		os.Exit(showCommand(os.Args[2:]))
	case "selftest":
		os.Exit(selfTest(os.Args[2:]))
	default:
		fmt.Fprintf(os.Stderr, "agent1-paint: '%s' is not a command, see 'agent1-paint --help'\n", command)
		os.Exit(1)
	}
}

// selfTest has three subcommands. "run" prints the guide the main Claude
// follows: it runs rounds and fixes between them. "round" runs one round
// in a new Rex tab with its own Claude, waits for its result file, closes
// the tab and prints the result. "guide" prints what that tab's Claude does.
func selfTest(args []string) int {
	sub := ""
	if len(args) > 0 {
		sub = args[0]
	}
	switch sub {
	case "run":
		fmt.Print(selfTestGuide)
		return 0
	case "guide":
		fmt.Print(selfTestRound)
		return 0
	case "round":
		return selfTestRun()
	case "":
		fmt.Fprintln(os.Stderr, "usage: agent1-paint selftest run|round|guide")
		return 1
	}
	fmt.Fprintf(os.Stderr, "agent1-paint: selftest: '%s' is not a command, see 'agent1-paint --help'\n", sub)
	return 1
}

// selfTestWait is how long one round may take before it counts as hung.
const selfTestWait = 10 * time.Minute

// selfTestRun runs one round: a tab, its result file, the tab closed.
func selfTestRun() int {
	if _, err := exec.LookPath("rex"); err != nil || os.Getenv("REX_BLOCK") == "" {
		fmt.Fprintln(os.Stderr, "agent1-paint: selftest round needs a Rex pane; in another terminal run 'agent1-paint selftest guide' and follow it")
		return 1
	}
	result := home("tmp", "paint_selftest", "result.json")
	os.Remove(result)
	out, err := exec.Command("rex", "run", "--json", "--interactive", "--label", "paint-selftest",
		"-c", home("repos", "agent1"), "--", "claude", "/agents:paint selftest guide").Output()
	if err != nil {
		fmt.Fprintf(os.Stderr, "agent1-paint: rex run failed: %v\n%s", err, out)
		return 1
	}
	var made struct {
		Window string `json:"window_id"`
	}
	if json.Unmarshal(out, &made) != nil || made.Window == "" {
		fmt.Fprintf(os.Stderr, "agent1-paint: rex run gave no window id:\n%s", out)
		return 1
	}
	closeTab := func() { exec.Command("rex", "window", "close", made.Window).Run() }
	defer closeTab()
	stop := make(chan os.Signal, 1) // a stopped round still closes its tab
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)
	go func() { <-stop; closeTab(); os.Exit(1) }()
	for end := time.Now().Add(selfTestWait); time.Now().Before(end); time.Sleep(5 * time.Second) {
		if data, err := os.ReadFile(result); err == nil && json.Valid(data) {
			fmt.Println(string(data))
			return 0
		}
	}
	fmt.Fprintf(os.Stderr, "agent1-paint: no %s after %v; the round tab is closed\n", result, selfTestWait)
	return 1
}

// The theme paints each hideable marker in a color of its own, a step off
// its look, so the painter can find it in bat's output.
var (
	markerRun = regexp.MustCompile(`\x1b\[38;2;88;88;89m[^\x1b]*\x1b\[0m`)
	escapeRun = regexp.MustCompile(`\x1b\[38;2;88;88;90m\\([^\x1b]*)\x1b\[0m`)
	strikeRun = regexp.MustCompile(`\x1b\[38;2;128;128;129m`)
	linkURL   = regexp.MustCompile(`\x1b\[38;2;128;128;130m([^\x1b]*)\x1b\[0m`)
	divFence  = regexp.MustCompile(`^\x1b\[38;2;135;175;176m[^\x1b]*\x1b\[0m$`)
	codeRun   = regexp.MustCompile(`\x1b\[38;2;255;175;135m`) // inline code: bat drops a theme's background
	codeText  = regexp.MustCompile(`\x1b\[38;2;255;175;135m[^\x1b]*\x1b\[0m`)
	quoteMark = regexp.MustCompile(`\x1b\[38;2;128;128;131m(?:>\s*)+\x1b\[0m`)
	escaped   = regexp.MustCompile("\\\\([\\\\`*_{}\\[\\]()#+\\-.!|~^=:<>@$])")
)

// hideMarkers renders a painted line: markers go, an escaped character
// stays plain, strikeout gets its line, a link's URL follows its text in
// brackets.
func hideMarkers(line string, code bool) string {
	if code {
		return line // a code block shows its text as written
	}
	line = linkURL.ReplaceAllString(line, "\x1b[38;2;108;108;108m ($1)\x1b[0m")
	line = markerRun.ReplaceAllString(line, "")
	line = escapeRun.ReplaceAllString(line, "\x1b[38;2;208;208;208m$1\x1b[0m")
	line = outside(codeText, line, func(part string) string { // a backslash in code is text
		return outside(ansi, part, func(text string) string { return escaped.ReplaceAllString(text, "$1") })
	})
	line = codeRun.ReplaceAllString(line, "\x1b[38;2;255;175;135;48;2;58;58;58m")
	line = strikeRun.ReplaceAllString(line, "\x1b[9;38;2;188;188;188m") // struck, still easy to read
	return quoteMark.ReplaceAllStringFunc(line, func(marks string) string { // a bar for each level
		return quoteBars(strings.Count(marks, ">"))
	})
}

func quoteBars(levels int) string {
	return "\x1b[38;2;135;175;255m" + strings.Repeat("│ ", levels) + "\x1b[0m"
}

// divColor is the bar color of a div, by its class: the status colors for
// warning, error and danger, success and note, grey for any other class.
func divColor(fence string) string {
	switch class := strings.ToLower(fence); {
	case strings.Contains(class, "warning"):
		return "255;215;95"
	case strings.Contains(class, "error"), strings.Contains(class, "danger"):
		return "255;95;95"
	case strings.Contains(class, "success"):
		return "95;215;95"
	case strings.Contains(class, "note"):
		return "135;175;255"
	}
	return divGrey
}

// divGrey is the bar color of a div whose class names no status.
const divGrey = "108;108;108"

// inCode says whether the innermost open block is a code block.
func inCode(open []string) bool {
	if len(open) == 0 {
		return false
	}
	top := strings.TrimSpace(open[len(open)-1])
	return strings.HasPrefix(top, "`") || strings.HasPrefix(top, "~")
}

var tableRow = regexp.MustCompile(`^\s*\|.*\|\s*$`)

// Marks that stand for a table's lines until bat has painted its cells: only
// then is it known how wide each cell shows. drawBoxes turns them into lines.
const (
	cellBar  = "\ue013"
	edgeTop  = "\ue014"
	edgeHead = "\ue015" // under the header
	edgeRow  = "\ue016"
	edgeEnd  = "\ue017"
)

// edges are the left, fill, middle and right of each line of a box.
var edges = map[string][4]string{
	edgeTop:  {"┌", "─", "┬", "┐"},
	edgeHead: {"╞", "═", "╪", "╡"},
	edgeRow:  {"├", "─", "┼", "┤"},
	edgeEnd:  {"└", "─", "┴", "┘"},
}

// markTables puts the marks in place of the borders of each pipe table, and
// of each grid table fit.go drew.
func markTables(text string) string {
	text = inQuotes(text, func(quoted string, _ int, _ []string) string { return markTables(quoted) })
	lines := strings.Split(text, "\n")
	var out, open []string
	for i := 0; i < len(lines); {
		if codeOpen(open) || !tableRow.MatchString(lines[i]) && !gridEdge.MatchString(lines[i]) {
			open = stillOpen(lines[i:i+1], open) // a code block keeps its table
			out = append(out, lines[i])
			i++
			continue
		}
		j, grid := i, gridEdge.MatchString(lines[i])
		for j < len(lines) && (tableRow.MatchString(lines[j]) || grid && gridEdge.MatchString(lines[j])) {
			j++
		}
		out = append(out, markTable(lines[i:j], grid)...)
		i = j
	}
	return strings.Join(out, "\n")
}

var gridEdge = regexp.MustCompile(`^\s*\+[-=:+]+\+\s*$`)

func markTable(rows []string, grid bool) []string {
	rule := -1
	for r, row := range rows {
		if grid && gridEdge.MatchString(row) && strings.Contains(row, "=") ||
			!grid && tableRule.MatchString(row) && strings.Contains(row, "-") {
			rule = r
			break
		}
	}
	if rule < 0 && !grid {
		return rows // no table without its rule
	}
	var out []string
	edge := edgeTop
	for r := 0; r < len(rows); {
		if r == rule || grid && gridEdge.MatchString(rows[r]) {
			if r == rule {
				edge = edgeHead
			}
			r++
			continue
		}
		end := r + 1
		for grid && end < len(rows) && !gridEdge.MatchString(rows[end]) {
			end++ // a grid's row may take several lines
		}
		out = append(append(out, edge), markRow(rows[r:end], r < rule)...)
		edge = edgeRow
		r = end
	}
	return append(out, edgeEnd)
}

// markRow marks the lines of one table row. Emphasis that wraps inside a cell
// is closed and opened again on each line; a header cell is bold.
func markRow(lines []string, header bool) []string {
	out := make([]string, len(lines))
	var cells [][]string // by column, then line
	for n, line := range lines {
		out[n] = cellBar
		row := strings.Split(strings.TrimSpace(line), "|") // a | in a cell is held: see holdCells
		for k, c := range row[1 : len(row)-1] {
			if k == len(cells) {
				cells = append(cells, make([]string, n))
			}
			cells[k] = append(cells[k], strings.TrimSpace(c))
		}
	}
	for _, cell := range cells {
		closeParagraph(cell)
		for n, c := range cell {
			if header && c != "" && !strings.HasPrefix(c, "**") {
				c = "**" + c + "**"
			}
			out[n] += " " + c + " " + cellBar
		}
	}
	return out
}

// drawBoxes draws the box of each marked table in bat's output, each column as
// wide as its widest cell shows once the markers are hidden.
func drawBoxes(painted []string) {
	for i := 0; i < len(painted); i++ {
		if !strings.Contains(painted[i], edgeTop) {
			continue
		}
		first, pads := i, [][]int{}
		var widths []int
		for ; i < len(painted) && !strings.Contains(painted[i], edgeEnd); i++ {
			shown := strings.Split(unmarked(ansi.ReplaceAllString(hideMarkers(painted[i], false), "")), cellBar)
			var row []int
			for k := 1; k < len(shown)-1; k++ { // the first and last are outside the box
				row = append(row, cols(shown[k]))
				if k > len(widths) {
					widths = append(widths, 5)
				}
				widths[k-1] = max(widths[k-1], row[k-1])
			}
			pads = append(pads, row)
		}
		for n := first; n <= i && n < len(painted); n++ {
			for mark, e := range edges {
				if strings.Contains(painted[n], mark) {
					var fills []string
					for _, w := range widths {
						fills = append(fills, strings.Repeat(e[1], w))
					}
					painted[n] = strings.Replace(painted[n], mark, e[0]+strings.Join(fills, e[2])+e[3], 1)
				}
			}
			cells := strings.Split(painted[n], cellBar)
			for k := 1; k < len(cells)-1; k++ {
				cells[k] += strings.Repeat(" ", widths[k-1]-pads[n-first][k-1])
			}
			painted[n] = strings.Join(cells, "│")
		}
	}
}
