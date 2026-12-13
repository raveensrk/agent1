package main

// Color spans: [text]{.red} by name, [text]{color=#ff8800} by hex. prose
// turns one into a colorOn mark, styled turns the mark into true color, and
// format wraps spans by their visible width.

import (
	"fmt"
	"regexp"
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

// anySpan is a bracketed span with an attribute list. Its text may be empty
// and may hold one level of brackets: [a [b] c]{.red}.
var anySpan = regexp.MustCompile(`\[((?:[^\[\]\n]|\[[^\[\]\n]*\])*)\]\{([^}\n]*)\}`)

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
		case strings.HasPrefix(strings.ToLower(a), "color="):
			m := hexColor.FindStringSubmatch(strings.Trim(a[len("color="):], `"'`))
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

// spansOutsideCode returns the anySpan submatch indexes of line whose span
// does not start inside inline code: "`[x]{.red}`" is code, not a span.
func spansOutsideCode(line string) [][]int {
	codes := inlineCode.FindAllStringIndex(line, -1)
	var keep [][]int
next:
	for _, m := range anySpan.FindAllStringSubmatchIndex(line, -1) {
		for _, c := range codes {
			if m[0] > c[0] && m[0] < c[1] {
				continue next
			}
		}
		keep = append(keep, m)
	}
	return keep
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

// colorSpans turns each color span of line that is not in inline code into
// marks. The color is set again after inline code and after a closing
// emphasis run, since bat resets the color there. An empty span draws nothing.
func colorSpans(line string) string {
	var b strings.Builder
	last := 0
	for _, m := range spansOutsideCode(line) {
		hex, _ := spanColor(line[m[4]:m[5]])
		if hex == "" {
			continue
		}
		b.WriteString(line[last:m[0]])
		last = m[1]
		body := line[m[2]:m[3]]
		if body == "" {
			continue
		}
		on := colorOn + hex + colorOn // the closing mark keeps the hex from touching a * after it
		body = outside(inlineCode, body, func(t string) string { return afterClosingRuns(t, on) })
		body = inlineCode.ReplaceAllStringFunc(body, func(c string) string { return c + on })
		b.WriteString(on + body + dimOff)
	}
	return b.String() + line[last:]
}

// Placeholders for format: each word of a span becomes a token of the same
// width, a start rune that numbers it, then filler runes. panache then wraps
// by what shows, never splits a word, and never sees the span's code (it
// drops the space after inline code inside a span).
const (
	tokenBase   = 0xF0000
	tokenFiller = '\U00100000'
)

type spanWord struct {
	word  string
	span  int // which span it came from
	attrs string
}

// spanWords splits a span's text at spaces; inline code stays one word.
func spanWords(body string) []string {
	var words []string
	cur := ""
	for i := 0; i < len(body); {
		if body[i] == '`' {
			if m := inlineCode.FindStringIndex(body[i:]); m != nil && m[0] == 0 {
				cur += body[i : i+m[1]]
				i += m[1]
				continue
			}
		}
		if body[i] == ' ' {
			if cur != "" {
				words = append(words, cur)
			}
			cur = ""
		} else {
			cur += body[i : i+1]
		}
		i++
	}
	if cur != "" {
		words = append(words, cur)
	}
	return words
}

// holdSpans replaces each span's words with tokens, outside code.
func holdSpans(text string) (string, []spanWord) {
	var held []spanWord
	n := 0
	text = outsideCode(text, func(line string) string {
		var b strings.Builder
		last := 0
		for _, m := range spansOutsideCode(line) {
			words := spanWords(line[m[2]:m[3]])
			if len(words) == 0 {
				continue
			}
			b.WriteString(line[last:m[0]])
			last = m[1]
			for k, w := range words {
				if k > 0 {
					b.WriteByte(' ')
				}
				b.WriteRune(rune(tokenBase + len(held)))
				b.WriteString(strings.Repeat(string(tokenFiller), max(cols(w)-1, 0)))
				held = append(held, spanWord{w, n, line[m[4]:m[5]]})
			}
			n++
		}
		return b.String() + line[last:]
	})
	return text, held
}

// restoreSpans puts the words back. The words of one span on one line become
// one span again, so a span that wrapped keeps its attributes on each line.
func restoreSpans(text string, held []spanWord) string {
	if len(held) == 0 {
		return text
	}
	rs := []rune(text)
	at := func(i int) int { // the token number at rune i, or -1
		if i < len(rs) && rs[i] >= tokenBase && int(rs[i]-tokenBase) < len(held) {
			return int(rs[i] - tokenBase)
		}
		return -1
	}
	skip := func(i int) int { // past a token's fillers
		for i++; i < len(rs) && rs[i] == tokenFiller; i++ {
		}
		return i
	}
	var b strings.Builder
	for i := 0; i < len(rs); {
		t := at(i)
		if t < 0 {
			b.WriteRune(rs[i])
			i++
			continue
		}
		words := []string{held[t].word}
		i = skip(i)
		for i+1 < len(rs) && rs[i] == ' ' {
			u := at(i + 1)
			if u < 0 || held[u].span != held[t].span {
				break
			}
			words = append(words, held[u].word)
			i = skip(i + 1)
		}
		fmt.Fprintf(&b, "[%s]{%s}", strings.Join(words, " "), held[t].attrs)
	}
	return b.String()
}

// badSpanColors reports each span, outside code, that tries a color no list
// holds: a color= that is not a hex, or a class in guessedColors.
func badSpanColors(text string, add func(tool, rule string, line int, message string)) {
	var open []string
	for i, line := range strings.Split(text, "\n") {
		after := stillOpen([]string{line}, open)
		if !inCode(open) && divOpen.MatchString(line) {
			if _, bad := spanColor(divAttrs(line)); bad != "" {
				add("agent1-paint", "unknown-span-color", i+1, fmt.Sprintf(
					"unknown div color %s: use a class of %s, or color=#rrggbb or color=#rgb", bad, colorWords()))
			}
		}
		if len(open) == 0 && len(after) == 0 {
			for _, m := range spansOutsideCode(line) {
				if _, bad := spanColor(line[m[4]:m[5]]); bad != "" {
					add("agent1-paint", "unknown-span-color", i+1, fmt.Sprintf(
						"unknown span color %s: use a class of %s, or color=#rrggbb or color=#rgb", bad, colorWords()))
				}
			}
		}
		open = after
	}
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

// wide reports whether r takes two terminal columns: East Asian Wide and
// Fullwidth runes, by their main blocks.
func wide(r rune) bool {
	switch {
	case r >= 0x1100 && r <= 0x115F, r >= 0x2E80 && r <= 0x303E,
		r >= 0x3041 && r <= 0x33FF, r >= 0x3400 && r <= 0x4DBF,
		r >= 0x4E00 && r <= 0x9FFF, r >= 0xA000 && r <= 0xA4CF,
		r >= 0xA960 && r <= 0xA97F, r >= 0xAC00 && r <= 0xD7A3,
		r >= 0xF900 && r <= 0xFAFF, r >= 0xFE30 && r <= 0xFE4F,
		r >= 0xFF00 && r <= 0xFF60, r >= 0xFFE0 && r <= 0xFFE6,
		r >= 0x20000 && r <= 0x3FFFD:
		return true
	}
	return false
}

// unmarked is text with prose's marks taken out: what a heading shows.
func unmarked(text string) string {
	text = colorMark.ReplaceAllString(text, "")
	return strings.Map(func(r rune) rune {
		if r >= 0xE000 && r <= 0xE00C {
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

// statusText is the text color of a status div fence, "" for any other.
func statusText(fence string) string {
	switch class := strings.ToLower(divAttrs(fence)); {
	case strings.Contains(class, "warning"):
		return "ffd700"
	case strings.Contains(class, "error"), strings.Contains(class, "danger"):
		return "ff5f5f"
	case strings.Contains(class, "success"):
		return "5fd75f"
	case strings.Contains(class, "note"):
		return "5fafff"
	}
	return ""
}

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
		if h := statusText(top); h != "" {
			return h
		}
	}
	return ""
}

// barDiv is the innermost open div that draws a bar: color divs draw none
// and are passed over. "" when none, or a code or math block is innermost.
func barDiv(open []string) string {
	for i := len(open) - 1; i >= 0; i-- {
		top := strings.TrimSpace(open[i])
		if !strings.HasPrefix(top, ":::") {
			return ""
		}
		if divHex(top) == "" {
			return top
		}
	}
	return ""
}

var (
	leadIndent = regexp.MustCompile(`^\s*(>\s*)*`) // a quote's > stays first, so it is still drawn as a quote
	ownDrawing = regexp.MustCompile(`^\s*(#{1,6}\s|\||[-+]{3,}|=+\s*$)`) // headings and tables draw themselves
)

// divColorLine colors a prose line of a color div: from after its indent,
// and again after inline code, a closing emphasis and every reset mark, the
// same rule as a span. A span's own color comes after the div's, so it wins.
func divColorLine(line, hex string) string {
	if strings.TrimSpace(line) == "" || ownDrawing.MatchString(line) {
		return line
	}
	on := colorOn + hex + colorOn
	line = outside(inlineCode, line, func(t string) string { return afterClosingRuns(t, on) })
	line = inlineCode.ReplaceAllStringFunc(line, func(c string) string { return c + on })
	line = strings.NewReplacer(dimOff, dimOff+on, linkOff, linkOff+on).Replace(line)
	n := len(leadIndent.FindString(line))
	return line[:n] + on + line[n:]
}
