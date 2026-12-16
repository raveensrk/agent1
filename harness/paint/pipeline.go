package main

// The reply pipeline: fix what a program can fix, lint what is left, format.
//
// The painter runs it on a finished reply before the reply is shown, and
// `agent1-paint lint` runs the first two steps for the Stop hook, so both
// see the same findings. Each tool is optional: one that is not installed
// is skipped, and the reply goes on unchanged.
//
//	fix     the lettered-marker fix here, then `rumdl fmt`
//	lint    `rumdl check` and `panache lint`
//	format  `panache format`, then fit.go for a table still over the limit

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"unicode"
)

// The rules of rumdl that clash with the reply rules: a first line that must
// be a top heading, two spaces after a list marker, and line length, which
// the formatter settles, a bold line used as a title, and one top heading
// only and one level at a time, whose fixes move headings to another
// level. Nested lists indent 4 spaces.
var rumdlArgs = []string{"-", "--no-config", "--flavor", "pandoc", "-d", "MD041,MD064,MD013,MD018,MD036,MD025,MD001", "-c", "MD007.indent = 4"}

var panacheArgs = []string{"--isolated", "--flavor", "pandoc"}

type finding struct {
	Tool    string `json:"tool"`
	Rule    string `json:"rule"`
	Line    int    `json:"line"`
	Message string `json:"message"`
	Text    string `json:"text"`
}

// tool runs name on input and returns what it printed. ok is false when the
// tool is not installed or could not run; an exit code alone is not a failure,
// since a linter exits 1 on a finding.
func tool(input, name string, args ...string) (string, bool) {
	path, err := exec.LookPath(name)
	if err != nil {
		return "", false
	}
	cmd := exec.Command(path, args...)
	cmd.Dir, cmd.Stdin = "/", strings.NewReader(input) // no project config applies
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		if _, exited := err.(*exec.ExitError); !exited {
			return "", false
		}
	}
	return out.String(), true
}

var lettered = regexp.MustCompile(`^(\s*(?:>\s*)*[A-Z]\.) (\S)`)

// fixLettered gives a lettered list marker its second space: `A. x` is not a
// list in Pandoc Markdown, `A.  x` is.
func fixLettered(text string) string {
	return outsideFences(text, func(line string) string { return lettered.ReplaceAllString(line, "$1  $2") })
}

func fix(text string) string {
	text = lowerQuotes(fixLettered(holdCells(sealCode(text))))
	if fixed, ok := tool(text, "rumdl", append([]string{"fmt", "--quiet"}, rumdlArgs...)...); ok && strings.TrimSpace(fixed) != "" {
		return fixed
	}
	return text
}

// statusLabel is a grill question's [answered/total] status, such as [2/6]:
// plain text, not a reference link, so panache's undefined-reference-label
// finding on it is dropped.
var statusLabel = regexp.MustCompile(`'\[\d+/\d+\]'`)

var panacheLine = regexp.MustCompile(`^<stdin>:(\d+):\d+: (?:warning|error)\[([^\]]+)\]: (.*)$`)

func lint(text string) []finding {
	found := []finding{}
	lines := strings.Split(text, "\n")
	add := func(tool, rule string, line int, message string) {
		at := ""
		if line >= 1 && line <= len(lines) {
			at = strings.TrimSpace(unseal(lines[line-1]))
		}
		found = append(found, finding{tool, rule, line, message, at})
	}
	panache := make(chan string) // both tools run at once
	go func() {
		out, _ := tool(text, "panache", append([]string{"lint", "--message-format", "short", "-"}, panacheArgs...)...)
		panache <- out
	}()
	if out, ok := tool(text, "rumdl", append([]string{"check", "--output-format", "json"}, rumdlArgs...)...); ok {
		var hits []struct {
			Line    int    `json:"line"`
			Rule    string `json:"rule"`
			Message string `json:"message"`
		}
		if json.Unmarshal([]byte(out), &hits) == nil {
			for _, hit := range hits {
				add("rumdl", hit.Rule, hit.Line, hit.Message)
			}
		}
	}
	for _, row := range strings.Split(<-panache, "\n") {
		m := panacheLine.FindStringSubmatch(row)
		if m == nil || m[2] == "heading-hierarchy" { // a reply may skip a level, as rumdl's MD001 is off
			continue
		}
		line, _ := strconv.Atoi(m[1])
		if m[2] == "undefined-reference-label" && (statusLabel.MatchString(m[3]) ||
			line >= 1 && line <= len(lines) && labelInSpan(lines[line-1], m[3])) { // [a [b] c]{.red}: the inner brackets are the span's text
			continue
		}
		add("panache", m[2], line, m[3])
	}
	lifted := liftQuotes(text)
	colors := badSpanColors(lifted)
	relocate(colors, lifted, text)
	return append(found, colors...)
}

// noteAfterGap is an inline note after a space, whose space panache drops; the
// painter holds the ^ where the space shows.
var noteAfterGap = regexp.MustCompile(`(^|\s)\^\[`)

// format lays the reply out within the limit: Panache when it is installed,
// this program's own wrap when it is not, or where a bar takes room.
func format(text string) (string, []finding) {
	lifted := liftQuotes(text)
	urls := refURLs(strings.Split(lifted, "\n"))
	lifted = outsideFences(lifted, func(line string) string {
		if strings.HasPrefix(strings.TrimSpace(line), "|") {
			return inlineRefs(line, urls) // a table is sized by the URL it will show
		}
		return line
	})
	// spans go to panache as tokens of their visible width: see holdSpans
	held, grids := holdGrids(lifted)
	held, words := holdSpans(holdLinks(joinSpanLines(held)))
	shown := asWritten()
	if shown {
		held = noteAfterGap.ReplaceAllString(held, "$1"+seal("^")+"[")
	}
	args := append([]string{"format", "-o", fmt.Sprintf("line-width=%d", limit), "-o", "wrap=reflow"}, panacheArgs...)
	if out, ok := tool(lowerQuotes(held), "panache", args...); ok && strings.TrimSpace(out) != "" {
		held = liftQuotes(out)
	}
	laid := closeWraps(restoreLinks(restoreSpans(narrow(held), words)))
	laid = restoreGrids(laid, grids)
	if shown {
		laid = holdCells(laid) // a grid is wider now where a tool put <> around a URL or spaces in math
	}
	fitted, found := fitTables(laid)
	relocate(found, laid, text)
	return joinItems(lowerQuotes(fitted)), found
}

// process runs the whole pipeline: the text to show, and what a program could
// not fix, at its line of text.
func process(text string) (string, []finding) {
	fixed := fix(text)
	found := lint(fixed)
	shown, tables := format(fixed)
	found = append(found, tables...)
	relocate(found, fixed, text)
	return shown, found
}

// relocate moves findings from the lines of now to those of before, the text it
// was made from. Lines with the same letters and digits, in the same order, are
// the same; one that changed stands after the last such line before it.
func relocate(found []finding, now, before string) {
	a, b := lineKeys(now), lineKeys(before)
	if len(found) == 0 || now == before || len(a)*len(b) > 5e7 { // too long to compare
		return
	}
	same := make([][]int32, len(a)+1) // the most lines a[i:] and b[j:] share
	for i := range same {
		same[i] = make([]int32, len(b)+1)
	}
	for i := len(a) - 1; i >= 0; i-- {
		for j := len(b) - 1; j >= 0; j-- {
			if same[i][j] = max(same[i+1][j], same[i][j+1]); a[i] == b[j] {
				same[i][j] = same[i+1][j+1] + 1
			}
		}
	}
	at := make([]int, len(a))
	for i, j := 0, 0; i < len(a); {
		switch {
		case j < len(b) && a[i] == b[j]:
			at[i] = j + 1
			i, j = i+1, j+1
		case j < len(b) && same[i][j+1] > same[i+1][j]:
			j++
		default:
			at[i] = min(j+1, len(b))
			i++
		}
	}
	for k, f := range found {
		if f.Line >= 1 && f.Line <= len(at) {
			found[k].Line = at[f.Line-1]
		}
	}
}

// lineKeys is what each line of text keeps whatever a tool does to its layout.
func lineKeys(text string) []string {
	lines := strings.Split(unseal(text), "\n")
	for i, line := range lines {
		line = strings.TrimSpace(line[len(quoteLeads.FindString(line)):])
		line = line[len(item.FindString(line)):] // a list may be numbered again
		lines[i] = strings.Map(func(r rune) rune {
			if unicode.IsLetter(r) || unicode.IsDigit(r) {
				return r
			}
			return -1
		}, line)
		if lines[i] == "" && strings.TrimSpace(line) != "" {
			lines[i] = "-"
		}
	}
	return lines
}
