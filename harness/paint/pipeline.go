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
//	format  `panache format`, then pandoc for a table still over the limit

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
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
	text = fixLettered(holdCells(text))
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

func widest(lines []string) int {
	most := 0
	for _, line := range lines {
		if n := cols(spanText(line)); n > most { // what shows: span markup hidden
			most = n
		}
	}
	return most
}

// grid has pandoc redraw one pipe table as a grid table whose cells wrap, the
// widest setting that fits the limit. ok is false when none fits. Spans go to
// pandoc as tokens, so one that wraps is closed and opened again on each line.
func grid(table []string, room int) ([]string, bool) {
	indent := table[0][:len(table[0])-len(strings.TrimLeft(table[0], " "))]
	room -= 4 // Claude Code indents a reply 2 columns; 2 more spare, so a row never wraps
	for i, line := range table {
		table[i] = strings.TrimPrefix(line, indent)
	}
	text, words := holdSpans(strings.Join(table, "\n"))
	table = strings.Split(text, "\n")
	for columns := room + 8; columns >= 40; columns -= 2 { // pandoc rounds down: start wide, keep the widest that fits
		table[1] = ruleFor(table, columns)
		out, ok := tool(strings.Join(table, "\n")+"\n", "pandoc", "-f", "markdown",
			"-t", "markdown-simple_tables-multiline_tables-pipe_tables+grid_tables", fmt.Sprintf("--columns=%d", columns))
		if !ok {
			return nil, false
		}
		drawn := strings.Split(strings.TrimRight(out, "\n"), "\n")
		for i, line := range drawn {
			drawn[i] = strings.TrimPrefix(line, "  ") // pandoc's own indent: the reply's is enough
		}
		if widest(drawn) <= room && strings.HasPrefix(strings.TrimSpace(drawn[0]), "+") {
			for i, line := range drawn {
				drawn[i] = restoreSpans(unescapeRow(line), words) // at the margin, as a pipe table is
			}
			return drawn, true
		}
	}
	return nil, false
}

// shortCell is the widest a column's cells may be for the column to keep its
// full width when a table is redrawn.
const shortCell = 15

// ruleFor rewrites a pipe table's rule line for a grid of the given columns.
// pandoc sizes each column by its share of the rule's dashes, so a short
// column such as a date would wrap ("03" over "Dec"). Each short column gets
// its widest cell plus 3 (pandoc's border and padding); the long columns share
// what is left, by their widest cells. With no long column the rule stays.
func ruleFor(table []string, columns int) string {
	split := func(row string) []string {
		return strings.Split(strings.Trim(strings.TrimSpace(row), "|"), "|")
	}
	marks := split(table[1])
	widths := make([]int, len(marks))
	for r, row := range table {
		if r == 1 {
			continue
		}
		for k, c := range split(row) {
			if k < len(widths) {
				widths[k] = max(widths[k], utf8.RuneCountInString(strings.TrimSpace(c)))
			}
		}
	}
	left, long := columns, 0
	for _, w := range widths {
		if w <= shortCell {
			left -= w + 3
		} else {
			long += w
		}
	}
	if long == 0 || left <= 0 {
		return table[1]
	}
	parts := make([]string, len(marks))
	for k, w := range widths {
		n := w + 3
		if w > shortCell {
			n = max(left*w/long, 3)
		}
		m := strings.TrimSpace(marks[k])
		dash := strings.Repeat("-", n)
		if strings.HasPrefix(m, ":") {
			dash = ":" + dash[1:]
		}
		if strings.HasSuffix(m, ":") && len(m) > 1 {
			dash = dash[:n-1] + ":"
		}
		parts[k] = dash
	}
	return "| " + strings.Join(parts, " | ") + " |"
}

// unescapeRow drops the backslashes pandoc puts before punctuation in a grid
// table row, such as \# at the start of a cell, so a reader sees # and not \#.
// Each dropped backslash becomes a space at the end of its cell, so the
// borders stay in line. An escaped | stays escaped: unescaped it would read as
// a border. Code spans are left alone: pandoc escapes nothing inside them.
func unescapeRow(line string) string {
	if !strings.HasPrefix(strings.TrimSpace(line), "|") {
		return line
	}
	var b strings.Builder
	dropped, code := 0, false
	for i := 0; i < len(line); i++ {
		c := line[i]
		switch {
		case c == '`':
			code = !code
		case c == '\\' && !code && i+1 < len(line) && line[i+1] != '|' && strings.IndexByte("!\"#$%&'()*+,-./:;<=>?@[\\]^_{}~", line[i+1]) >= 0:
			dropped++
			i++
			b.WriteByte(line[i])
			continue
		case c == '|' && !code && (i == 0 || line[i-1] != '\\'):
			b.WriteString(strings.Repeat(" ", dropped))
			dropped = 0
		}
		b.WriteByte(c)
	}
	return b.String()
}

var tableRule = regexp.MustCompile(`^\s*\|[\s:|-]+\|?\s*$`)

// fitTables redraws each pipe table wider than the limit. A table that still
// does not fit is left as it is and reported.
func fitTables(text string) (string, []finding) { return fitWithin(text, limit) }

func fitWithin(text string, limit int) (string, []finding) {
	var found []finding
	roomIn := func(open []string) int {
		if barDiv(open) != "" {
			return limit - 2 // the div's bar
		}
		return limit
	}
	text = inQuotes(text, func(quoted string, at int, open []string) string {
		fitted, hits := fitWithin(quoted, roomIn(open)-2) // the quote's bar
		for _, hit := range hits {
			hit.Line += at
			found = append(found, hit)
		}
		return fitted
	})
	lines := strings.Split(text, "\n")
	var out, open []string
	for i := 0; i < len(lines); {
		after := stillOpen([]string{lines[i]}, open)
		row := !codeOpen(open) && !codeOpen(after) && strings.HasPrefix(strings.TrimSpace(lines[i]), "|")
		open = after
		if !row {
			out = append(out, lines[i])
			i++
			continue
		}
		end := i
		for end < len(lines) && strings.HasPrefix(strings.TrimSpace(lines[end]), "|") {
			end++
		}
		table := append([]string{}, lines[i:end]...)
		room := roomIn(open)
		if widest(table) > room && len(table) >= 2 && tableRule.MatchString(table[1]) {
			if drawn, ok := grid(append([]string{}, table...), room); ok {
				table = drawn
			} else {
				found = append(found, finding{"agent1-paint", "wide-table", i + 1,
					fmt.Sprintf("table is %d characters wide and cannot be drawn within %d: split it, or turn its cells into a nested list", widest(table), room),
					strings.TrimSpace(restoreCells(table[0]))})
			}
		}
		out = append(out, table...)
		i = end
	}
	return strings.Join(out, "\n"), found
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
