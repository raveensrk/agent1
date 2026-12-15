package main

// Text in a table cell that a tool could take for markup. rumdl, panache,
// pandoc and bat each read a whole row at once: a | in a cell ends the cell,
// and a lone backtick, $ or * pairs with one in the next cell. holdCells puts
// a mark of the same width in place of each before any tool runs, and
// restoreCells puts the text back once bat has painted.

import (
	"regexp"
	"strings"
)

const (
	heldPipe   = "\ue018"
	heldTick   = "\ue019"
	heldDollar = "\ue01a"
	heldStar   = "\ue01b"
)

var (
	restorer  = strings.NewReplacer(heldPipe, "|", heldTick, "`", heldDollar, "$", heldStar, "*")
	heldText  = strings.NewReplacer("|", heldPipe, "`", heldTick)
	plainHeld = strings.NewReplacer(`\\`, `\\`, `\|`, heldPipe, "\\`", heldTick, `\$`, heldDollar, "|", heldPipe, "`", heldTick)
	tickRun   = regexp.MustCompile("\\\\.|`+")
)

func restoreCells(text string) string { return restorer.Replace(text) }

// holdCells holds the cells of each pipe table outside code blocks.
func holdCells(text string) string {
	lines := strings.Split(text, "\n")
	var open []string
	columns := 0 // of the table the line is in, 0 outside one
	for i, line := range lines {
		after := stillOpen([]string{line}, open)
		row := !codeOpen(open) && !codeOpen(after) && strings.HasPrefix(strings.TrimSpace(line), "|")
		open = after
		switch {
		case !row:
			columns = 0
			continue
		case columns == 0:
			if i+1 == len(lines) || !tableRule.MatchString(lines[i+1]) || !strings.Contains(lines[i+1], "-") {
				continue
			}
			columns = strings.Count(strings.Trim(strings.TrimSpace(lines[i+1]), "|"), "|") + 1
		case tableRule.MatchString(line):
			continue
		}
		cells := splitRow(line, columns)
		for k, c := range cells {
			cells[k] = holdCell(strings.TrimSpace(c))
		}
		lines[i] = line[:strings.Index(line, "|")] + "| " + strings.Join(cells, " | ") + " |"
	}
	return strings.Join(lines, "\n")
}

// splitRow is the cells of a table row, at most columns of them. A | after a
// backslash is text. One in inline code is too, but only when the row has more
// cells than columns: a lone backtick must not take the borders after it.
func splitRow(row string, columns int) []string {
	row = strings.TrimSpace(row)[1:]
	if strings.HasSuffix(row, "|") && !strings.HasSuffix(row, `\|`) {
		row = row[:len(row)-1]
	}
	split := func(codes [][]int) []string {
		var cells []string
		last := 0
		for i := range len(row) {
			for len(codes) > 0 && codes[0][1] <= i {
				codes = codes[1:]
			}
			if row[i] == '|' && (i == 0 || row[i-1] != '\\') && (len(codes) == 0 || i < codes[0][0]) {
				cells = append(cells, row[last:i])
				last = i + 1
			}
		}
		return append(cells, row[last:])
	}
	cells := split(nil)
	if len(cells) > columns {
		cells = split(codeSpans(row))
	}
	if len(cells) > columns { // more cells than the header: the last one keeps the rest
		cells = append(cells[:columns-1], strings.Join(cells[columns-1:], "|"))
	}
	return cells
}

// codeSpans is where the inline code of text is: a run of backticks up to the
// next run of the same length.
func codeSpans(text string) [][]int {
	var spans [][]int
	runs := tickRun.FindAllStringIndex(text, -1)
	for k := 0; k < len(runs); k++ {
		if text[runs[k][0]] != '`' {
			continue // an escaped character
		}
		for n := k + 1; n < len(runs); n++ {
			end := runs[n]
			if text[end[0]] == '\\' && text[end[1]-1] == '`' { // no escapes inside code
				end = []int{end[0] + 1, end[1]}
			}
			if text[end[0]] == '`' && end[1]-end[0] == runs[k][1]-runs[k][0] {
				spans = append(spans, []int{runs[k][0], end[1]})
				k = n
				break
			}
		}
	}
	return spans
}

// holdCell holds the text of one cell. Code in double backticks, which bat
// does not read, becomes code in single ones with its own backticks held.
func holdCell(cell string) string {
	var b strings.Builder
	last := 0
	for _, c := range codeSpans(cell) {
		code := cell[c[0]:c[1]]
		n := len(code) - len(strings.TrimLeft(code, "`"))
		code = code[n : len(code)-n]
		if n > 1 && len(code) > 2 && code[0] == ' ' && code[len(code)-1] == ' ' {
			code = code[1 : len(code)-1] // the space that keeps a backtick off the run
		}
		b.WriteString(plainHeld.Replace(cell[last:c[0]]) + "`" + heldText.Replace(code) + "`")
		last = c[1]
	}
	cell = b.String() + plainHeld.Replace(cell[last:])

	paired := map[int]bool{} // the markers that are markup
	for _, e := range emphases([]string{cell}) {
		for i := range e.mark {
			paired[e.fromCol+i], paired[e.toCol+i] = true, true
		}
	}
	for _, m := range inlineMath.FindAllStringIndex(cell, -1) {
		paired[m[0]], paired[m[1]-1] = true, true
	}
	b.Reset()
	for i := 0; i < len(cell); i++ {
		switch c := cell[i]; {
		case c == '`': // code, as a lone one is held by now
			end := i + 1 + strings.IndexByte(cell[i+1:], '`')
			b.WriteString(cell[i : end+1])
			i = end
		case c == '\\' && i+1 < len(cell):
			b.WriteString(cell[i : i+2])
			i++
		case c == '$' && !paired[i]:
			b.WriteString(heldDollar)
		case c == '*' && !paired[i]:
			b.WriteString(heldStar)
		default:
			b.WriteByte(c)
		}
	}
	return b.String()
}
