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
// shows. A span's [ and ]{...} and an emphasis's markers show none.
type unit struct {
	text  string
	width int
	mark  string // the ` or $ around it, when it is a piece of wider code or math
	open  string // the attributes of the span it opens
	close bool   // it ends a span or emphasis, and stays with the text before it
}

var (
	tableRule = regexp.MustCompile(`^\s*\|[\s:|-]+\|?\s*$`)
	// what is kept whole: code, a note, a link or image, math, a citation, an
	// escaped character
	atom     = regexp.MustCompile("^(?:`[^`]*`|\\^\\[[^\\[\\]]+\\]|" + footRef.String() + "|!?" + cellLink + "|<https?://[^>\\s]+>|\\$[^\\s$][^$]*\\$|\\[@[^\\]]+\\]|" + escaped.String() + ")")
	bareURL  = regexp.MustCompile(`^https?://[^\s<>\]]+`)
	linkAtom = regexp.MustCompile("^" + cellLink + "$")
	// a piece of math: a script with what it raises, a command, a character
	mathToken = regexp.MustCompile(`[_^](?:\{[^{}]*\}|\\[A-Za-z]+|[^\\{])|\\[A-Za-z]+|\\.|.`)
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
	case whole[0] == '`':
		width = cols(whole) - 2
	case whole[0] == '$':
		width = cols(math(whole[1 : len(whole)-1]))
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
// is split too, math between its tokens. With the markers shown, every
// character is a unit, for the cell is drawn as written.
func units(cell string, room int, shown bool) []unit {
	var out []unit
	if shown {
		for _, g := range glyphs(cell) {
			out = append(out, unit{text: g, width: cols(g)})
		}
		return out
	}
	spans := map[int]unit{}
	ends := map[int]int{}
	for _, m := range allSpans(cell) {
		spans[m[0]], ends[m[0]] = unit{text: "[", open: cell[m[4]:m[5]]}, m[2]
		spans[m[3]], ends[m[3]] = unit{text: cell[m[3]:m[1]], close: true}, m[1]
	}
	for _, e := range emphases([]string{cell}) {
		spans[e.fromCol], ends[e.fromCol] = unit{text: e.mark}, e.fromCol+len(e.mark)
		spans[e.toCol], ends[e.toCol] = unit{text: e.mark, close: true}, e.toCol+len(e.mark)
	}
	for i := 0; i < len(cell); {
		if u, ok := spans[i]; ok {
			out = append(out, u)
			i = ends[i]
			continue
		}
		whole, _, _, width := atomAt(cell[i:])
		switch {
		case whole != "" && width > room && (whole[0] == '`' || whole[0] == '$'):
			out = append(out, pieces(whole[1:len(whole)-1], whole[:1], room)...)
		case whole != "":
			out = append(out, unit{text: whole, width: width})
		default:
			whole = glyphAt(cell[i:])
			out = append(out, unit{text: whole, width: cols(whole)})
		}
		i += len(whole)
	}
	return out
}

// pieces splits the text of code or math, whose marker is mark. A script wider
// than room becomes one script for each token in it.
func pieces(text, mark string, room int) []unit {
	var out []unit
	if mark == "`" {
		for _, g := range glyphs(text) {
			out = append(out, unit{text: g, width: cols(g), mark: mark})
		}
		return out
	}
	for _, t := range mathToken.FindAllString(text, -1) {
		width := cols(math(t))
		if width > room && strings.HasSuffix(t, "}") {
			for _, u := range pieces(t[2:len(t)-1], mark, room) {
				u.text = t[:1] + "{" + u.text + "}"
				u.width = cols(math(u.text))
				out = append(out, u)
			}
			continue
		}
		out = append(out, unit{text: t, width: width, mark: mark})
	}
	return out
}

// glyph is a character with the marks, skin tone or joined signs after it.
var glyph = regexp.MustCompile(`(?s)^.(?:[\x{FE0F}\p{Mn}\p{Me}\x{1F3FB}-\x{1F3FF}]|\x{200D}.)*`)

// glyphAt is the first glyph of text. One ASCII character before another needs
// no pattern, which is the usual case by far.
func glyphAt(text string) string {
	if text[0] < 128 && (len(text) == 1 || text[1] < 128) {
		return text[:1]
	}
	return glyph.FindString(text)
}

func glyphs(text string) []string {
	var out []string
	for ; text != ""; text = text[len(out[len(out)-1]):] {
		out = append(out, glyphAt(text))
	}
	return out
}

func isGap(u unit) bool { return u.text == " " }

// measure is the columns a cell shows on one line, and its longest word.
func measure(cell string, shown bool) (all, longest int) {
	word := 0
	for _, u := range units(cell, 1<<30, shown) {
		all += u.width
		if word += u.width; isGap(u) {
			word = 0
		}
		longest = max(longest, word)
	}
	return all, longest
}

// sameWord ends a line of a cell, its markers shown, whose word goes on in the
// next: a sealed space, which drawRow puts in place of the one at the border.
var sameWord = seal(" ")

// wrapCell breaks a cell into lines of at most width columns, at spaces where
// it can. What wraps, a span, code, math or emphasis, is closed and opened
// again, unless the markers are shown.
func wrapCell(cell string, width int, shown bool) []string {
	var lines, open []string
	line, used, mark := "", 0, ""
	put := func(u unit) {
		if u.mark != mark {
			line, mark = line+mark+u.mark, u.mark
		}
		switch {
		case u.close && u.text[0] == ']' && len(open) > 0:
			open = open[:len(open)-1]
		case u.open != "" || u.text == "[" && u.width == 0:
			open = append(open, u.open)
		}
		line, used = line+u.text, used+u.width
	}
	next := func() {
		line += mark
		for k := len(open) - 1; k >= 0; k-- {
			line += "]{" + open[k] + "}"
		}
		lines = append(lines, line)
		line, used, mark = strings.Repeat("[", len(open)), 0, ""
	}
	all := units(cell, width, shown)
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
		for cut := breakAt(all[i:end], width-used); i < end; i++ {
			if cut <= 0 && used > 0 { // a word longer than the column
				if shown {
					line += sameWord
				}
				next()
				cut = breakAt(all[i:end], width)
			}
			put(all[i])
			cut--
		}
		gap = unit{}
	}
	next()
	if !shown {
		closeParagraph(lines)
	}
	return lines
}

// breakAt is how many units of word go on a line with room columns left, all of
// them when they fit. A word that does not is broken after a / - _ or . when
// one stands in the last third of the line.
func breakAt(word []unit, room int) int {
	size, n := 0, 0
	for n < len(word) && size+word[n].width <= room {
		size += word[n].width
		n++
	}
	if n == len(word) {
		return n
	}
	for k, left := n, size; k > 0 && left > room*2/3; k-- {
		if strings.Contains("/-_.", unseal(word[k-1].text)) {
			n = k
			break
		}
		left -= word[k-1].width
	}
	for ; n < len(word) && word[n].close; n++ {
	}
	for ; n > 1 && word[n-1].width == 0 && !word[n-1].close; n-- { // what opens there goes on
	}
	return n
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
			label = seal(string(short[:min(len(short), max(width-4, 1))])) + "…" // sealed: a bracket in it is no markup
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
	whole := room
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
	if room < 0 {
		if room = 0; !narrowTo(widths, whole, leastCell) {
			return nil, false
		}
	}
	fits = true
	lack := 0
	for k, w := range widest {
		fits = fits && widths[k] >= min(longest[k], tightCell)
		lack += max(w-widths[k], 0)
	}
	for k, w := range widest {
		if w > widths[k] {
			widths[k] += min(room*(w-widths[k])/lack, w-widths[k])
		}
	}
	return widths, fits
}

// narrowTo takes from the widest of widths until they add up to room. It is
// false when that needs one under least.
func narrowTo(widths []int, room, least int) bool {
	for _, w := range widths {
		room -= w
	}
	for ; room < 0; room++ {
		most := 0
		for k, w := range widths {
			if w > widths[most] {
				most = k
			}
		}
		if widths[most] <= least {
			return false
		}
		widths[most]--
	}
	return true
}

// fitTable redraws a pipe table wider than room as a grid table whose cells
// wrap, with the notes of its URLs under it. ok is false when a column is too
// narrow to read; a table with too many columns comes back as it is.
func fitTable(table []string, room int, shown bool) (drawn []string, ok bool) {
	rows, widest, longest := measureTable(table, shown)
	aligns := alignsOf(table[1], len(widest))
	total := 3*len(widest) + 1
	for _, w := range widest {
		total += w
	}
	if total <= room && !shown {
		return table, true
	}
	if total <= room { // padded here: the tools count some glyphs otherwise
		for _, cells := range rows {
			drawn = append(drawn, drawRow(cells, widest, aligns))
		}
		return append([]string{drawn[0], ruleRow(widest, aligns, "-", "|")}, drawn[1:]...), true
	}
	// Claude Code indents a reply 2 columns; 2 more spare, so a row never wraps
	widths, ok := allot(widest, longest, room-4)
	if widths == nil {
		return table, false
	}
	return drawGrid(rows, widths, aligns, shown), ok
}

// measureTable is the cells of each row of a pipe table, and the widest cell
// and longest word of each column.
func measureTable(table []string, shown bool) (rows [][]string, widest, longest []int) {
	for r, line := range table {
		if r == 1 {
			continue
		}
		cells := strings.Split(strings.Trim(strings.TrimSpace(line), "|"), "|")
		for k, c := range cells {
			cells[k] = strings.TrimSpace(c)
			if k == len(widest) {
				widest, longest = append(widest, leastCell), append(longest, 0)
			}
			all, word := measure(cells[k], shown)
			widest[k], longest[k] = max(widest[k], all), max(longest[k], word)
		}
		rows = append(rows, cells)
	}
	return rows, widest, longest
}

// drawGrid draws rows, the header first, as a grid table with the notes of its
// URLs under it. A header with no text is left out.
func drawGrid(rows [][]string, widths []int, aligns []string, shown bool) []string {
	var drawn, notes []string
	border := ruleRow(widths, alignsOf("", len(widths)), "-", "+")
	if strings.Join(rows[0], "") == "" {
		drawn = append(drawn, ruleRow(widths, aligns, "-", "+"))
	} else {
		drawn = append(append(drawn, border), wrapRow(rows[0], widths, aligns, shown, &notes)...)
		drawn = append(drawn, ruleRow(widths, aligns, "=", "+"))
	}
	for _, cells := range rows[1:] {
		drawn = append(append(drawn, wrapRow(cells, widths, aligns, shown, &notes)...), border)
	}
	return append(drawn, notes...)
}

// wrapRow is the lines of one row of a grid table, its long URLs put in notes.
func wrapRow(cells []string, widths []int, aligns []string, shown bool, notes *[]string) []string {
	var rows [][]string
	for k, c := range cells {
		if !shown {
			c = noteLinks(c, widths[k], notes)
		}
		for n, line := range wrapCell(c, widths[k], shown) {
			if n == len(rows) {
				rows = append(rows, make([]string, len(widths)))
			}
			rows[n][k] = line
		}
	}
	var drawn []string
	for _, row := range rows {
		drawn = append(drawn, drawRow(row, widths, aligns))
	}
	return drawn
}

// alignsOf reads the alignment of each column off the line under the header of
// a pipe or a grid table.
func alignsOf(rule string, columns int) []string {
	aligns := strings.Split(strings.Repeat(alignNone, columns), "")
	for k, c := range strings.FieldsFunc(rule, func(r rune) bool { return strings.ContainsRune("|+ ", r) }) {
		left, right := strings.HasPrefix(c, ":"), strings.HasSuffix(c, ":")
		switch {
		case k >= columns:
		case left && right:
			aligns[k] = alignMid
		case right:
			aligns[k] = alignRight
		case left:
			aligns[k] = alignLeft
		}
	}
	return aligns
}

// padding is the spaces before and after a text that leaves spare columns.
func padding(spare int, align string) (before, after string) {
	left := 0
	switch spare = max(spare, 0); align {
	case alignRight:
		left = spare
	case alignMid:
		left = spare / 2
	}
	return strings.Repeat(" ", left), strings.Repeat(" ", spare-left)
}

func drawRow(cells []string, widths []int, aligns []string) string {
	line := "|"
	for k, w := range widths {
		c := ""
		if k < len(cells) {
			c = cells[k]
		}
		c, goesOn := strings.CutSuffix(c, sameWord)
		before, after := padding(w-cols(c), aligns[k])
		if after += " "; goesOn {
			after = sameWord + after[1:]
		}
		line += " " + before + c + after + "|"
	}
	return line
}

// ruleRow is a line between rows: edge fills it, corner stands at each border.
func ruleRow(widths []int, aligns []string, edge, corner string) string {
	line := corner
	for k, w := range widths {
		fill := strings.Repeat(edge, w)
		left, right := edge, edge
		if aligns[k] == alignLeft || aligns[k] == alignMid {
			left = ":"
		}
		if aligns[k] == alignRight || aligns[k] == alignMid {
			right = ":"
		}
		line += left + fill + right + corner
	}
	return line
}

// fitTables redraws each pipe table of lifted text that is wider than its
// place. One that cannot be read there is reported.
func fitTables(text string) (string, []finding) {
	var found []finding
	var out, open []string
	shown := asWritten()
	lines := strings.Split(text, "\n")
	list := false     // in a list, where a table's indent says what it belongs to; panache indents any other one too
	var around []bool // list, outside each open quote
	for i := 0; i < len(lines); {
		end := i
		for !codeOpen(open) && end < len(lines) && strings.HasPrefix(strings.TrimSpace(lines[end]), "|") {
			end++
		}
		if end < i+2 || !tableRule.MatchString(lines[i+1]) {
			end = max(end, i+1)
			if line := lines[i]; strings.TrimSpace(line) != "" && indentOf(line) == "" {
				list = item.MatchString(line)
			}
			switch strings.TrimSpace(lines[i]) {
			case quoteOpen:
				around, list = append(around, list), false
			case quoteEnd:
				around, list = around[:len(around)-1], around[len(around)-1]
			}
			open = stillOpen(lines[i:end], open)
			out = append(out, lines[i:end]...)
			i = end
			continue
		}
		indent := indentOf(lines[i])
		if !list {
			indent = ""
		}
		room := roomIn(open) - len(indent)
		drawn, ok := fitTable(lines[i:end], room, shown)
		if !ok {
			found = append(found, finding{"agent1-paint", "wide-table", i + 1,
				fmt.Sprintf("table has too many columns to be read within %d characters: split it, or turn its cells into a nested list", room),
				strings.TrimSpace(unseal(lines[i]))})
		}
		for _, line := range drawn {
			out = append(out, indent+strings.TrimSpace(line))
		}
		i = end
	}
	return strings.Join(out, "\n"), found
}

// fitHeadings breaks a heading wider than its place into several, each but the
// first marked as going on from the one before: they are drawn in one box.
func fitHeadings(text string) string {
	shown := asWritten()
	var out, open []string
	for _, line := range strings.Split(text, "\n") {
		quotes := "" // written here only with the markers shown, and then no box is drawn
		if strings.HasPrefix(line, ">") {
			quotes = quoteLeads.FindString(line)
		}
		m := heading.FindStringSubmatch(line[len(quotes):])
		if m == nil || codeOpen(open) {
			open = stillOpen([]string{line}, open)
			out = append(out, line)
			continue
		}
		title, room, next := m[2], roomIn(open)-4, "\n"+m[1]+" "+goesOn // 4 for the box
		if quotes != "" {
			room, next = limit-len(quotes)-len(m[1])-1, "\n"+quotes+strings.Repeat(" ", len(m[1])+1)
		}
		if shown {
			title = unseal(title)
		} else {
			title = attrsAtEnd.ReplaceAllString(title, "") // {#id .class} is a marker
		}
		var notes []string
		if all, _ := measure(title, shown); all > room {
			if !shown {
				title = noteLinks(title, room, &notes)
			}
			title = strings.ReplaceAll(strings.Join(wrapCell(title, room, shown), next), sameWord, "")
		}
		out = append(append(out, quotes+m[1]+" "+title), notes...)
	}
	return strings.Join(out, "\n")
}
