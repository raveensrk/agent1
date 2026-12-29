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
	"unicode"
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
[text]{bg=#1e8c3a} adds a background, alone or with a text color:
[text]{fg=#000 bg=#1e8c3a}. fg= and color= are the same.
[text]{.go} is bold black on green: the all-clear line.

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

// asWritten: the reply is shown with its markers, as the switch says or because
// there is no bat to paint it.
func asWritten() bool {
	_, err := exec.LookPath("bat")
	return err != nil || !markersHidden()
}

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
		top := innermost(open)
		if !codeOpen(open) {
			_, line = splitItem(line)
		}
		text, mark := strings.TrimSpace(line), fence.FindStringSubmatch(line)
		switch {
		case top == "$$":
			if text == "$$" {
				open = open[:len(open)-1]
			}
		case isFence(top):
			// a closer is a bare fence of the same character, at least as long as the opener's
			if mark != nil && text == mark[1] && mark[1][0] == top[0] && len(mark[1]) >= len(fence.FindStringSubmatch(top)[1]) {
				open = open[:len(open)-1]
			}
		case text == quoteEnd: // a div left open in the quote ends too
			for top != quoteOpen && len(open) > 1 {
				open = open[:len(open)-1]
				top = innermost(open)
			}
			open = open[:max(len(open)-1, 0)]
		case mark != nil || text == "$$" || divOpen.MatchString(line):
			open = append(open, line)
		case top != "" && top != quoteOpen && divEnd.MatchString(line):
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

// paint has bat color lines.
func paint(lines, env []string) ([]string, bool) {
	bat := exec.Command("bat", "-l", "Pandoc Markdown", "--theme", "pandoc-dark", "-p",
		"--color=always", "--wrap=never", "--italic-text=always")
	bat.Env, bat.Stdin = env, strings.NewReader(strings.Join(lines, "\n")+"\n")
	out, err := bat.Output()
	if err != nil {
		return nil, false
	}
	// bat drops a theme's background, so highlight carries a marker color
	// that becomes black on yellow here.
	out = []byte(strings.ReplaceAll(string(out), highlightMark, highlightOn))
	painted := strings.Split(string(out), "\n")
	if len(painted) < len(lines) {
		return nil, false
	}
	return painted[:len(lines)], true
}

var (
	ansi    = regexp.MustCompile(`\x1b\[[0-9;]*m`)
	url     = regexp.MustCompile(`https?://[^\s<>)\]\\]+`)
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
	raw := unseal(text)
	if _, err := exec.LookPath("bat"); err != nil {
		return raw
	}
	env, err := batEnv()
	if err != nil {
		return raw
	}
	if !markersHidden() {
		lines, painted, ok := paintWritten(text, env)
		if !ok {
			return raw
		}
		return drawWritten(lines, painted)
	}
	lines := strings.Split(prose(markTables(fitHeadings(bareCode(lift(text, true))))), "\n")
	painted, ok := paint(lines, env)
	if !ok {
		return raw // never the half rendered text, whose added ** would show
	}
	return drawHidden(drawBoxes(lines, painted))
}

// drawWritten is the painted lines with their markers kept, each heading boxed.
func drawWritten(lines, painted []string) string {
	var out, open []string
	for i := 0; i < len(lines); i++ {
		if !codeOpen(open) {
			if rows, last := headingRows(lines, i, false); rows != nil {
				out = append(out, rows...)
				i = last
				continue
			}
		}
		open = stillOpen(lines[i:i+1], open)
		line := painted[i]
		if strings.TrimSpace(line) != "" {
			line = escape(line)
		}
		out = append(out, line)
	}
	return strings.Join(out, "\n")
}

// drawHidden is the painted lines with their markers rendered away, and the
// bars of the blocks around each in front.
func drawHidden(lines, painted []string) string {
	var out, open []string
	var item heldItem
	for i := 0; i < len(lines); i++ {
		if !codeOpen(open) {
			if rows, last := headingRows(lines, i, true); rows != nil {
				for _, row := range rows {
					out = append(out, bars(open, false)+row)
				}
				i = last
				continue
			}
		}
		before := len(open)
		open = stillOpen(lines[i:i+1], open)
		if len(open) != before { // fences are markers, hidden with their language, as pandoc does
			if len(open) < before && item.text != "" { // the block was empty
				out = append(out, bars(open, false)+item.text)
				item.text = ""
			}
			continue
		}
		line, blank, ok := drawLine(lines[i], painted[i], inCode(open))
		switch {
		case !ok:
		case opensBlock(lines[i:], open):
			item = heldItem{line, len(open)}
		default:
			out = append(out, item.front(open, blank)+line)
		}
	}
	return strings.Join(out, "\n")
}

// headingRows is the box of the heading at lines[i], nil when there is none, and
// the last of the lines it takes.
func headingRows(lines []string, i int, hide bool) (rows []string, last int) {
	level, title := headingOf(lines, i)
	if level == 0 {
		return nil, i
	}
	if !heading.MatchString(lines[i]) {
		i++ // the setext underline is drawn by the box
	}
	parts := []string{title}
	for ; i+1 < len(lines) && strings.Contains(lines[i+1], goesOn); i++ {
		_, title = headingOf(lines, i+1)
		parts = append(parts, strings.TrimPrefix(title, goesOn))
	}
	for k := range parts {
		if hide {
			parts[k] = unseal(headingMarks(parts[k]))
		}
	}
	return headingBox(level, parts...), i
}

// drawLine is a painted line, text before bat, without its markers. ok is false
// when it held only markers.
func drawLine(text, painted string, code bool) (line string, blank, ok bool) {
	line = painted
	if text != tableLine {
		line = hideMarkers(line, code)
	}
	line = unseal(line)
	blank = strings.TrimSpace(ansi.ReplaceAllString(line, "")) == ""
	if !code && (blank && strings.TrimSpace(text) != "" || divEnd.MatchString(text)) {
		return "", blank, false // or a ::: that closes nothing
	}
	if !blank {
		line = escape(line)
	}
	return styled(line), blank, true
}

// opensBlock is whether lines[0] is a list marker alone, whose block starts on
// the next line.
func opensBlock(lines, open []string) bool {
	return !inCode(open) && len(lines) > 1 && drawnItem.MatchString(unmarked(lines[0])) &&
		len(stillOpen(lines[1:2], open)) > len(open) && indentOf(lines[1]) != ""
}

// heldItem is a drawn list marker that waits for the first line of its block,
// and how many blocks are around it.
type heldItem struct {
	text  string
	depth int
}

// front is what stands before a line inside the open blocks: their bars, and
// the marker held, in place of the block's indent.
func (item *heldItem) front(open []string, blank bool) string {
	front := bars(open, blank)
	if item.text == "" {
		return front
	}
	around, indent := bars(open[:item.depth], false), indentOf(open[item.depth])
	marker := item.text + strings.Repeat(" ", max(len(indent)-cols(ansi.ReplaceAllString(item.text, "")), 0))
	item.text = ""
	return around + marker + strings.TrimPrefix(front, around+indent)
}

// drawnItem is a list marker alone on its line, as prose draws it.
var drawnItem = regexp.MustCompile(`^\s*(?:[•◦]|\d+[.)]|[A-Z][.)])\s*$`)

// bars is what stands in front of a line inside the open blocks, outermost
// first: one bar for each quote and each math block, after its indent. A code
// block gets its indent and no bar, so its text copies clean off the screen.
// A div's fences are hidden, so it gets one too, the innermost div's only, and
// none on a blank line; a color div colors its text instead.
func bars(open []string, blank bool) string {
	var b strings.Builder
	div := ""
	for _, line := range open {
		bar, code := "", false
		switch top := strings.TrimSpace(line); {
		case top == quoteOpen:
			bar = "\x1b[38;2;135;175;255m│\x1b[0m "
		case top == "$$":
			bar = "\x1b[38;2;215;135;255m┋\x1b[0m " // dotted
		case !strings.HasPrefix(top, ":"):
			code = true
		case divHex(top) == "":
			div = "\x1b[38;2;" + divColor(top) + "m│\x1b[0m "
			if divColor(top) == divGrey { // a div of no status: dashed, unlike a quote's
				div = strings.Replace(div, "│", "┆", 1)
			}
		}
		if bar != "" || code {
			b.WriteString(div + indentOf(line) + bar)
			div = ""
		}
	}
	if !blank {
		b.WriteString(div)
	}
	return b.String()
}

// roomIn is the columns the bars of the open blocks leave a line.
func roomIn(open []string) int { return limit - cols(ansi.ReplaceAllString(bars(open, false), "")) }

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

// boxStyle draws a heading's box, by level: bright at the top, lighter as the
// level goes down.
type boxStyle struct {
	color          string // RGB, as "r;g;b"
	bold           bool
	tl, tr, bl, br string
	h, v           string
}

var boxStyles = []boxStyle{
	{"255;135;255", true, "╔", "╗", "╚", "╝", "═", "║"},
	{"135;175;255", true, "┏", "┓", "┗", "┛", "━", "┃"},
	{"175;135;215", true, "┌", "┐", "└", "┘", "─", "│"},
	{"175;175;215", false, "╭", "╮", "╰", "╯", "┄", "┆"},
}

// cols is how many terminal columns text takes. A combining mark takes none,
// and neither does what an emoji is made of after its first part: a variation
// selector, which widens a narrow sign such as ⚠, a skin tone, or a joined one.
func cols(text string) int {
	n, last := 0, 0 // last is the columns of the sign before
	joined := false
	for _, r := range text {
		switch {
		case r == 0xFE0F && last == 1:
			n, last = n+1, 2
		case r == 0x200D:
			joined = true
			continue
		case joined, r >= 0x1F3FB && r <= 0x1F3FF && last == 2, unicode.In(r, unicode.Mn, unicode.Me):
		case wide(r):
			n, last = n+2, 2
		default:
			n, last = n+1, 1
		}
		joined = false
	}
	return n
}

// attrsAtEnd finds a heading's {#id .class} attributes, drawn dim.
var attrsAtEnd = regexp.MustCompile(`\s\{[^}]*\}$`)

// headingBox is the lines that draw a heading of level in its box, parts being
// the lines of its text.
func headingBox(level int, parts ...string) []string {
	st := boxStyles[min(level, len(boxStyles))-1]
	w := 0
	for _, text := range parts {
		w = max(w, cols(unmarked(text))+2) // a span's marks take no columns
	}
	fg := "\x1b[38;2;" + st.color + "m"
	body := fg
	if st.bold {
		body = "\x1b[1;38;2;" + st.color + "m"
	}
	end := "\x1b[0m"
	dim := "\x1b[38;2;108;108;108m"
	rows := []string{fg + st.tl + strings.Repeat(st.h, w) + st.tr + end}
	for _, title := range parts {
		room := w - cols(unmarked(title)) - 1
		attrs := attrsAtEnd.FindString(title)
		title = headingStyle(strings.TrimSuffix(title, attrs), st.color, st.bold)
		// a span's reset gives the heading its own style back
		title = styled(strings.ReplaceAll(strings.ReplaceAll(title, dimOff, end+body), linkOff, end+body))
		// the padding is no-break spaces: the mod trims a run's trailing spaces
		rows = append(rows, escape(fg+st.v+end+body+" "+title+end+dim+attrs+
			strings.Repeat("\u00a0", room)+end+fg+st.v+end))
	}
	return append(rows, fg+st.bl+strings.Repeat(st.h, w)+st.br+end)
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
// its look, so the painter can find it in bat's output, bold or not.
var (
	markerRun = regexp.MustCompile(`\x1b\[(?:\d;)*38;2;88;88;89m[^\x1b]*\x1b\[0m`)
	escapeRun = regexp.MustCompile(`\x1b\[(?:\d;)*38;2;88;88;90m\\([^\x1b]*)\x1b\[0m`)
	strikeRun = regexp.MustCompile(`\x1b\[(?:\d;)*38;2;128;128;129m`)
	linkURL   = regexp.MustCompile(`\x1b\[(?:\d;)*38;2;128;128;130m([^\x1b]*)\x1b\[0m`)
	codeRun   = regexp.MustCompile(`\x1b\[(?:\d;)*38;2;255;175;135m`) // inline code: bat drops a theme's background
	codeText  = regexp.MustCompile(`\x1b\[(?:\d;)*38;2;255;175;135m[^\x1b]*\x1b\[0m`)
	escaped   = regexp.MustCompile("\\\\([\\\\`*_{}\\[\\]()#+\\-.!|~^=:<>@$])")
)

// hideMarkers renders a painted line: markers go, an escaped character
// stays plain, strikeout gets its line, a link's URL follows its text in
// brackets.
func hideMarkers(line string, code bool) string {
	if code {
		return line // a code block shows its text as written
	}
	if strings.Contains(line, "88;88;89m") {
		line = markerRun.ReplaceAllString(line, "")
	}
	if strings.Contains(line, `\`) {
		line = escapeRun.ReplaceAllString(line, "\x1b[38;2;208;208;208m$1\x1b[0m")
		line = outside(codeText, line, func(part string) string { // a backslash in code is text
			return outside(ansi, part, func(text string) string { return escaped.ReplaceAllString(text, "$1") })
		})
	}
	if !strings.Contains(line, "128;128;1") && !strings.Contains(line, "255;175;135m") {
		return line // no link, strikeout or code
	}
	line = linkURL.ReplaceAllString(line, "\x1b[38;2;108;108;108m ($1)\x1b[0m")
	line = codeRun.ReplaceAllString(line, "\x1b[38;2;255;175;135;48;2;58;58;58m")
	return strikeRun.ReplaceAllString(line, "\x1b[9;38;2;188;188;188m") // struck, still easy to read
}

// statusOf is the status a div's class names, "" for none.
func statusOf(class string) string {
	class = strings.ToLower(class)
	for _, s := range []string{"warning", "error", "danger", "success", "note"} {
		if strings.Contains(class, s) {
			return s
		}
	}
	return ""
}

// divGrey is the bar color of a div whose class names no status, barColors of
// one that does.
const divGrey = "108;108;108"

var barColors = map[string]string{"": divGrey, "warning": "255;215;95", "error": "255;95;95", "danger": "255;95;95", "success": "95;215;95", "note": "135;175;255"}

func divColor(fence string) string { return barColors[statusOf(fence)] }

// inCode says whether the innermost open block is a code block.
func inCode(open []string) bool { return isFence(innermost(open)) }

// innermost is the line that opened the innermost open block, "" outside any.
func innermost(open []string) string {
	if len(open) == 0 {
		return ""
	}
	return strings.TrimSpace(open[len(open)-1])
}

// isFence is whether top, the line that opened a block, is a code fence.
func isFence(top string) bool { return strings.HasPrefix(top, "`") || strings.HasPrefix(top, "~") }

var tableRow = regexp.MustCompile(`^\s*\|.*\|\s*$`)

// Marks that stand for a table's lines until bat has painted its cells: only
// then is it known how wide each cell shows. drawBoxes turns them into lines.
const (
	cellBar  = "\ue013"
	edgeTop  = "\ue014"
	edgeHead = "\ue015" // under the header
	edgeRow  = "\ue016"
	edgeEnd  = "\ue017"
	// after edgeTop, one for each column: how its cells align
	alignNone  = "\ue01d"
	alignLeft  = "\ue01a"
	alignMid   = "\ue01b"
	alignRight = "\ue01c"
)

// edges are the left, fill, middle and right of each line of a box.
var edges = map[string][4]string{
	edgeTop:  {"┌", "─", "┬", "┐"},
	edgeHead: {"╞", "═", "╪", "╡"},
	edgeRow:  {"├", "─", "┼", "┤"},
	edgeEnd:  {"└", "─", "┴", "┘"},
}

// markTables puts the marks in place of the borders of each pipe table, and
// of each grid table fit.go drew, with each cell on a line of its own: prose
// and bat read a line at a time, so no markup pairs across a border.
func markTables(text string) string {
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
	edge := rows[max(rule, 0)]
	columns := len(strings.FieldsFunc(edge, func(r rune) bool { return strings.ContainsRune("|+ ", r) }))
	out := []string{indentOf(rows[0]) + edgeTop + strings.Join(alignsOf(edge, columns), "")}
	for r := 0; r < len(rows); {
		if r == rule || grid && gridEdge.MatchString(rows[r]) || r < rule && strings.Trim(rows[r], "| ") == "" { // a header with no text is none
			r++
			continue
		}
		end := r + 1
		for grid && end < len(rows) && !gridEdge.MatchString(rows[end]) {
			end++ // a grid's row may take several lines
		}
		if len(out) > 1 && r == rule+1 {
			out = append(out, edgeHead)
		} else if len(out) > 1 {
			out = append(out, edgeRow)
		}
		out = append(out, markRow(rows[r:end], columns, r < rule)...)
		r = end
	}
	return append(out, edgeEnd)
}

// markRow is the cells of the lines of one table row, line by line. Emphasis
// that wraps inside a cell is closed and opened again on each line; a header
// cell is bold.
func markRow(lines []string, columns int, header bool) []string {
	out := make([]string, len(lines)*columns)
	for k := range columns {
		cell := make([]string, len(lines))
		for n, line := range lines {
			line = strings.TrimSpace(line) // a | in a cell is held: see holdCells
			if row := strings.Split(line[1:len(line)-1], "|"); k < len(row) {
				cell[n] = strings.TrimSpace(row[k])
			}
		}
		closeParagraph(cell)
		for n, c := range cell {
			if header && c != "" && !strings.HasPrefix(c, "**") {
				c = "**" + c + "**"
			}
			out[n*columns+k] = cellBar + " " + c + " "
		}
		if k == columns-1 {
			for n := range lines {
				out[n*columns+k] += cellBar
			}
		}
	}
	return out
}

// tableLine is what drawBoxes gives as the text of each line it drew.
const tableLine = "│"

// drawBoxes draws the box of each marked table in bat's output. It returns the
// lines of both, for the cells of a row are one line again.
func drawBoxes(lines, painted []string) (text, drawn []string) {
	var open []string
	for i := 0; i < len(lines); i++ {
		_, marks, top := strings.Cut(lines[i], edgeTop)
		if !top {
			open = stillOpen(lines[i:i+1], open)
			text, drawn = append(text, lines[i]), append(drawn, painted[i])
			continue
		}
		end := i + 1
		for !strings.Contains(lines[end], edgeEnd) {
			end++
		}
		indent := indentOf(lines[i])
		for _, row := range drawBox(painted[i:end+1], strings.Split(marks, ""), roomIn(open)-len(indent)) {
			text, drawn = append(text, tableLine), append(drawn, indent+row)
		}
		i = end
	}
	return text, drawn
}

// drawnCell is a painted cell without its markers, and the columns it shows.
type drawnCell struct {
	text  string
	width int
}

// drawBox draws one marked table, each column as wide as its widest cell shows.
// fit.go made them fit by reading the markup itself, and bat reads broken
// markup otherwise: what shows here is what counts, and a cell is cut to it.
func drawBox(painted []string, aligns []string, room int) []string {
	widths := make([]int, len(aligns)) // with a space on each side
	var cells []drawnCell
	for _, line := range painted {
		if strings.Contains(line, cellBar) {
			// sealed: a backslash that shows is no marker any more
			c := drawnCell{text: strings.ReplaceAll(hideMarkers(line, false), `\`, seal(`\`))}
			c.width = cols(strings.ReplaceAll(unmarked(ansi.ReplaceAllString(c.text, "")), cellBar, ""))
			k := len(cells) % len(aligns)
			widths[k] = max(widths[k], c.width, leastCell+2)
			cells = append(cells, c)
		}
	}
	narrowTo(widths, room-len(widths)-1, leastCell+2) // too many columns: fitTables reported it
	var out []string
	for i := 0; i < len(painted); i++ {
		if !strings.Contains(painted[i], cellBar) {
			out = append(out, drawEdge(painted[i], widths))
			continue
		}
		out = append(out, drawCells(cells[:len(aligns)], widths, aligns)...)
		cells = cells[len(aligns):]
		i += len(aligns) - 1
	}
	return out
}

// drawCells is the line of one row's cells, or more when one is cut.
func drawCells(cells []drawnCell, widths []int, aligns []string) []string {
	rows := []string{""}
	for k, c := range cells {
		parts := []drawnCell{c}
		if c.width > widths[k] {
			parts = cutCell(c.text, widths[k]-2)
		}
		for len(rows) < len(parts) { // a line more, the cells before it empty
			line := ""
			for _, w := range widths[:k] {
				line += "│" + strings.Repeat(" ", w)
			}
			rows = append(rows, line)
		}
		for n := range rows {
			part := drawnCell{text: cellBar}
			if n < len(parts) {
				part = parts[n]
			}
			before, after := padding(widths[k]-part.width, aligns[k])
			bars := strings.SplitN(part.text, cellBar, 3)
			bars[1] = before + bars[1] + after
			rows[n] += strings.Join(bars[:2], "│")
			if k == len(cells)-1 {
				rows[n] += "│" + strings.Join(bars[2:], "")
			}
		}
	}
	return rows
}

// cutCell cuts a painted cell into lines that show at most width columns.
func cutCell(text string, width int) []drawnCell {
	text = styled(strings.ReplaceAll(text, cellBar, ""))
	shown := ansi.ReplaceAllString(text, "")
	at, n, used := []int{1}, 1, 0 // a space stands at each end
	for _, g := range glyphs(strings.TrimSuffix(shown[1:], " ")) {
		if used += cols(g); used > width {
			at, used = append(at, n), cols(g)
		}
		n += len([]rune(g))
	}
	parts := cutPaint(text, append(at, n))
	var out []drawnCell
	for _, p := range parts[1 : len(parts)-1] {
		out = append(out, drawnCell{cellBar + " " + p + " ", cols(ansi.ReplaceAllString(p, "")) + 2})
	}
	return out
}

// drawEdge draws the line between two rows that painted marks.
func drawEdge(painted string, widths []int) string {
	for mark, e := range edges {
		before, after, found := strings.Cut(painted, mark)
		if !found {
			continue
		}
		var fills []string
		for _, w := range widths {
			fills = append(fills, strings.Repeat(e[1], w))
		}
		after = strings.NewReplacer(alignNone, "", alignLeft, "", alignMid, "", alignRight, "").Replace(after)
		return strings.ReplaceAll(before, " ", "") + e[0] + strings.Join(fills, e[2]) + e[3] + after
	}
	return painted
}
