package main

// Color spans: [text]{.red} by name, [text]{color=#ff8800} by hex. prose
// turns one into a colorOn mark, styled turns the mark into true color, and
// format wraps spans by their visible width.

import (
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

// colorList is the one list of span color names: the map, the help text and
// the lint message are built from it.
var colorList = []struct{ name, hex string }{
	{"red", "ff5f5f"}, {"green", "5fd75f"}, {"blue", "5fafff"}, {"yellow", "ffd75f"},
	{"orange", "ffaf5f"}, {"purple", "d787ff"}, {"cyan", "5fd7d7"}, {"pink", "ff87d7"},
	{"white", "eeeeee"}, {"grey", "a8a8a8"}, {"gray", "a8a8a8"},
}

// colorNames are the class names a color span may give in place of a hex.
var colorNames = func() map[string]string {
	m := map[string]string{}
	for _, c := range colorList {
		m[c.name] = c.hex
	}
	return m
}()

// colorWords lists the names, space separated, for help and lint.
func colorWords() string {
	var names []string
	for _, c := range colorList {
		names = append(names, c.name)
	}
	return strings.Join(names, " ")
}

var hexColor = regexp.MustCompile(`(?i)^#?([0-9a-f]{6}|[0-9a-f]{3})$`)

// guessedColors are class names that read as a color but are not in
// colorList: a span with one of them is a color attempt, and lint reports it.
// Other unknown classes (.sidebar, .smallcaps) are plain spans, not reported.
var guessedColors = map[string]bool{
	"magenta": true, "violet": true, "brown": true, "black": true, "lime": true,
	"teal": true, "navy": true, "maroon": true, "olive": true, "silver": true,
	"gold": true, "indigo": true, "crimson": true, "aqua": true, "fuchsia": true,
	"amber": true, "lavender": true, "turquoise": true, "beige": true,
}

// spanColor reads an attribute list. hex is the six digit color, "" for none;
// bad names a color attempt that is not a known color, for lint.
func spanColor(attrs string) (hex, bad string) {
	for _, a := range strings.Fields(attrs) {
		switch {
		case strings.HasPrefix(strings.ToLower(a), "color="), strings.HasPrefix(strings.ToLower(a), "fg="):
			m := hexColor.FindStringSubmatch(strings.Trim(a[strings.Index(a, "=")+1:], `"'`))
			if m == nil {
				bad = a
				continue
			}
			h := strings.ToLower(m[1])
			if len(h) == 3 {
				h = string([]byte{h[0], h[0], h[1], h[1], h[2], h[2]})
			}
			if hex == "" {
				hex = h
			}
		case strings.HasPrefix(strings.ToLower(a), "bg="):
			if hexOf(a[len("bg="):]) == "" {
				bad = a
			}
		case strings.HasPrefix(a, "."):
			name := strings.ToLower(a[1:])
			if h, ok := colorNames[name]; ok {
				if hex == "" {
					hex = h
				}
			} else if guessedColors[name] {
				bad = a
			}
		}
	}
	return hex, bad
}

// hexOf is a #rgb or #rrggbb value as six lower hex digits, "" when not one.
func hexOf(v string) string {
	m := hexColor.FindStringSubmatch(strings.Trim(v, `"'`))
	if m == nil {
		return ""
	}
	h := strings.ToLower(m[1])
	if len(h) == 3 {
		h = string([]byte{h[0], h[0], h[1], h[1], h[2], h[2]})
	}
	return h
}

// spanBg reads the bg=#rrggbb of an attribute list, "" for none.
func spanBg(attrs string) string {
	for _, a := range strings.Fields(attrs) {
		if strings.HasPrefix(strings.ToLower(a), "bg=") {
			if h := hexOf(a[len("bg="):]); h != "" {
				return h
			}
		}
	}
	return ""
}

// allSpans returns every span of line, nested ones too, sorted by start,
// whose span does not start inside inline code: "`[x]{.red}`" is code, not a
// span. Each is start, end, text start, text end, attrs start, attrs end. A
// bracket stack matches them, so spans nest to any depth and plain brackets
// may sit inside: [a [b] c]{.red}.
func allSpans(line string) [][]int {
	codes := inlineCode.FindAllStringIndex(line, -1)
	var spans [][]int
	var stack []int
	for i := 0; i < len(line); i++ {
		for len(codes) > 0 && codes[0][1] <= i {
			codes = codes[1:]
		}
		if len(codes) > 0 && i == codes[0][0] {
			i = codes[0][1] - 1
			continue
		}
		switch line[i] {
		case '[':
			stack = append(stack, i)
		case ']':
			if len(stack) == 0 {
				continue
			}
			open := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			if i+1 < len(line) && line[i+1] == '{' {
				// the attribute list ends at the first }; one that meets a bracket
				// or the line end first is no span, so its text stays as written
				if k := strings.IndexAny(line[i+2:], "}[]\n"); k >= 0 && line[i+2+k] == '}' {
					spans = append(spans, []int{open, i + 3 + k, open + 1, i, i + 2, i + 2 + k})
					i += 2 + k
				}
			}
		}
	}
	sort.Slice(spans, func(a, b int) bool { return spans[a][0] < spans[b][0] })
	return spans
}

// spansOutsideCode returns the outermost spans of line, as allSpans does.
func spansOutsideCode(line string) [][]int {
	var top [][]int
	for _, m := range allSpans(line) {
		if len(top) == 0 || m[0] >= top[len(top)-1][1] {
			top = append(top, m)
		}
	}
	return top
}

// emphasisRun is a * or _ run: bat sets its own color inside emphasis and
// resets it after, so the span color is set again after each run.
var emphasisRun = regexp.MustCompile(`\*{1,3}|_{1,3}`)

// afterClosingRuns puts on after each emphasis run of t that closes an
// emphasis: one with a non-space before it and a space, punctuation or the
// end after it. A mark after an opening run would stop pandoc and bat from
// reading the emphasis; an underscore inside a word is no emphasis at all.
func afterClosingRuns(t, on string) string {
	var b strings.Builder
	last := 0
	for _, m := range emphasisRun.FindAllStringIndex(t, -1) {
		prev, _ := utf8.DecodeLastRuneInString(t[:m[0]])
		next, _ := utf8.DecodeRuneInString(t[m[1]:])
		closes := m[0] > 0 && !unicode.IsSpace(prev) &&
			(m[1] == len(t) || unicode.IsSpace(next) || (unicode.IsPunct(next) && next != '_'))
		b.WriteString(t[last:m[1]])
		if closes {
			b.WriteString(on)
		}
		last = m[1]
	}
	return b.String() + t[last:]
}

// colorAgain puts on after each thing of t at which bat resets the color: inline
// code and a closing emphasis run.
func colorAgain(t, on string) string {
	t = outside(inlineCode, t, func(t string) string { return afterClosingRuns(t, on) })
	return inlineCode.ReplaceAllStringFunc(t, func(c string) string { return c + on })
}

// colorSpans turns each color span of line that is not in inline code into
// marks. The color is set again after inline code and after a closing
// emphasis run, since bat resets the color there. An empty span draws nothing.
func colorSpans(line string) string { return spanMarks(line, "") }

// spanMarks colors the spans of line, whose own color mark is on ("" for
// none). A nested span draws in its own color, or as it would alone, and on
// is set again after it ends, so the innermost color wins.
func spanMarks(line, on string) string {
	plain := func(t string) string { // text of line outside any span
		if on == "" {
			return t
		}
		return colorAgain(t, on)
	}
	var b strings.Builder
	last := 0
	for _, m := range spansOutsideCode(line) {
		b.WriteString(plain(line[last:m[0]]))
		last = m[1]
		body := line[m[2]:m[3]]
		attrs := line[m[4]:m[5]]
		own := statusOn[strings.ToLower(strings.TrimPrefix(attrs, "."))]
		if hex, _ := spanColor(attrs); hex != "" {
			own = colorOn + hex + colorOn // the closing mark keeps the hex from touching a * after it
		}
		if bg := spanBg(attrs); bg != "" {
			own = dimOff + own + bgOn + bg + bgOn // a reset first: Claude Code keeps the old text color otherwise
		}
		switch {
		case body == "":
			continue
		case attrs == ".smallcaps":
			b.WriteString("[" + spanMarks(body, on) + line[m[3]:m[1]] + on) // drawn later, by prose
		case own == "": // a class with no look
			b.WriteString(spanMarks(body, on))
		default:
			b.WriteString(own + spanMarks(body, own) + dimOff + on)
		}
	}
	return b.String() + plain(line[last:])
}

// Placeholders for format: each word of a span becomes a token of the same
// width, a start rune that numbers it, then filler runes. panache then wraps
// by what shows, never splits a word, and never sees the span's code (it
// drops the space after inline code inside a span).
const (
	tokenBase   = 0x100001
	tokenFiller = '\U00100000'
)

// piece is text that sits in one chain of spans: path holds an index into
// the held attrs for each span, outermost first.
type piece struct {
	text string
	path []int
}

type spanWord []piece

// spanWords splits the text of a span, nested spans and all, into words at
// spaces; inline code stays one word. path is the chain of the span itself.
func spanWords(body string, path []int, attrs *[]string) []spanWord {
	type unit struct {
		text string
		path []int
	}
	var units []unit
	var walk func(t string, path []int)
	walk = func(t string, path []int) {
		text := func(t string) {
			for i := 0; i < len(t); {
				n := 1
				if m := inlineCode.FindStringIndex(t[i:]); m != nil && m[0] == 0 {
					n = m[1]
				}
				units = append(units, unit{t[i : i+n], path})
				i += n
			}
		}
		last := 0
		for _, m := range spansOutsideCode(t) {
			text(t[last:m[0]])
			last = m[1]
			*attrs = append(*attrs, t[m[4]:m[5]])
			walk(t[m[2]:m[3]], append(path[:len(path):len(path)], len(*attrs)-1))
		}
		text(t[last:])
	}
	walk(body, path)
	var words []spanWord
	var cur spanWord
	for _, u := range units {
		switch {
		case u.text == " ":
			if cur != nil {
				words = append(words, cur)
			}
			cur = nil
		case cur != nil && slices.Equal(cur[len(cur)-1].path, u.path):
			cur[len(cur)-1].text += u.text
		default:
			cur = append(cur, piece{u.text, u.path})
		}
	}
	if cur != nil {
		words = append(words, cur)
	}
	return words
}

// common is how many spans the two chains share from the outside in.
func common(a, b []int) int {
	n := 0
	for n < len(a) && n < len(b) && a[n] == b[n] {
		n++
	}
	return n
}

func (w spanWord) text() string {
	s := ""
	for _, p := range w {
		s += p.text
	}
	return s
}

// held is what holdSpans took out: the words in token order, and each
// span's attrs.
type held struct {
	words []spanWord
	attrs []string
}

// holdSpans replaces each span's words with tokens, outside code fences. With
// the markers shown they are words of it too.
func holdSpans(text string) (string, held) {
	var h held
	shown := asWritten()
	text = outsideFences(text, func(line string) string {
		var b strings.Builder
		last := 0
		for _, m := range spansOutsideCode(line) {
			var words []spanWord
			if shown {
				for _, w := range word.FindAllString(line[m[0]:m[1]], -1) {
					words = append(words, spanWord{{text: w}})
				}
			} else {
				h.attrs = append(h.attrs, line[m[4]:m[5]])
				words = spanWords(line[m[2]:m[3]], []int{len(h.attrs) - 1}, &h.attrs)
			}
			if len(words) == 0 {
				continue
			}
			b.WriteString(line[last:m[0]])
			last = m[1]
			for k, w := range words {
				if k > 0 {
					b.WriteByte(' ')
				}
				b.WriteRune(rune(tokenBase + len(h.words)))
				b.WriteString(strings.Repeat(string(tokenFiller), max(cols(w.text())-1, 0)))
				h.words = append(h.words, w)
			}
		}
		return b.String() + line[last:]
	})
	return text, h
}

// restoreSpans puts the words back. The words of one span on one line become
// one span again, nested spans inside it too, so a span that wrapped keeps
// its attributes on each line.
func restoreSpans(text string, h held) string {
	if len(h.words) == 0 {
		return text
	}
	rs := []rune(text)
	at := func(i int) int { // the token number at rune i, or -1
		if i < len(rs) && rs[i] >= tokenBase && int(rs[i]-tokenBase) < len(h.words) {
			return int(rs[i] - tokenBase)
		}
		return -1
	}
	skip := func(i int) int { // past a token's fillers, and the space panache puts among them in math
		for i++; i < len(rs) && (rs[i] == tokenFiller || unicode.IsSpace(rs[i]) && i+1 < len(rs) && rs[i+1] == tokenFiller); i++ {
		}
		return i
	}
	var b strings.Builder
	var cur []int
	move := func(to []int) { // close and open spans to stand in chain to
		n := common(cur, to)
		for k := len(cur) - 1; k >= n; k-- {
			b.WriteString("]{" + h.attrs[cur[k]] + "}")
		}
		b.WriteString(strings.Repeat("[", len(to)-n))
		cur = to
	}
	write := func(w spanWord) {
		for _, p := range w {
			move(p.path)
			b.WriteString(p.text)
		}
	}
	for i := 0; i < len(rs); {
		t := at(i)
		if t < 0 {
			b.WriteRune(rs[i])
			i++
			continue
		}
		write(h.words[t])
		i = skip(i)
		for i+1 < len(rs) && rs[i] == ' ' {
			u := at(i + 1)
			if u < 0 || common(h.words[u][0].path, h.words[t][0].path) == 0 {
				break
			}
			move(cur[:common(cur, h.words[u][0].path)])
			b.WriteByte(' ')
			write(h.words[u])
			i = skip(i + 1)
		}
		move(nil)
	}
	return b.String()
}

// badSpanColors reports each span, outside code, that tries a color no list
// holds: a color= that is not a hex, or a class in guessedColors.
func badSpanColors(text string) []finding {
	var found []finding
	var open []string
	for i, line := range strings.Split(text, "\n") {
		report := func(kind, attrs string) {
			if _, bad := spanColor(attrs); bad != "" {
				found = append(found, finding{"agent1-paint", "unknown-span-color", i + 1, fmt.Sprintf(
					"unknown %s color %s: use a class of %s, or fg=#rrggbb (color= also works), and bg=#rrggbb for a background", kind, bad, colorWords()),
					strings.TrimSpace(unseal(line))})
			}
		}
		code := codeOpen(open)
		open = stillOpen([]string{line}, open)
		if code || codeOpen(open) {
			continue
		}
		if divOpen.MatchString(line) {
			report("div", divAttrs(line))
		}
		for _, m := range allSpans(line) {
			report("span", line[m[4]:m[5]])
		}
	}
	return found
}

var quotedLabel = regexp.MustCompile(`'(\[[^']*\])'`)

// labelInSpan reports whether the bracketed label a panache message quotes
// lies inside the text of a span on line.
func labelInSpan(line, message string) bool {
	q := quotedLabel.FindStringSubmatch(message)
	if q == nil {
		return false
	}
	for _, m := range spansOutsideCode(line) {
		if strings.Contains(line[m[2]:m[3]], q[1]) {
			return true
		}
	}
	return false
}

// wideSigns are the signs among the narrow ones below the East Asian blocks
// that take two columns, such as ✅ and ⭐; ✓ and ⚠ take one.
var wideSigns = &unicode.RangeTable{R16: []unicode.Range16{
	{0x231A, 0x231B, 1}, {0x2329, 0x232A, 1}, {0x23E9, 0x23EC, 1}, {0x23F0, 0x23F0, 1}, {0x23F3, 0x23F3, 1},
	{0x25FD, 0x25FE, 1}, {0x2614, 0x2615, 1}, {0x2630, 0x2637, 1}, {0x2648, 0x2653, 1}, {0x267F, 0x267F, 1},
	{0x268A, 0x268F, 1}, {0x2693, 0x2693, 1}, {0x26A1, 0x26A1, 1}, {0x26AA, 0x26AB, 1}, {0x26BD, 0x26BE, 1},
	{0x26C4, 0x26C5, 1}, {0x26CE, 0x26CE, 1}, {0x26D4, 0x26D4, 1}, {0x26EA, 0x26EA, 1}, {0x26F2, 0x26F3, 1},
	{0x26F5, 0x26F5, 1}, {0x26FA, 0x26FA, 1}, {0x26FD, 0x26FD, 1}, {0x2705, 0x2705, 1}, {0x270A, 0x270B, 1},
	{0x2728, 0x2728, 1}, {0x274C, 0x274C, 1}, {0x274E, 0x274E, 1}, {0x2753, 0x2755, 1}, {0x2757, 0x2757, 1},
	{0x2795, 0x2797, 1}, {0x27B0, 0x27B0, 1}, {0x27BF, 0x27BF, 1}, {0x2B1B, 0x2B1C, 1}, {0x2B50, 0x2B50, 1},
	{0x2B55, 0x2B55, 1},
}}

// wide reports whether r takes two terminal columns: emoji, and East Asian Wide
// and Fullwidth runes by their main blocks.
func wide(r rune) bool {
	switch {
	case r >= 0x1100 && r <= 0x115F, r >= 0x2E80 && r <= 0x303E,
		r >= 0x3041 && r <= 0x33FF, r >= 0x3400 && r <= 0x4DBF,
		r >= 0x4E00 && r <= 0x9FFF, r >= 0xA000 && r <= 0xA4CF,
		r >= 0xA960 && r <= 0xA97F, r >= 0xAC00 && r <= 0xD7A3,
		r >= 0xF900 && r <= 0xFAFF, r >= 0xFE30 && r <= 0xFE4F,
		r >= 0xFF00 && r <= 0xFF60, r >= 0xFFE0 && r <= 0xFFE6,
		r >= 0x1F000 && r <= 0x3FFFD, unicode.Is(wideSigns, r):
		return true
	}
	return false
}

// unmarked is text with prose's marks taken out: what a heading shows.
func unmarked(text string) string {
	text = colorMark.ReplaceAllString(text, "")
	text = bgMark.ReplaceAllString(text, "")
	return strings.Map(func(r rune) rune {
		if r >= 0xE000 && r <= 0xE012 || r == 0xE01F || r == 0xE020 || r == 0xE021 {
			return -1
		}
		return r
	}, text)
}

// Color divs: ::: {.red} or ::: {color=#ff8800} colors all the text inside
// it, with no bar. The innermost color div wins.

// divAttrs is the attribute list of a div fence: {.red} or a bare class.
func divAttrs(fence string) string {
	a := strings.Trim(strings.TrimSpace(fence), ":")
	a = strings.TrimSpace(a)
	if strings.HasPrefix(a, "{") {
		return strings.Trim(a, "{}")
	}
	if f := strings.Fields(a); len(f) > 0 && !strings.ContainsAny(f[0], "=.#") {
		return "." + f[0] // ::: red is the class red
	}
	return ""
}

// divHex is the color of a div fence, "" when it gives none.
func divHex(fence string) string {
	if !divOpen.MatchString(fence) {
		return ""
	}
	h, _ := spanColor(divAttrs(fence))
	return h
}

// statusText is the text color of a status div, by its status.
var statusText = map[string]string{"warning": "ffd700", "error": "ff5f5f", "danger": "ff5f5f", "success": "5fd75f", "note": "5fafff"}

// textColor is the color the innermost color or status div gives its text,
// "" when none or when a code or math block is innermost. A status div's
// color is the theme's, put back after a span or other reset ends.
func textColor(open []string) string {
	for i := len(open) - 1; i >= 0; i-- {
		top := strings.TrimSpace(open[i])
		if !strings.HasPrefix(top, ":::") {
			return ""
		}
		if h := divHex(top); h != "" {
			return h
		}
		if h := statusText[statusOf(divAttrs(top))]; h != "" {
			return h
		}
	}
	return ""
}

var (
	leadIndent = regexp.MustCompile(`^\s*\x{E013}?(>\s*)*`) // a quote's > stays first, so it is still drawn as a quote
	ownDrawing = regexp.MustCompile(`^\s*(#{1,6}\s|\||[-+─]{3,}|=+\s*$)`) // headings and tables draw themselves
)

// divColorLine colors a prose line of a color div: from after its indent,
// and again after inline code, a closing emphasis and every reset mark, the
// same rule as a span. A span's own color comes after the div's, so it wins.
func divColorLine(line, hex string) string {
	if strings.TrimSpace(line) == "" || ownDrawing.MatchString(line) {
		return line
	}
	on := colorOn + hex + colorOn
	line = strings.NewReplacer(dimOff, dimOff+on, linkOff, linkOff+on).Replace(colorAgain(line, on))
	n := len(leadIndent.FindString(line))
	return line[:n] + on + line[n:]
}

// paraEnd is a line that ends a paragraph, or starts a new block, so a span
// never joins across it: a blank line, a heading, a table row, a list marker,
// a fence or a div fence.
var paraEnd = regexp.MustCompile("^\\s*($|#{1,6}\\s|\\||[-*+]\\s|\\d+[.)]\\s|[A-Z]\\.\\s|```|~~~|:::|\\$\\$)")

// codeOpen is whether the open blocks stillOpen keeps hold a code fence or math.
func codeOpen(open []string) bool {
	for _, o := range open {
		if t := strings.TrimSpace(o); isFence(t) || t == "$$" {
			return true
		}
	}
	return false
}

// mayWrap is whether a span or link that starts on line may end on a later one:
// a bracket, or what follows one, is still open at its end. Code or a title that
// may be open there hides brackets, so then it may too.
func mayWrap(line string) bool {
	if !strings.Contains(line, "[") {
		return false
	}
	if strings.Count(line, "`")%2 == 1 || strings.Count(line, `"`)%2 == 1 {
		return true
	}
	for _, text := range []string{line, inlineCode.ReplaceAllString(line, "")} {
		depth := 0
		for _, r := range text {
			if r == '[' {
				depth++
			} else if r == ']' {
				depth = max(depth-1, 0)
			}
		}
		if depth > 0 {
			return true
		}
	}
	url, attrs := line[strings.LastIndex(line, "](")+1:], line[strings.LastIndex(line, "]{")+1:]
	return strings.Count(url, "(") > strings.Count(url, ")") || strings.Count(attrs, "{") > strings.Count(attrs, "}")
}

// joinSpanLines joins the lines of a paragraph that a span or link crosses into one
// line, a line break becoming a space as Pandoc reads a soft break, so the
// per-line span code sees the whole span. A [ that never closes into a span
// joins nothing.
func joinSpanLines(text string) string {
	lines := strings.Split(text, "\n")
	var out []string
	var open []string
	for i := 0; i < len(lines); i++ {
		line := lines[i]
		after := stillOpen([]string{line}, open)
		if codeOpen(open) || codeOpen(after) || !mayWrap(line) {
			out, open = append(out, line), after
			continue
		}
		// the paragraph's last line
		p := i
		for p+1 < len(lines) && !paraEnd.MatchString(lines[p+1]) {
			p++
		}
		if p == i {
			out, open = append(out, line), after
			continue
		}
		// joined text and where each line ends in it
		joined, ends := line, []int{len(line)}
		for _, l := range lines[i+1 : p+1] {
			joined += " " + strings.TrimSpace(l)
			ends = append(ends, len(joined))
		}
		lineOf := func(pos int) int {
			for k, e := range ends {
				if pos < e {
					return k
				}
			}
			return len(ends) - 1
		}
		spans := append(allSpans(joined), linksOutsideCode(joined)...)
		j := 0
		for grew := true; grew; {
			grew = false
			for _, m := range spans {
				if lineOf(m[0]) <= j && lineOf(m[1]-1) > j {
					j, grew = lineOf(m[1]-1), true
				}
			}
		}
		if j == 0 {
			out, open = append(out, line), after
			continue
		}
		out = append(out, joined[:ends[j]])
		open = stillOpen(lines[i:i+j+1], open)
		i += j
	}
	return strings.Join(out, "\n")
}

// outsideFences runs change on each line outside code fences and math, div
// content included, unlike outsideCode.
func outsideFences(text string, change func(string) string) string {
	lines := strings.Split(text, "\n")
	var open []string
	for i, line := range lines {
		after := stillOpen([]string{line}, open)
		if !codeOpen(open) && !codeOpen(after) {
			lines[i] = change(line)
		}
		open = after
	}
	return strings.Join(lines, "\n")
}
