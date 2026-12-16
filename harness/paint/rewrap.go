package main

// Markup that wraps. The painter and bat read a reply line by line, so markup
// that opens on one line and closes on the next would show its raw markers.
// holdLinks keeps a link on one line while the reply is wrapped; closeWraps
// then ends each emphasis at the end of its line and opens it on the next.

import (
	"regexp"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

// linkSpace stands for a space inside a link, so no formatter breaks there.
const linkSpace = ""

// wholeLink is an inline link or image, a reference link, or an inline note.
var wholeLink = regexp.MustCompile(`\^\[[^\[\]]+\]|\[[^\[\]]+\](?:\((?:[^()\s]|\([^()\s]*\))+(?:\s+"[^"]*")?\)|\[[^\[\]]*\])`)

// linksOutsideCode is where the links of line are, as start and end; one that
// starts inside inline code is text.
func linksOutsideCode(line string) [][]int {
	codes := inlineCode.FindAllStringIndex(line, -1)
	var links [][]int
next:
	for _, m := range wholeLink.FindAllStringIndex(line, -1) {
		for _, c := range codes {
			if c[0] < m[0] && m[0] < c[1] {
				continue next
			}
		}
		links = append(links, m)
	}
	return links
}

func holdLinks(text string) string {
	return outsideFences(text, func(line string) string {
		if strings.HasPrefix(strings.TrimSpace(line), "|") {
			return line // a table row never wraps here: fit.go wraps its cells
		}
		var b strings.Builder
		last := 0
		for _, m := range linksOutsideCode(line) {
			b.WriteString(line[last:m[0]] + strings.ReplaceAll(line[m[0]:m[1]], " ", linkSpace))
			last = m[1]
		}
		return b.String() + line[last:]
	})
}

func restoreLinks(text string) string { return strings.ReplaceAll(text, linkSpace, " ") }

var (
	// a run of emphasis, strikeout or highlight markers, or text that holds none
	markRun = regexp.MustCompile("`[^`]*`|\\\\.|\\$[^\\s$][^$]*\\$|\\]\\([^)]*\\)|\\{[^}]*\\}|<?https?://[^\\s>]+>?|\\*{1,3}|_{1,3}|~~|==")
	// the attributes that end a span, at the end of a line
	spanTail = regexp.MustCompile(`\]\{[^}]*\}$`)
)

// emphasis is one run of markers, and the lines it opens and closes on. depth
// is how many spans it opened inside.
type emphasis struct {
	mark      string
	from, to  int
	at, depth int
	fromCol   int // where its markers start, each on its own line
	toCol     int
}

// isMark reports whether r is punctuation to the flanking rules; prose's own
// marks count as it too.
func isMark(r rune) bool {
	r = unsealed(r)
	return unicode.IsPunct(r) || unicode.IsSymbol(r) || r >= 0xE000 && r <= 0xE0FF
}

// emphases pairs the marker runs of a paragraph by CommonMark's flanking
// rules; a run with no partner is text. Outer ones come first.
func emphases(lines []string) []emphasis {
	var open, done []emphasis
	order := 0
	for n, line := range lines {
		if !strings.ContainsAny(line, "*_~=") {
			continue
		}
		body := len(lead.FindString(line))
		spans := allSpans(line)
		for _, m := range markRun.FindAllStringIndex(line[body:], -1) {
			start, end := body+m[0], body+m[1]
			run := line[start:end]
			if strings.Trim(run, run[:1]) != "" || !strings.Contains("*_~=", run[:1]) {
				continue
			}
			prev, _ := utf8.DecodeLastRuneInString(line[body:start])
			next, _ := utf8.DecodeRuneInString(line[end:])
			prevGap, nextGap := start == body || unicode.IsSpace(prev), end == len(line) || unicode.IsSpace(next)
			prevMark, nextMark := isMark(prev), isMark(next)
			opens := !nextGap && (!nextMark || prevGap || prevMark)
			closes := !prevGap && (!prevMark || nextGap || nextMark)
			if run[0] == '_' || run == "*" { // inside a word it is text, as bat draws it: 2*3
				opens, closes = opens && (!closes || prevMark), closes && (!opens || nextMark)
			}
			for closes && run != "" {
				k := len(open) - 1
				for k >= 0 && open[k].mark[0] != run[0] {
					k--
				}
				if k < 0 {
					break
				}
				e := open[k]
				size := min(len(e.mark), len(run))
				rest := e.mark[size:]
				e.mark, e.to, e.toCol = run[:size], n, end-len(run)
				e.fromCol += len(rest)
				e.at += len(rest) // the inner markers of a longer run close first
				done = append(done, e)
				run = run[size:]
				open = open[:k+1]
				if open[k].mark = rest; rest == "" {
					open = open[:k]
				}
			}
			if opens && run != "" {
				depth := 0
				for _, s := range spans {
					if s[2] <= start && end <= s[3] {
						depth++
					}
				}
				order += 4 // room for the parts of one run
				open = append(open, emphasis{mark: run, from: n, at: order, depth: depth, fromCol: end - len(run)})
			}
		}
	}
	sort.Slice(done, func(a, b int) bool { return done[a].at < done[b].at })
	return done
}

// closeWraps closes each emphasis that wraps at the end of its line, and
// opens it again on the next, so every line stands alone.
func closeWraps(text string) string {
	if asWritten() {
		return text
	}
	return eachParagraph(text, func(lines, _ []string) []string {
		closeParagraph(lines)
		return lines
	})
}

// eachParagraph applies change to the lines of each paragraph or list item of
// text. change is also given the blocks open around them.
func eachParagraph(text string, change func(lines, open []string) []string) string {
	var out, open, paragraph []string
	flush := func() {
		if len(paragraph) > 0 {
			out = append(out, change(paragraph, open)...)
		}
		paragraph = nil
	}
	for _, line := range strings.Split(text, "\n") {
		after := stillOpen([]string{line}, open)
		rest := line[len(lead.FindString(line)):]
		starts := item.MatchString(rest)
		switch {
		case codeOpen(open) || codeOpen(after) || ownDrawing.MatchString(line) || refDef.MatchString(line) || paraEnd.MatchString(rest) && !starts:
			flush()
			out = append(out, line) // not prose
		case starts:
			flush()
			fallthrough
		default:
			paragraph = append(paragraph, line)
		}
		open = after
	}
	flush()
	return strings.Join(out, "\n")
}

func closeParagraph(lines []string) {
	found := emphases(lines)
	for n := 0; n+1 < len(lines); n++ {
		for k := len(found) - 1; k >= 0; k-- { // inner ones close first
			if e := found[k]; e.from <= n && n < e.to {
				body, tail := lines[n], ""
				for d := 0; d < e.depth; d++ { // opened inside a span: close inside it
					at := spanTail.FindStringIndex(body)
					if at == nil {
						break
					}
					body, tail = body[:at[0]], body[at[0]:]+tail
				}
				lines[n] = body + e.mark + tail
			}
		}
		next := lines[n+1]
		at := len(lead.FindString(next))
		marks := ""
		depth := 0
		for _, e := range found {
			if e.from <= n && n < e.to {
				for ; depth < e.depth && at < len(next) && next[at] == '['; depth++ {
					marks += "["
					at++
				}
				marks += e.mark
			}
		}
		if marks != "" {
			lines[n+1] = lead.FindString(next) + marks + next[at:]
		}
	}
}

// joint sits between two emphasis runs that touch, so their markers are not
// read as one run; styled takes it out.
const joint = "\ue00e"

// scripts is a note's number, math, a superscript or a subscript.
var scripts = regexp.MustCompile(footRef.String() + `|` + inlineMath.String() + `|\^[^\s^\[]+\^|~[^\s~]+~`)

// segmentEdge is what stays outside a run's markers at each end: spaces.
var segmentEdge = regexp.MustCompile(`^(\s*)(.*?)(\s*)$`)

// flatEmphasis rewrites bold and italic that nest as runs side by side, since
// bat reads no markup inside emphasis: **a *b* c** becomes
// **a** ***b*** **c**. Inline code, links, math, scripts, strikeout and
// highlights are left out of the runs too, as each has its own look. A line with none of these stays as it is.
func flatEmphasis(line string) string {
	line = plainLinkText(line)
	pairs, holes := emphasisParts(line)
	if !nests(pairs, holes) {
		return line
	}
	return writeRuns(line, byteStyles(line, pairs, holes))
}

// emphasisParts is the bold and italic of line, and where what has a look of its
// own stands in it, as start and end.
func emphasisParts(line string) (pairs []emphasis, holes [][]int) {
	holes = append(inlineCode.FindAllStringIndex(line, -1), linksOutsideCode(line)...)
	holes = append(holes, scripts.FindAllStringIndex(line, -1)...)
	for _, e := range emphases([]string{line}) {
		if e.mark[0] == '*' || e.mark[0] == '_' {
			pairs = append(pairs, e)
		} else {
			holes = append(holes, []int{e.fromCol, e.toCol + len(e.mark)})
		}
	}
	return pairs, holes
}

// nests is whether one of pairs holds a hole or another of them.
func nests(pairs []emphasis, holes [][]int) bool {
	for i, e := range pairs {
		for _, h := range holes {
			if e.fromCol < h[0] && h[0] < e.toCol {
				return true
			}
		}
		for _, outer := range pairs[:i] { // sorted by start: a nested one follows one still open
			if e.fromCol < outer.toCol {
				return true
			}
		}
	}
	return false
}

// byteStyles is the style of each byte of line: 1 italic, 2 bold, 3 both; 0
// none, as a span's own brackets have; -1 is a marker.
func byteStyles(line string, pairs []emphasis, holes [][]int) []int {
	style := make([]int, len(line))
	for _, e := range pairs {
		for i := e.fromCol; i < e.toCol; i++ {
			style[i] |= len(e.mark)
		}
	}
	for _, h := range holes {
		from := h[0]
		if from > 0 && line[from] == '[' && line[from-1] == '!' && style[from-1] >= 0 {
			from-- // an image's !
		}
		clear(style[from:h[1]])
	}
	for _, m := range allSpans(line) {
		style[m[0]] = 0
		clear(style[m[3]:m[1]])
	}
	for _, e := range pairs {
		for i := range e.mark {
			style[e.fromCol+i], style[e.toCol+i] = -1, -1
		}
	}
	return style
}

// writeRuns writes line with each stretch of one style as a run of its own.
func writeRuns(line string, style []int) string {
	var b strings.Builder
	touching := false // the text so far ends with a run's closing markers
	for i := 0; i < len(line); {
		if style[i] < 0 {
			i++
			continue
		}
		on, text := style[i], ""
		for ; i < len(line) && (style[i] == on || style[i] < 0); i++ {
			if style[i] == on {
				text += line[i : i+1]
			}
		}
		if on == 0 {
			b.WriteString(text)
			touching = touching && strings.HasPrefix(text, "]{") && strings.HasSuffix(text, "}") || touching && text == "["
			continue
		}
		m := segmentEdge.FindStringSubmatch(text)
		if m[2] == "" {
			b.WriteString(text)
			touching = false
			continue
		}
		if touching && m[1] == "" {
			b.WriteString(joint)
		}
		mark := strings.Repeat("*", on)
		b.WriteString(m[1] + mark + m[2] + mark + m[3])
		touching = m[3] == ""
	}
	return b.String()
}

// plainText is text with its emphasis and inline code markers taken out.
func plainText(text string) string {
	drop := map[int]bool{}
	for _, e := range emphases([]string{text}) {
		for i := range e.mark {
			drop[e.fromCol+i], drop[e.toCol+i] = true, true
		}
	}
	for _, c := range inlineCode.FindAllStringIndex(text, -1) {
		drop[c[0]], drop[c[1]-1] = true, true
	}
	var b strings.Builder
	for i := range len(text) {
		if !drop[i] {
			b.WriteByte(text[i])
		}
	}
	return b.String()
}

// plainLinkText takes the markers out of each link's text: bat draws the
// whole text as a link and reads nothing inside it.
func plainLinkText(line string) string {
	var b strings.Builder
	last := 0
	for _, m := range linksOutsideCode(line) {
		end := m[0] + strings.Index(line[m[0]:m[1]], "]")
		if line[m[0]] != '[' || line[end+1] != '(' { // an inline note or a reference link
			continue
		}
		b.WriteString(line[last:m[0]+1] + plainText(line[m[0]+1:end]))
		last = end
	}
	return b.String() + line[last:]
}

// boldLabel is a status label that opens a bold run going on after it. bat
// paints the label alone, so the run is closed after it and opened again.
var boldLabel = regexp.MustCompile(`^(\s*\*\*(?i:error|danger|bad|warning|caution|success|good|note|info|tip):)(\s+)([^\s*])`)

func splitLabel(line string) string { return boldLabel.ReplaceAllString(line, "$1**$2**$3") }

// headingLink is a link or image, as a heading draws it.
var headingLink = regexp.MustCompile(`!?\[([^\]]*)\]\(([^)\s]+)[^)]*\)`)

// headingMarks turns the inline markup of a heading, drawn by this program
// and not by bat, into prose's marks.
func headingMarks(text string) string {
	// emphasis first: flatEmphasis left it outside code and links
	var b strings.Builder
	last := 0
	for _, e := range emphases([]string{text}) {
		if e.fromCol < last {
			continue
		}
		on := []string{italicOn, boldOn, bothOn}[len(e.mark)-1]
		switch e.mark {
		case "~~":
			on = strikeOn
		case "==":
			on = highOn
		}
		b.WriteString(text[last:e.fromCol] + on + text[e.fromCol+len(e.mark):e.toCol] + dimOff)
		last = e.toCol + len(e.mark)
	}
	text = b.String() + text[last:]
	text = outside(inlineCode, text, func(t string) string {
		t = headingLink.ReplaceAllString(t, linkOn+"$1"+linkOff+dimOn+" ($2)"+dimOff)
		return escaped.ReplaceAllString(t, "$1")
	})
	return inlineCode.ReplaceAllStringFunc(text, func(c string) string {
		return codeOn + strings.Trim(c, "`") + dimOff
	})
}

// headingStyle gives each emphasis mark of a heading its style, in the color
// around it: a span's, or the heading's own.
func headingStyle(text, color string, bold bool) string {
	var b strings.Builder
	now := color
	for i := 0; i < len(text); {
		rest := text[i:]
		if m := colorMark.FindStringSubmatch(rest); m != nil && strings.HasPrefix(rest, m[0]) {
			now = rgb(m[1])
			b.WriteString(m[0])
			i += len(m[0])
			continue
		}
		_, size := utf8.DecodeRuneInString(rest)
		switch c := rest[:size]; c {
		case italicOn, boldOn, bothOn:
			style := ""
			if bold || c != italicOn {
				style = "1;"
			}
			if c != boldOn {
				style += "3;"
			}
			b.WriteString("\x1b[" + style + "38;2;" + now + "m")
		case dimOff:
			now = color
			b.WriteString(c)
		default:
			b.WriteString(c)
		}
		i += size
	}
	return b.String()
}
