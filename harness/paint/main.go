// agent1-paint: bat paints Claude Code's replies as Pandoc Markdown.
//
// Claude Code's MessageDisplay hook hands `agent1-paint hook` a few finished
// lines of a reply at a time. bat colors them with the Pandoc Markdown syntax
// and the pandoc-dark theme carried in this program, and the colored lines go
// back as displayContent. bat only colors: every marker stays on screen.
// Before that, a line of prose over 80 characters is wrapped at a space
// (wrap.go), so the reply rule holds on screen without a rewrite; a table row,
// a heading and text inside a code block are left as they are.
// Display only: the transcript and the model keep the original text.
//
// Two things bat cannot do alone:
//   - Remember across calls. A code block, math block or div can start in one
//     call and end in a later one, so the lines that opened them are kept in a state file
//     and put in front of the next call's text.
//   - Stop Claude Code reading the painted text as Markdown once more and
//     eating the markers. Each marker character gets a backslash, which
//     Claude Code removes again when it draws the line.
//
// Anything that goes wrong (bat missing, bad input, switch off) prints
// nothing and exits 0, and Claude Code shows the reply unpainted.
package main

import (
	"bytes"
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
	"time"
)

//go:embed bat/syntaxes/Pandoc.sublime-syntax bat/themes/pandoc-dark.tmTheme
var assets embed.FS

const short = `usage: agent1-paint hook|on|off|status|help

bat paints Claude Code's replies as Pandoc Markdown (MessageDisplay hook),
and wraps their prose at 80 characters.

  hook     paint one MessageDisplay event: JSON on stdin, JSON on stdout
  on, off  turn painting on or off, from the next reply (/paint on|off)
  status   say whether it is on, and whether bat is found
  help     long help

  -h, --help  this text

example: agent1-paint status
`

const long = short + `
A bare call prints this usage and exits 1; hook, on, off and status run.

Files
  read     ~/.local/state/agent1/paint.json   {"enabled": bool}; absent means on
  written  ~/.local/state/agent1/paint.json   by on and off
           ~/.cache/agent1/paint/bat/         the syntax, the theme and bat's
                                              compiled cache, rebuilt when this
                                              program's copy changes
           ~/.cache/agent1/paint/state/       one small file per reply that has
                                              a code block, math block or div open; removed
                                              when the reply ends, or after 1 h

Environment
  HOME     where the files above live
  PATH     where bat is looked up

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

// enabled: absent or malformed means on, like the telegraph switch.
func enabled() bool {
	var config struct {
		Enabled *bool `json:"enabled"`
	}
	data, err := os.ReadFile(switchPath())
	if err != nil || json.Unmarshal(data, &config) != nil || config.Enabled == nil {
		return true
	}
	return *config.Enabled
}

func setEnabled(on bool) error {
	if err := os.MkdirAll(filepath.Dir(switchPath()), 0o755); err != nil {
		return err
	}
	return os.WriteFile(switchPath(), []byte(fmt.Sprintf("{\n  \"enabled\": %t\n}\n", on)), 0o644)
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
	fence   = regexp.MustCompile("^\\s*(```+|~~~+)")
	divOpen = regexp.MustCompile(`^\s*:::+\s*\S`)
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
			if mark != nil && text == mark[1] && mark[1][0] == top[0] {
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
	MessageID string `json:"message_id"`
	Delta     string `json:"delta"`
	Final     bool   `json:"final"`
}

// hook paints one event. It returns nil output to leave the text unpainted.
func hook(in io.Reader, out io.Writer) {
	var batch event
	if json.NewDecoder(in).Decode(&batch) != nil || batch.Delta == "" || !enabled() {
		return
	}
	if _, err := exec.LookPath("bat"); err != nil {
		return
	}
	env, err := batEnv()
	if err != nil {
		return
	}
	stateDir := filepath.Join(cacheDir(), "state")
	state := filepath.Join(stateDir, filepath.Base(batch.MessageID)+".open")
	var open []string
	if saved, _ := os.ReadFile(state); len(saved) > 0 {
		open = strings.Split(string(saved), "\n")
	}

	newline := strings.HasSuffix(batch.Delta, "\n")
	lines := wrap(strings.Split(strings.TrimSuffix(batch.Delta, "\n"), "\n"), open)
	painted, ok := paint(lines, open, env)
	if !ok {
		return
	}
	if open = stillOpen(lines, open); len(open) > 0 && !batch.Final {
		os.MkdirAll(stateDir, 0o755)
		os.WriteFile(state, []byte(strings.Join(open, "\n")), 0o644)
		// an interrupted reply never sends final: drop what it left behind
		old, _ := filepath.Glob(filepath.Join(stateDir, "*.open"))
		for _, path := range old {
			if info, err := os.Stat(path); err == nil && time.Since(info.ModTime()) > time.Hour {
				os.Remove(path)
			}
		}
	} else {
		os.Remove(state)
	}
	for i, line := range painted {
		if strings.TrimSpace(line) != "" {
			painted[i] = escape(line)
		}
	}
	text := strings.Join(painted, "\n")
	if newline {
		text += "\n"
	}
	var reply bytes.Buffer
	encoder := json.NewEncoder(&reply)
	encoder.SetEscapeHTML(false)
	encoder.Encode(map[string]any{"hookSpecificOutput": map[string]string{
		"hookEventName": "MessageDisplay", "displayContent": text}})
	out.Write(reply.Bytes())
}

func status() string {
	state, bat := "off", "bat MISSING: replies stay unpainted"
	if enabled() {
		state = "on"
	}
	if path, err := exec.LookPath("bat"); err == nil {
		bat = "bat at " + path
	}
	return fmt.Sprintf("paint: %s - %s; switch %s", state, bat, switchPath())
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
	case "on", "off":
		if err := setEnabled(command == "on"); err != nil {
			fmt.Fprintf(os.Stderr, "agent1-paint: %v\n", err)
			os.Exit(1)
		}
		fmt.Println(status())
	case "status":
		fmt.Println(status())
	default:
		fmt.Fprintf(os.Stderr, "agent1-paint: '%s' is not a command, see 'agent1-paint --help'\n", command)
		os.Exit(1)
	}
}
