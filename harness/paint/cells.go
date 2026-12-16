package main

// Text in a table cell that a tool could take for markup. rumdl and panache
// read a whole row at once: a | in a cell ends the cell, and a lone backtick,
// $ or bracket pairs with one in the next cell. holdCells seals each before
// any tool runs (see seal), and unseal puts it back once bat has painted.

import (
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"
)

// looseRule is the line under a table's header, its outer borders optional.
var looseRule = regexp.MustCompile(`^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$`)

// holdCells holds the cells of each pipe table outside code blocks.
func holdCells(text string) string {
	shown := asWritten()
	lines := strings.Split(text, "\n")
	var open []string
	columns := 0 // of the table the line is in, 0 outside one
	for i := 0; i < len(lines); i++ {
		if !codeOpen(open) {
			lines = pipeGrid(lines, i, open)
		}
		line := lines[i]
		after := stillOpen([]string{line}, open)
		code := codeOpen(open) || codeOpen(after)
		open = after
		body := strings.TrimSpace(line)
		switch {
		case code:
			columns = 0
		case !strings.Contains(line, "|"), columns == 0 && (i+1 == len(lines) || !looseRule.MatchString(lines[i+1]) || !strings.Contains(lines[i+1], "|")):
			columns = 0
			lines[i] = holdTicks(line, shown)
		case columns > 0 && looseRule.MatchString(line):
			lines[i] = indentOf(line) + "|" + strings.Trim(body, "|") + "|"
		default:
			if columns == 0 {
				columns = strings.Count(strings.Trim(strings.TrimSpace(lines[i+1]), "|"), "|") + 1
			}
			cells := splitRow(body, columns)
			for k, c := range cells {
				cells[k] = holdLone(holdText(strings.TrimSpace(c), shown))
			}
			lines[i] = indentOf(line) + "| " + strings.Join(cells, " | ") + " |"
		}
	}
	return strings.Join(lines, "\n")
}

// gridLine is whether line can be one of a grid table.
func gridLine(line string) bool {
	return strings.HasPrefix(strings.TrimSpace(line), "|") || gridEdge.MatchString(line)
}

// gridEnd is where the grid table that starts at lines[i] ends, i when none does.
func gridEnd(lines []string, i int) int {
	if !gridEdge.MatchString(lines[i]) || i > 0 && gridLine(lines[i-1]) {
		return i
	}
	end := i
	for end < len(lines) && gridLine(lines[end]) {
		end++
	}
	if end < i+3 || !gridEdge.MatchString(lines[end-1]) {
		return i
	}
	return end
}

// pipeGrid writes the grid table that starts at lines[i] as a pipe table when it
// is wider than its place, so that its cells wrap as any other's. A grid with no
// header gets an empty one, which is not drawn.
func pipeGrid(lines []string, i int, open []string) []string {
	end, wide, head := gridEnd(lines, i), false, 0
	if end == i {
		return lines
	}
	urls := refURLs(lines)
	table := make([]string, end-i) // as format will draw it
	for k, line := range lines[i:end] {
		table[k] = inlineRefs(line, urls)
		if strings.Contains(line, "=") && gridEdge.MatchString(line) && head == 0 && k > 0 {
			head = i + k
		}
	}
	for _, line := range append(table, straighten(table)...) {
		wide = wide || cols(strings.TrimRight(line, " ")) > roomIn(open)
	}
	if !wide {
		return lines
	}
	indent, edge := indentOf(lines[i]), strings.TrimSpace(lines[i])
	columns := strings.Count(edge, "+") - 1
	rule := edge // a grid with no header has its alignment in its first line
	var rows []string
	if head > 0 {
		rule = strings.TrimSpace(lines[head])
	} else {
		rows = append(rows, indent+"|"+strings.Repeat("  |", columns))
	}
	cells := make([]string, columns)
	for _, line := range lines[i+1 : end] {
		if !gridEdge.MatchString(line) {
			for k, c := range cutGrid(strings.TrimSpace(line), edge) {
				cells[k] = strings.TrimSpace(cells[k] + " " + strings.TrimSpace(c))
			}
			continue
		}
		rows = append(rows, indent+"| "+strings.Join(cells, " | ")+" |")
		cells = make([]string, columns)
	}
	rule = strings.NewReplacer("+", "|", "=", "-").Replace(rule)
	rows = append(rows[:1:1], append([]string{indent + rule}, rows[1:]...)...)
	return append(lines[:i:i], append(rows, lines[end:]...)...)
}

// cutGrid is the cells of a line of a grid table, each | in one sealed. They
// end under the + signs of edge; a line drawn askew is split at its pipes.
func cutGrid(line, edge string) []string {
	var cells []string
	cell, at := "", 0
	for _, g := range glyphs(line) {
		corner := at < len(edge) && edge[at] == '+'
		switch {
		case corner && g != "|":
			return splitRow(line, strings.Count(edge, "+")-1)
		case corner && at > 0:
			cells, cell = append(cells, cell), ""
		case g == "|" && at > 0 && !strings.HasSuffix(cell, `\`):
			cell += seal(g)
		case at > 0:
			cell += g
		}
		at += cols(g)
	}
	if at != len(edge) {
		return splitRow(line, strings.Count(edge, "+")-1)
	}
	return cells
}

// askew is whether a border of a grid table's line stands off those of edge, the
// table's first line. A line with fewer borders has a cell over several columns.
func askew(line, edge string) bool {
	off, borders, at := false, 0, 0
	for _, g := range glyphs(line) {
		if g == line[:1] {
			borders++
		}
		off = off || at < len(edge) && edge[at] == '+' && g != "|" && g != "+"
		at += cols(g)
	}
	return at != len(edge) || off && borders >= strings.Count(edge, "+")
}

// straighten draws a grid table with a line askew again, each column as wide as
// its widest cell.
func straighten(table []string) []string {
	indent, edge := indentOf(table[0]), strings.TrimSpace(table[0])
	if !slices.ContainsFunc(table, func(line string) bool { return askew(strings.TrimSpace(line), edge) }) {
		return table
	}
	columns := strings.Count(edge, "+") - 1
	widths := make([]int, columns)
	rows := make([][]string, len(table)) // nil for a border
	for r, line := range table {
		if gridEdge.MatchString(line) {
			continue
		}
		rows[r] = cutGrid(strings.TrimSpace(line), edge)
		for k, c := range rows[r] {
			rows[r][k] = strings.TrimRight(strings.TrimPrefix(c, " "), " ")
			widths[k] = max(widths[k], cols(rows[r][k]), leastCell)
		}
	}
	drawn := make([]string, len(table))
	for r, cells := range rows {
		if fill := "-"; cells == nil {
			if strings.Contains(table[r], "=") {
				fill = "="
			}
			drawn[r] = indent + ruleRow(widths, alignsOf(table[r], columns), fill, "+")
		} else {
			drawn[r] = indent + drawRow(cells, widths, alignsOf("", columns))
		}
	}
	return drawn
}

// heldGrid is the only row of the grid table that stands for each held one.
const heldGrid = "\U0010FFF0"

var heldRow = regexp.MustCompile(`^(\s*)\| ` + heldGrid + ` *\|$`)

// holdGrids takes the grid tables out of lifted text, drawn straight, and leaves
// a small one in place of each: panache reads some for a paragraph, at a cost
// that grows with the square of its lines. One right under text is a part of its
// paragraph, and stays.
func holdGrids(text string) (string, [][]string) {
	var out, open []string
	var grids [][]string
	lines := strings.Split(text, "\n")
	for i := 0; i < len(lines); i++ {
		end := i
		if !codeOpen(open) {
			end = gridEnd(lines, i)
		}
		if end == i {
			open = stillOpen(lines[i:i+1], open)
			out = append(out, lines[i])
			continue
		}
		grid := straighten(lines[i:end])
		edge := strings.TrimSpace(grid[0])
		for k, line := range grid {
			if strings.Count(line, "|") > strings.Count(edge, "+") { // a cell holds one
				grid[k] = indentOf(line) + "|" + strings.Join(cutGrid(strings.TrimSpace(line), edge), "|") + "|"
			}
		}
		if i > 0 && !blockEdge.MatchString(lines[i-1]) {
			out = append(out, grid...)
		} else {
			indent := indentOf(grid[0])
			out = append(out, indent+"+---+", indent+"| "+heldGrid+" |", indent+"+---+")
			grids = append(grids, grid)
		}
		i = end - 1
	}
	return strings.Join(out, "\n"), grids
}

// blockEdge is a line a grid table may follow at once.
var blockEdge = regexp.MustCompile("^\\s*($|#{1,6}\\s|:::|```|~~~)")

// restoreGrids puts the grid tables back, each at the indent of what stood for it.
func restoreGrids(text string, grids [][]string) string {
	var out []string
	lines := strings.Split(text, "\n")
	for i := 0; i < len(lines); i++ {
		if i+1 < len(lines) && len(grids) > 0 {
			if m := heldRow.FindStringSubmatch(lines[i+1]); m != nil {
				for _, line := range grids[0] {
					out = append(out, m[1]+strings.TrimSpace(line))
				}
				grids = grids[1:]
				i += 2
				continue
			}
		}
		out = append(out, lines[i])
	}
	return strings.Join(out, "\n")
}

// pieceAt is the size of what stands at the start of text and a | cannot end,
// as pandoc reads a row: an escaped character, inline code or math, which kind
// names by its first character. Anything else is one character of kind 0.
func pieceAt(text string) (kind byte, size int) {
	_, one := utf8.DecodeRuneInString(text)
	switch text[0] {
	case '\\':
		if len(text) > 1 {
			_, next := utf8.DecodeRuneInString(text[1:])
			return '\\', 1 + next
		}
	case '`':
		run := len(text) - len(strings.TrimLeft(text, "`"))
		for i := run; i < len(text); {
			n := len(text[i:]) - len(strings.TrimLeft(text[i:], "`"))
			if n == run {
				return '`', i + n
			}
			i += max(n, 1)
		}
	case '$':
		if k := strings.Index(text[1:], "$$"); k > 1 && text[1] == '$' { // $$ x $$
			return '$', k + 3
		}
		for i := 1; i < len(text) && !strings.ContainsRune(" \t", rune(text[1])); i++ {
			if text[i] == '\\' {
				i++
			} else if text[i] == '$' && i > 1 {
				if strings.ContainsRune(" \t", rune(text[i-1])) || i+1 < len(text) && '0' <= text[i+1] && text[i+1] <= '9' {
					break
				}
				return '$', i + 1
			}
		}
	}
	return 0, one
}

// splitRow is the cells of a table row, as many as it has columns. Every | not
// escaped is a border; only when that gives too many cells may code or math
// hold one, as pandoc reads it. The last cell keeps the text past it.
func splitRow(row string, columns int) []string {
	row = strings.TrimPrefix(row, "|")
	cells := cutRow(row, false)
	if len(cells) > columns {
		cells = cutRow(row, true)
	}
	for len(cells) < columns {
		cells = append(cells, "")
	}
	return append(cells[:columns-1:columns-1], strings.Join(cells[columns-1:], "|"))
}

// cutRow cuts row at each | not escaped, nor, with whole, in code or math.
func cutRow(row string, whole bool) []string {
	var cells []string
	last := 0
	for i := 0; i < len(row); {
		size := 1
		if whole || row[i] == '\\' {
			_, size = pieceAt(row[i:])
		}
		if i += size; row[i-1] == '|' && size == 1 {
			cells = append(cells, row[last:i-1])
			last = i
		}
	}
	if last < len(row) {
		cells = append(cells, row[last:])
	}
	return cells
}

// holdText holds each | of a cell, and each backtick that marks no code. Code
// in double backticks, which bat does not read, becomes code in single ones.
// With the markers shown, code and escapes are held whole, as written.
func holdText(cell string, shown bool) string {
	var b strings.Builder
	for i := 0; i < len(cell); {
		kind, size := pieceAt(cell[i:])
		part := cell[i : i+size]
		switch {
		case kind == '`' && shown, kind == '\\' && (shown || strings.Contains("|`$", part[1:])):
			if !shown {
				part = part[1:]
			}
			b.WriteString(holdWords(part))
		case kind == '`':
			b.WriteString("`" + holdWords(strings.ReplaceAll(codeIn(part), `\|`, "|")) + "`")
		case part == "`":
			b.WriteString(seal(part))
		default:
			b.WriteString(strings.ReplaceAll(part, "|", seal("|")))
		}
		i += size
	}
	return b.String()
}

// codeIn is the text of inline code, as written between its backticks.
func codeIn(part string) string {
	run := len(part) - len(strings.TrimLeft(part, "`"))
	code := part[run : len(part)-run]
	if t := strings.TrimSpace(code); t != "" {
		return t
	}
	return code
}

// holdTicks makes code in double backticks on a line outside a table code in
// single ones, for every step here reads only those, with its own backticks
// held. With the markers shown it is held whole.
func holdTicks(line string, shown bool) string {
	var b strings.Builder
	for i := 0; i < len(line); {
		kind, size := pieceAt(line[i:])
		part := line[i : i+size]
		if kind == '`' && strings.HasPrefix(part, "``") {
			if shown {
				part = seal(part)
			} else {
				part = "`" + strings.ReplaceAll(codeIn(part), "`", seal("`")) + "`"
			}
		}
		b.WriteString(part)
		i += size
	}
	return b.String()
}

// holdWords seals text but for its spaces, where a cell may wrap.
func holdWords(text string) string {
	return strings.ReplaceAll(seal(text), seal(" "), " ")
}

var (
	// markup that is kept whole
	keptWhole = regexp.MustCompile("`[^`]*`(?:\\{[^}]*\\})?|" + `\\.|!?` + cellLink + `|` + footRef.String() + `|\[@[^\]]+\]|\[[^\[\]]+\]\[[^\[\]]*\]|` + inlineMath.String() + `|https?://[^\s<>\]]+`)
	// and markup whose markers stand around its text
	keptEdges = regexp.MustCompile(`\^\[([^\[\]]+)\]|<(https?://[^>\s]+)>|\^([^\s^\[]+)\^|~([^\s~]+)~`)
)

// loneMarks are the characters of a cell that holdLone seals when they pair
// with nothing.
const loneMarks = "$*_~=^[]{}<>"

// holdLone holds each marker of a cell that pairs with no other in it.
// holdText comes first: every backtick left is code's.
func holdLone(cell string) string {
	if !strings.ContainsAny(cell, loneMarks) {
		return cell
	}
	kept := pairedMarks(cell)
	keepBrackets(cell, kept)
	var b strings.Builder
	for i := range len(cell) {
		if !kept[i] && strings.IndexByte(loneMarks, cell[i]) >= 0 {
			b.WriteString(seal(cell[i : i+1]))
		} else {
			b.WriteByte(cell[i])
		}
	}
	return b.String()
}

// pairedMarks is, for each byte of cell, whether it is in markup that is kept
// whole or in the markers around some text.
func pairedMarks(cell string) []bool {
	kept := make([]bool, len(cell))
	keep := func(from, to int) {
		for i := from; i < to; i++ {
			kept[i] = true
		}
	}
	for _, m := range keptWhole.FindAllStringIndex(cell, -1) {
		keep(m[0], m[1])
	}
	for _, e := range emphases([]string{cell}) {
		keep(e.fromCol, e.fromCol+len(e.mark))
		keep(e.toCol, e.toCol+len(e.mark))
	}
	for _, m := range keptEdges.FindAllStringSubmatchIndex(cell, -1) {
		for g := 2; g < len(m); g += 2 {
			if m[g] >= 0 && !kept[m[0]] {
				keep(m[0], m[g])
				keep(m[g+1], m[1])
			}
		}
	}
	for _, m := range allSpans(cell) {
		keep(m[0], m[2])
		keep(m[3], m[1])
	}
	return kept
}

// keepBrackets keeps each pair of plain brackets around some text.
func keepBrackets(cell string, kept []bool) {
	var open []int
	for i := range len(cell) {
		switch {
		case kept[i]:
		case cell[i] == '[':
			open = append(open, i)
		case cell[i] == ']' && len(open) > 0:
			from := open[len(open)-1]
			open = open[:len(open)-1]
			if strings.TrimSpace(cell[from+1:i]) != "" {
				kept[from], kept[i] = true, true
			}
		}
	}
}
