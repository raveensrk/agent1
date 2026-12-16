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

// outsideCode applies change to each line that is not in a fenced code block.
func outsideCode(text string, change func(string) string) string {
	lines := strings.Split(text, "\n")
	var open []string
	for i, line := range lines {
		after := stillOpen([]string{line}, open)
		if len(open) == 0 && len(after) == 0 {
			lines[i] = change(line)
		}
		open = after
	}
	return strings.Join(lines, "\n")
}

// fixLettered gives a lettered list marker its second space: `A. x` is not a
// list in Pandoc Markdown, `A.  x` is.
func fixLettered(text string) string {
	return outsideCode(text, func(line string) string { return lettered.ReplaceAllString(line, "$1  $2") })
}

func fix(text string) string {
	text = fixLettered(holdCells(sealCode(text)))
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
			at = strings.TrimSpace(restoreCells(lines[line-1]))
		}
		found = append(found, finding{tool, rule, line, message, at})
	}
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
	if out, ok := tool(text, "panache", append([]string{"lint", "--message-format", "short", "-"}, panacheArgs...)...); ok {
		for _, row := range strings.Split(out, "\n") {
			if m := panacheLine.FindStringSubmatch(row); m != nil {
				if m[2] == "undefined-reference-label" && statusLabel.MatchString(m[3]) {
					continue
				}
				if line, _ := strconv.Atoi(m[1]); m[2] == "undefined-reference-label" && line >= 1 && line <= len(lines) && labelInSpan(lines[line-1], m[3]) {
					continue // [a [b] c]{.red}: the inner brackets are the span's text
				}
				if m[2] == "heading-hierarchy" {
					continue // a reply may skip a level, as rumdl's MD001 is off
				}
				line, _ := strconv.Atoi(m[1])
				add("panache", m[2], line, m[3])
			}
		}
	}
	badSpanColors(text, add)
	return found
}

// format lays the reply out within the limit: Panache when it is installed,
// this program's own wrap when it is not.
func format(text string) (string, []finding) {
	urls := refURLs(strings.Split(text, "\n"))
	text = outsideFences(text, func(line string) string {
		if strings.HasPrefix(line[len(lead.FindString(line)):], "|") {
			return inlineRefs(line, urls) // a table is sized by the URL it will show
		}
		return line
	})
	text = holdLinks(joinSpanLines(text))
	args := append([]string{"format", "-o", fmt.Sprintf("line-width=%d", limit), "-o", "wrap=reflow"}, panacheArgs...)
	// spans go to panache as tokens of their visible width: see holdSpans
	held, words := holdSpans(text)
	if out, ok := tool(held, "panache", args...); ok && strings.TrimSpace(out) != "" {
		text = restoreSpans(out, words)
	} else {
		text = strings.Join(wrap(strings.Split(text, "\n"), nil), "\n")
	}
	return fitTables(closeWraps(restoreLinks(text)))
}

// process runs the whole pipeline: the text to show, and what a program could
// not fix.
func process(text string) (string, []finding) {
	fixed := fix(text)
	found := lint(fixed)
	shown, tables := format(fixed)
	return shown, append(found, tables...)
}
