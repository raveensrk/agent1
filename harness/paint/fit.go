package main

// Tables too wide for the limit. fitTables gives each column its share of the
// room and wraps its cells, as a grid table. A URL with no room moves under
// the table as a numbered note; any other text too long for its column breaks.

import (
	"fmt"
	"regexp"
	"strings"
)

// The least a column is given: a word of up to shortCell columns stays whole,
// and a column under tightCell is reported, though the table is still drawn.
const (
	shortCell = 15
	tightCell = 8
	leastCell = 3
)

// unit is a piece of a cell that a line break never splits, and the columns it
// shows. A span's [ and ]{...} show none.
type unit struct {
	text  string
	width int
	open  string // the attributes of the span it opens
	close bool
}

// codeGap is a space inside code or math that is wrapped.
const codeGap = ""

var (
	tableRule = regexp.MustCompile(`^\s*\|[\s:|-]+\|?\s*$`)
	// what is kept whole: code, a note, a link or image, math, a citation, an
	// escaped character
	atom     = regexp.MustCompile("^(?:`[^`]*`|\\^\\[[^\\[\\]]+\\]|\\[\\^[^\\]]+\\]|!?" + cellLink + "|<https?://[^>\\s]+>|\\$[^\\s$][^$]*\\$|\\[@[^\\]]+\\]|\\\\.)")
	bareURL  = regexp.MustCompile(`^https?://[^\s<>\]]+`)
	linkAtom = regexp.MustCompile("^" + cellLink + "$")
)

const cellLink = `\[([^\[\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\)`

// atomAt is the atom at the start of text, "" for none, its text and its URL
// when it is a link, and the columns it shows.
func atomAt(text string) (whole, label, link string, width int) {
	if link = bareURL.FindString(text); link != "" {
		return link, "", link, cols(link)
	}
	whole = atom.FindString(text)
	switch {
	case whole == "":
	case whole[0] == '<':
		link = whole[1 : len(whole)-1]
		width = cols(link)
	case whole[0] == '`', whole[0] == '$':
		width = cols(whole) - 2
	case whole[0] == '\\':
		width = 1
	case whole[0] == '^', strings.HasPrefix(whole, "[^"):
		width = 3 // drawn as its number
	default:
		width = cols(whole)
		if m := linkAtom.FindStringSubmatch(strings.TrimPrefix(whole, "!")); m != nil {
			label, link = m[1], m[2]
			width = cols(plainText(label)) + cols(link) + 3 // text (url)
		}
	}
	return whole, label, link, width
}

// units splits a cell at what may not be broken. Code or math wider than room
// is split into its characters, each in markers of its own.
func units(cell string, room int) []unit {
	spans := map[int]unit{}
	ends := map[int]int{}
	for _, m := range allSpans(cell) {
		spans[m[0]], ends[m[0]] = unit{text: "[", open: cell[m[4]:m[5]]}, m[2]
		spans[m[3]], ends[m[3]] = unit{text: cell[m[3]:m[1]], close: true}, m[1]
	}
	var out []unit
	for i := 0; i < len(cell); {
		if u, ok := spans[i]; ok {
			out = append(out, u)
			i = ends[i]
			continue
		}
		whole, _, _, width := atomAt(cell[i:])
		switch {
		case whole != "" && width > room && (whole[0] == '`' || whole[0] == '$'):
			for _, r := range whole[1 : len(whole)-1] {
				if r == ' ' {
					out = append(out, unit{text: codeGap, width: 1})
				} else {
					out = append(out, unit{text: whole[:1] + string(r) + whole[:1], width: cols(string(r))})
				}
			}
		case whole != "":
			out = append(out, unit{text: whole, width: width})
		case cell[i] == '*': // a lone one is held: this is a marker
			whole = "*"
			out = append(out, unit{text: whole})
		default:
			for _, r := range cell[i:] {
				whole = string(r)
				break
			}
			out = append(out, unit{text: whole, width: cols(whole)})
		}
		i += len(whole)
	}
	return out
}

func isGap(u unit) bool { return u.text == " " || u.text == codeGap }

// measure is the columns a cell shows on one line, and its longest word.
func measure(cell string) (all, longest int) {
	word := 0
	for _, u := range units(cell, 1<<30) {
		all += u.width
		if word += u.width; isGap(u) {
			word = 0
		}
		longest = max(longest, word)
	}
	return all, longest
}

// joins puts code and math that units split back together, where its parts
// are on one line.
var joins = strings.NewReplacer("``", "", "$$", "", "`"+codeGap+"`", " ", "$"+codeGap+"$", " ", codeGap, " ")

// wrapCell breaks a cell into lines of at most width columns, at spaces where
// it can. A span that wraps is closed and opened again.
func wrapCell(cell string, width int) []string {
	var lines, open []string
	line, used := "", 0
	put := func(u unit) {
		switch {
		case u.close && len(open) > 0:
			open = open[:len(open)-1]
		case u.open != "" || u.text == "[" && u.width == 0:
			open = append(open, u.open)
		}
		line, used = line+u.text, used+u.width
	}
	next := func() {
		for k := len(open) - 1; k >= 0; k-- {
			line += "]{" + open[k] + "}"
		}
		lines = append(lines, joins.Replace(line))
		line, used = strings.Repeat("[", len(open)), 0
	}
	all := units(cell, width)
	gap := unit{}
	for i := 0; i < len(all); {
		if isGap(all[i]) {
			gap = all[i]
			i++
			continue
		}
		end, size := i, 0
		for ; end < len(all) && !isGap(all[end]); end++ {
			size += all[end].width
		}
		if used > 0 && gap.text != "" {
			if used+1+size > width {
				next()
			} else {
				put(gap)
			}
		}
		for ; i < end; i++ {
			if used > 0 && used+all[i].width > width {
				next() // a word longer than the column
			}
			put(all[i])
		}
		gap = unit{}
	}
	return append(lines, joins.Replace(line))
}

// noteLinks moves each URL of a cell that does not fit its column to a note:
// the link's text, or the start of a bare URL, stays in link blue.
func noteLinks(cell string, width int, notes *[]string) string {
	var b strings.Builder
	for i := 0; i < len(cell); {
		whole, label, link, size := atomAt(cell[i:])
		if whole == "" {
			b.WriteByte(cell[i])
			i++
			continue
		}
		i += len(whole)
		if link == "" || size <= width {
			b.WriteString(whole)
			continue
		}
		if label == "" {
			short := []rune(link[strings.Index(link, "//")+2:])
			label = string(short[:min(len(short), max(width-4, 1))]) + "…"
		}
		id := linkNote + hashOf(link)[:8]
		b.WriteString("[" + label + "]{.blue}[^" + id + "]")
		if note := "[^" + id + "]: " + link; !strings.Contains(strings.Join(*notes, "\n")+"\n", note+"\n") {
			*notes = append(*notes, note)
		}
	}
	return b.String()
}

// allot shares room between columns whose widest cells and longest words are
// given. Each column first gets its longest word, or the whole cell when that
// is short and there is room, and the rest goes by what each still lacks. fits
// is false when a column is too narrow for its words; widths is nil when the
// table has too many.
func allot(widest, longest []int, room int) (widths []int, fits bool) {
	room -= 3*len(widest) + 1 // borders and padding
	words := func(k int) int { return max(min(longest[k], shortCell), leastCell) }
	for k, w := range widest {
		if w > shortCell {
			w = words(k)
		}
		widths = append(widths, max(w, leastCell))
		room -= widths[k]
	}
	for k := range widths {
		if cut := widths[k] - words(k); room < 0 && cut > 0 {
			widths[k] -= cut
			room += cut
		}
	}
	fits = true
	for ; room < 0; room++ { // take from the widest
		most := 0
		for k, w := range widths {
			if w > widths[most] {
				most = k
			}
		}
		if widths[most] <= leastCell {
			return nil, false
		}
		widths[most]--
		fits = fits && widths[most] >= min(longest[most], tightCell)
	}
	lack := 0
	for k, w := range widest {
		lack += max(w-widths[k], 0)
	}
	for k, w := range widest {
		if w > widths[k] {
			widths[k] += min(room*(w-widths[k])/lack, w-widths[k])
		}
	}
	return widths, fits
}

// fitTable redraws a pipe table wider than room as a grid table whose cells
// wrap, with the notes of its URLs under it. ok is false when a column is too
// narrow to read; a table with too many columns comes back as it is.
func fitTable(table []string, room int) (drawn []string, ok bool) {
	var rows [][]string
	var widest, longest []int
	for r, line := range table {
		if r == 1 {
			continue
		}
		cells := strings.Split(strings.Trim(strings.TrimSpace(line), "|"), "|")
		for k, c := range cells {
			cells[k] = strings.TrimSpace(c)
			if k == len(widest) {
				widest, longest = append(widest, 0), append(longest, 0)
			}
			all, word := measure(cells[k])
			widest[k], longest[k] = max(widest[k], all), max(longest[k], word)
		}
		rows = append(rows, cells)
	}
	total := 3*len(widest) + 1
	for _, w := range widest {
		total += w
	}
	if total <= room {
		return table, true
	}
	// Claude Code indents a reply 2 columns; 2 more spare, so a row never wraps
	widths, ok := allot(widest, longest, room-4)
	if widths == nil {
		return table, false
	}
	var notes []string
	for r, cells := range rows {
		wrapped, height := make([][]string, len(widths)), 1
		for k, c := range cells {
			wrapped[k] = wrapCell(noteLinks(c, widths[k], &notes), widths[k])
			height = max(height, len(wrapped[k]))
		}
		edge := "-"
		if r == 1 {
			edge = "=" // under the header
		}
		drawn = append(drawn, gridRule(widths, edge))
		for n := range height {
			line := "|"
			for k, w := range widths {
				c := ""
				if n < len(wrapped[k]) {
					c = wrapped[k][n]
				}
				line += " " + c + strings.Repeat(" ", max(w-cols(spanText(c)), 0)) + " |"
			}
			drawn = append(drawn, line)
		}
	}
	edge := "-"
	if len(rows) == 1 {
		edge = "="
	}
	return append(append(drawn, gridRule(widths, edge)), notes...), ok
}

func gridRule(widths []int, edge string) string {
	line := "+"
	for _, w := range widths {
		line += strings.Repeat(edge, w+2) + "+"
	}
	return line
}

// fitTables redraws each pipe table wider than the limit. One that cannot be
// read within it is reported.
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
		table := lines[i:end]
		if len(table) >= 2 && tableRule.MatchString(table[1]) {
			room := roomIn(open)
			drawn, ok := fitTable(table, room)
			if !ok {
				found = append(found, finding{"agent1-paint", "wide-table", i + 1,
					fmt.Sprintf("table has too many columns to be read within %d characters: split it, or turn its cells into a nested list", room),
					strings.TrimSpace(restoreCells(table[0]))})
			}
			table = drawn
		}
		out = append(out, table...)
		i = end
	}
	return strings.Join(out, "\n"), found
}
