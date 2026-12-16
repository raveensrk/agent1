package main

// The reply with its markers shown, painted as written. Its width is settled
// by then, so only colors are added: cutPaint cuts painted text where its
// characters were cut.

import (
	"strings"
	"unicode/utf8"
)

// wrapped is a line of a wrapped cell: where its text stands in lines, as
// characters, and where in the whole cell that bat gets.
type wrapped struct{ line, from, size, whole, at int }

// paintWritten has bat paint text with its markers shown. bat reads a line at a
// time, so it gets each cell that wraps whole too, and the lines of the cell
// take their colors from there.
func paintWritten(text string, env []string) (lines, painted []string, ok bool) {
	lines = strings.Split(fitHeadings(text), "\n")
	input, at, parts := wholeCells(lines)
	all, ok := paint(input, env)
	if !ok {
		return nil, nil, false
	}
	for i := range lines {
		lines[i] = input[at[i]]
		painted = append(painted, all[at[i]])
	}
	for k := len(parts) - 1; k >= 0; k-- { // from the last, so a line's other parts stay where they are
		p := parts[k]
		row := cutPaint(painted[p.line], []int{p.from, p.from + p.size})
		cell := cutPaint(all[p.whole], []int{p.at, p.at + p.size})
		painted[p.line] = row[0] + cell[1] + row[2]
	}
	return lines, painted, true
}

// wholeCells is lines unsealed, with each cell that wraps in a grid table as a
// row of its own after its own row; at is where each line stands there.
func wholeCells(lines []string) (input []string, at []int, parts []wrapped) {
	var row []int // the lines of the table row so far
	for i, line := range lines {
		quotes := quoteLeads.FindString(line)
		switch rest := strings.TrimSpace(line[len(quotes):]); {
		case i > 0 && strings.HasPrefix(rest, "|") && (len(row) > 0 || gridEdge.MatchString(lines[i-1][len(quoteLeads.FindString(lines[i-1])):])):
			row = append(row, i)
		case len(row) > 1 && gridEdge.MatchString(rest):
			for k := range strings.Count(lines[row[0]], "|") - 1 {
				if whole, its := wholeCell(lines, row, k, len(input)); len(its) > 1 {
					input, parts = append(input, whole), append(parts, its...)
				}
			}
			row = nil
		default:
			row = nil
		}
		at, input = append(at, len(input)), append(input, unseal(line))
	}
	return input, at, parts
}

// wholeCell is column k of a table row of several lines as a row of one, which
// is line number whole for bat, and the parts of it.
func wholeCell(lines []string, row []int, k, whole int) (string, []wrapped) {
	text := quoteLeads.FindString(lines[row[0]]) + "| "
	var parts []wrapped
	for _, n := range row {
		cells := strings.Split(lines[n], "|")
		if k+2 >= len(cells) {
			continue
		}
		part, goesOn := strings.CutSuffix(strings.TrimSpace(cells[k+1]), sameWord)
		if part == "" {
			continue
		}
		before := strings.Join(cells[:k+1], "|") + "|" + indentOf(cells[k+1])
		parts = append(parts, wrapped{n, utf8.RuneCountInString(before), utf8.RuneCountInString(part), whole, utf8.RuneCountInString(text)})
		if text += unseal(part); !goesOn {
			text += " "
		}
	}
	return text + "|", parts
}

// cutPaint cuts painted text after each count of characters in at, every part
// in its own colors.
func cutPaint(painted string, at []int) []string {
	var out []string
	var b strings.Builder
	style, n := "", 0
	for len(painted) > 0 {
		if code := ansi.FindStringIndex(painted); painted[0] == 0x1b && code != nil && code[0] == 0 {
			if style += painted[:code[1]]; strings.HasSuffix(style, "\x1b[0m") {
				style = ""
			}
			b.WriteString(painted[:code[1]])
			painted = painted[code[1]:]
			continue
		}
		for len(out) < len(at) && n == at[len(out)] {
			if style != "" {
				b.WriteString("\x1b[0m")
			}
			out = append(out, b.String())
			b.Reset()
			b.WriteString(style)
		}
		_, size := utf8.DecodeRuneInString(painted)
		b.WriteString(painted[:size])
		painted = painted[size:]
		n++
	}
	out = append(out, b.String())
	for len(out) <= len(at) {
		out = append(out, "")
	}
	return out
}
