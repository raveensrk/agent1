package main

// Text in a table cell that a tool could take for markup. rumdl and panache
// read a whole row at once: a | in a cell ends the cell, and a lone backtick,
// $ or bracket pairs with one in the next cell. holdCells seals each before
// any tool runs (see seal), and unseal puts it back once bat has painted.

import (
	"regexp"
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
	for i, line := range lines {
		after := stillOpen([]string{line}, open)
		code := codeOpen(open) || codeOpen(after)
		row := !code && strings.Contains(line, "|")
		open = after
		if !row {
			columns = 0
			if !code {
				lines[i] = holdTicks(line, shown)
			}
			continue
		}
		indent, body := indentOf(line), strings.TrimSpace(line)
		if columns > 0 && looseRule.MatchString(line) {
			lines[i] = indent + "|" + strings.Trim(body, "|") + "|"
			continue
		}
		if columns == 0 {
			if i+1 == len(lines) || !looseRule.MatchString(lines[i+1]) || !strings.Contains(lines[i+1], "|") {
				lines[i] = holdTicks(line, shown)
				continue
			}
			columns = strings.Count(strings.Trim(strings.TrimSpace(lines[i+1]), "|"), "|") + 1
		}
		cells := splitRow(body, columns)
		for k, c := range cells {
			cells[k] = holdLone(holdText(strings.TrimSpace(c), shown))
		}
		lines[i] = indent + "| " + strings.Join(cells, " | ") + " |"
	}
	return strings.Join(lines, "\n")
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

// splitRow is the cells of a table row, as many as it has columns. Pandoc drops
// the cells past the last column; here the last one keeps their text.
func splitRow(row string, columns int) []string {
	row = strings.TrimPrefix(row, "|")
	var cells []string
	last := 0
	for i := 0; i < len(row); {
		_, size := pieceAt(row[i:])
		if i += size; row[i-1] == '|' && size == 1 {
			cells = append(cells, row[last:i-1])
			last = i
		}
	}
	if last < len(row) {
		cells = append(cells, row[last:])
	}
	for len(cells) < columns {
		cells = append(cells, "")
	}
	return append(cells[:columns-1:columns-1], strings.Join(cells[columns-1:], "|"))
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

// holdLone holds each marker of a cell that pairs with no other in it.
// holdText comes first: every backtick left is code's.
func holdLone(cell string) string {
	kept := make([]bool, len(cell))
	keep := func(from, to int) {
		for i := from; i < to; i++ {
			kept[i] = true
		}
	}
	whole := keptWhole.FindAllStringIndex(cell, -1)
	for _, m := range whole {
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
	var brackets []int
	for i := 0; i < len(cell); i++ {
		switch {
		case kept[i]:
		case cell[i] == '[':
			brackets = append(brackets, i)
		case cell[i] == ']' && len(brackets) > 0:
			from := brackets[len(brackets)-1]
			brackets = brackets[:len(brackets)-1]
			if strings.TrimSpace(cell[from+1:i]) != "" {
				kept[from], kept[i] = true, true
			}
		}
	}
	var b strings.Builder
	for i := range len(cell) {
		if !kept[i] && strings.IndexByte("$*_~=^[]{}<>", cell[i]) >= 0 {
			b.WriteString(seal(cell[i : i+1]))
		} else {
			b.WriteByte(cell[i])
		}
	}
	return b.String()
}
