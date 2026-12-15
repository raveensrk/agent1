package main

// show builds a web page that sets each Pandoc Markdown example in
// examples/show.txt
// beside what the painter makes of it: fixed, formatted and colored, the way
// Claude Code shows a reply. It then opens the page in a browser.

import (
	_ "embed"
	"fmt"
	"html"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
)

//go:embed examples/show.txt
var showExamples string

// selfTestGuide is what /agents:paint selftest tells Claude to do.
//
//go:embed examples/selftest.md
var selfTestGuide string

// selfTestRound is what the round tab's Claude does.
//
//go:embed examples/selftest_round.md
var selfTestRound string

type example struct {
	Group, Name string
	Scopes      []string
	Text        string
}

// examples reads examples/show.txt: an "@@ Group | Name | scopes" line starts each
// example, and its text runs to the next one. A line that starts "@@ " but has
// no two "|", such as a diff's "@@ -1,2 +1,2 @@", is example text.
func examples(source string) []example {
	var all []example
	for _, line := range strings.Split(source, "\n") {
		parts := strings.SplitN(strings.TrimPrefix(line, "@@ "), "|", 3)
		if strings.HasPrefix(line, "@@ ") && len(parts) == 3 {
			all = append(all, example{
				Group:  strings.TrimSpace(parts[0]),
				Name:   strings.TrimSpace(parts[1]),
				Scopes: strings.Fields(parts[2]),
			})
		} else if len(all) > 0 {
			all[len(all)-1].Text += line + "\n"
		}
	}
	for i := range all {
		all[i].Text = strings.TrimRight(all[i].Text, "\n")
	}
	return all
}

var sgr = regexp.MustCompile(`\x1b\[([0-9;]*)m`)

// ansiHTML turns bat's 24-bit color codes into HTML spans.
func ansiHTML(text string) string {
	var out strings.Builder
	open := false
	last := 0
	for _, at := range sgr.FindAllStringSubmatchIndex(text, -1) {
		out.WriteString(html.EscapeString(text[last:at[0]]))
		last = at[1]
		if open {
			out.WriteString("</span>")
			open = false
		}
		var style []string
		codes := strings.Split(text[at[2]:at[3]], ";")
		for i := 0; i < len(codes); i++ {
			switch codes[i] {
			case "1":
				style = append(style, "font-weight:bold")
			case "3":
				style = append(style, "font-style:italic")
			case "4":
				style = append(style, "text-decoration:underline")
			case "9":
				style = append(style, "text-decoration:line-through")
			case "38":
				if i+4 < len(codes) && codes[i+1] == "2" {
					r, _ := strconv.Atoi(codes[i+2])
					g, _ := strconv.Atoi(codes[i+3])
					b, _ := strconv.Atoi(codes[i+4])
					style = append(style, fmt.Sprintf("color:#%02x%02x%02x", r, g, b))
					i += 4
				}
			}
		}
		if len(style) > 0 {
			out.WriteString(`<span style="` + strings.Join(style, ";") + `">`)
			open = true
		}
	}
	out.WriteString(html.EscapeString(text[last:]))
	if open {
		out.WriteString("</span>")
	}
	return out.String()
}

// rendered is an example as Claude Code would show it, and what the linters
// left unfixed. Without bat the text comes back uncolored.
func rendered(text string) (string, []finding) {
	shown, found := process(text)
	env, err := batEnv()
	if _, missing := exec.LookPath("bat"); missing != nil || err != nil {
		return restoreCells(shown), found
	}
	lines := strings.Split(shown, "\n")
	painted, ok := paint(lines, nil, env)
	if !ok {
		return restoreCells(shown), found
	}
	return restoreCells(strings.Join(painted, "\n")), found
}

const pageHead = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>agent1-paint: Pandoc Markdown, raw and painted</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; background: #0d1017; color: #d0d0d0;
    font: 15px/1.5 -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; }
  header, main { max-width: 1500px; margin: 0 auto; padding: 0 24px; }
  header { padding-top: 24px; }
  h1 { font-size: 24px; margin: 0 0 4px; color: #ff87ff; }
  header p { margin: 0 0 12px; color: #8b90a0; }
  nav a { color: #5fafff; margin-right: 14px; text-decoration: none; }
  h2 { color: #d787ff; margin: 36px 0 8px; font-size: 20px; }
  .ex { margin: 0 0 18px; }
  .name { font-weight: 600; color: #e6e6e6; margin: 0 0 6px; }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .side { background: #151821; border: 1px solid #2a2d36; border-radius: 8px;
    padding: 10px 14px; overflow-x: auto; }
  .label { font-size: 11px; letter-spacing: .08em; text-transform: uppercase;
    color: #8b90a0; margin-bottom: 6px; }
  pre { margin: 0; font: 14px/1.45 Menlo, Consolas, monospace; white-space: pre; }
  .lint { margin-top: 8px; font-size: 13px; color: #ffd700; }
  @media (max-width: 900px) { .pair { grid-template-columns: 1fr; } }
</style>
</head>
<body>
`

// page builds the whole HTML page.
func page(all []example) string {
	var b strings.Builder
	b.WriteString(pageHead)
	var groups []string
	seen := map[string]bool{}
	for _, ex := range all {
		if !seen[ex.Group] {
			seen[ex.Group] = true
			groups = append(groups, ex.Group)
		}
	}
	b.WriteString("<header>\n<h1>Pandoc Markdown, raw and painted</h1>\n")
	fmt.Fprintf(&b, "<p>%d examples. Left: the text as the model writes it. Right: what Claude Code shows after agent1-paint fixes, formats and colors it.</p>\n<nav>", len(all))
	for _, g := range groups {
		fmt.Fprintf(&b, `<a href="#%s">%s</a>`, anchor(g), html.EscapeString(g))
	}
	b.WriteString("</nav>\n</header>\n<main>\n")
	group := ""
	for _, ex := range all {
		if ex.Group != group {
			group = ex.Group
			fmt.Fprintf(&b, "<h2 id=\"%s\">%s</h2>\n", anchor(group), html.EscapeString(group))
		}
		painted, found := rendered(ex.Text)
		fmt.Fprintf(&b, "<section class=\"ex\">\n<p class=\"name\">%s</p>\n<div class=\"pair\">\n", html.EscapeString(ex.Name))
		fmt.Fprintf(&b, "<div class=\"side\"><div class=\"label\">Raw</div><pre>%s</pre></div>\n", html.EscapeString(ex.Text))
		fmt.Fprintf(&b, "<div class=\"side\"><div class=\"label\">Painted</div><pre>%s</pre>", ansiHTML(painted))
		for _, f := range found {
			fmt.Fprintf(&b, "<div class=\"lint\">lint, sent back to the model: [%s] %s</div>", html.EscapeString(f.Rule), html.EscapeString(f.Message))
		}
		b.WriteString("</div>\n</div>\n</section>\n")
	}
	b.WriteString("</main>\n</body>\n</html>\n")
	return b.String()
}

func anchor(s string) string {
	return strings.ToLower(regexp.MustCompile(`[^A-Za-z0-9]+`).ReplaceAllString(s, "-"))
}

func showPath() string { return filepath.Join(cacheDir(), "show.html") }

// openPage opens the page in a new Firefox tab, or the default browser when
// Firefox is not installed. It does not wait for the browser.
func openPage(path string) error {
	url := "file://" + path
	firefox := "/Applications/Firefox.app/Contents/MacOS/firefox"
	if _, err := os.Stat(firefox); err == nil {
		return exec.Command(firefox, "-new-tab", url).Start()
	}
	if runtime.GOOS == "darwin" {
		return exec.Command("open", url).Start()
	}
	return exec.Command("xdg-open", url).Start()
}

const showUsage = `usage: agent1-paint show [GROUP] [--painted|-p] [--html] [--dry-run|-n] [--no-open]

Prints every Pandoc Markdown example the painter knows as Markdown, each one
raw in a code block and then as itself, for Claude to repeat as its reply so
the real painter colors it. GROUP prints one group only, such as lists.
--html builds a web page of the raw text beside what Claude Code shows
instead, and opens it in a new Firefox tab.

  GROUP          one group: headings, text, links, footnotes, lists, blocks,
                 tables, status or questions
  --painted, -p  print each example only as itself, no raw copy; the self
                 test photographs this
  --html         build the web page instead
  --dry-run, -n  with --html: build nothing; say where the page would go
  --no-open      with --html: build the page but do not open a browser
  -h, --help     this text

example: agent1-paint show lists
`

// codeFence returns a backtick fence longer than any backtick run in text.
func codeFence(text string) string {
	n := 3
	for _, run := range regexp.MustCompile("`+").FindAllString(text, -1) {
		if len(run) >= n {
			n = len(run) + 1
		}
	}
	return strings.Repeat("`", n)
}

// reply builds the Markdown Claude repeats: a heading per group, and per
// example its name, its raw text in a code block, then the text itself.
func reply(all []example) string { return replyOf(all, true) }

// replyOf builds it with the raw copies, or with raw false the painted
// copies alone, as the self test photographs them.
func replyOf(all []example, raw bool) string {
	var b strings.Builder
	group := ""
	for _, ex := range all {
		if ex.Group != group {
			group = ex.Group
			fmt.Fprintf(&b, "# %s\n\n", group)
		}
		f := codeFence(ex.Text)
		if raw {
			fmt.Fprintf(&b, "**%s**\n\n%stext\n%s\n%s\n\n%s\n\n", ex.Name, f, ex.Text, f, ex.Text)
		} else {
			fmt.Fprintf(&b, "**%s**\n\n%s\n\n", ex.Name, ex.Text)
		}
	}
	return strings.TrimSuffix(b.String(), "\n\n")
}

// pick keeps the examples of one group, matched without case. ok is false
// when no group has that name.
func pick(all []example, group string) (kept []example, ok bool) {
	for _, ex := range all {
		if strings.EqualFold(ex.Group, group) {
			kept = append(kept, ex)
		}
	}
	return kept, len(kept) > 0
}

func groupNames(all []example) string {
	var names []string
	seen := map[string]bool{}
	for _, ex := range all {
		g := strings.ToLower(ex.Group)
		if !seen[g] {
			seen[g] = true
			names = append(names, g)
		}
	}
	return strings.Join(names, ", ")
}

func showCommand(args []string) int {
	dry, open, asHTML, raw, group := false, true, false, true, ""
	for _, a := range args {
		switch a {
		case "-h", "--help":
			fmt.Print(showUsage)
			return 0
		case "--html":
			asHTML = true
		case "--painted", "-p":
			raw = false
		case "--dry-run", "-n":
			dry = true
		case "--no-open":
			open = false
		default:
			if strings.HasPrefix(a, "-") || group != "" {
				fmt.Fprintf(os.Stderr, "agent1-paint: show: '%s' is not an option, see 'agent1-paint show --help'\n", a)
				return 1
			}
			group = a
		}
	}
	all := examples(showExamples)
	if group != "" {
		kept, ok := pick(all, group)
		if !ok {
			fmt.Fprintf(os.Stderr, "agent1-paint: show: '%s' is not a group; groups: %s\n", group, groupNames(all))
			return 1
		}
		all = kept
	}
	if !asHTML {
		fmt.Print(replyOf(all, raw))
		return 0
	}
	path := showPath()
	if dry {
		fmt.Printf("would write %d examples to %s (dry run, nothing written)\n", len(all), path)
		return 0
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		fmt.Fprintf(os.Stderr, "agent1-paint: %v\n", err)
		return 1
	}
	if err := os.WriteFile(path, []byte(page(all)), 0o644); err != nil {
		fmt.Fprintf(os.Stderr, "agent1-paint: %v\n", err)
		return 1
	}
	fmt.Printf("wrote %d examples to %s\n", len(all), path)
	if open {
		if err := openPage(path); err != nil {
			fmt.Fprintf(os.Stderr, "agent1-paint: could not open a browser: %v\n", err)
			return 1
		}
	}
	return 0
}
