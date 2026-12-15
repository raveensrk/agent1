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
			return line // a table row never wraps here, and pandoc wraps its cells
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

// emphases pairs the marker runs of a paragraph by CommonMark's flanking
// rules; a run with no partner is text. Outer ones come first.
func emphases(lines []string) []emphasis {
	var open, done []emphasis
	order := 0
	for n, line := range lines {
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
			prevMark, nextMark := unicode.IsPunct(prev) || unicode.IsSymbol(prev), unicode.IsPunct(next) || unicode.IsSymbol(next)
			opens := !nextGap && (!nextMark || prevGap || prevMark)
			closes := !prevGap && (!prevMark || nextGap || nextMark)
			if run[0] == '_' { // an underscore inside a word is text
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
	lines := strings.Split(text, "\n")
	var open []string
	start := 0
	flush := func(end int) {
		if end-start > 1 {
			closeParagraph(lines[start:end])
		}
		start = end
	}
	for i, line := range lines {
		after := stillOpen([]string{line}, open)
		rest := line[len(lead.FindString(line)):]
		switch {
		case codeOpen(open) || codeOpen(after) || paraEnd.MatchString(rest) || ownDrawing.MatchString(line):
			flush(i)
			if !item.MatchString(rest) || codeOpen(open) {
				start = i + 1 // not prose: no paragraph starts here
			}
		case item.MatchString(rest) || defLine.MatchString(rest):
			flush(i)
		}
		open = after
	}
	flush(len(lines))
	return strings.Join(lines, "\n")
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

// segmentEdge is what stays outside a run's markers at each end: spaces.
var segmentEdge = regexp.MustCompile(`^(\s*)(.*?)(\s*)$`)

// flatEmphasis rewrites bold and italic that nest as runs side by side, since
// bat reads no emphasis inside emphasis: **a *b* c** becomes
// **a** ***b*** **c**. A line with no nesting stays as it is.
func flatEmphasis(line string) string {
	var pairs []emphasis
	for _, e := range emphases([]string{line}) {
		if e.mark[0] == '*' || e.mark[0] == '_' {
			pairs = append(pairs, e)
		}
	}
	nested := false
	for i := 1; i < len(pairs); i++ { // sorted by start: a nested one follows one still open
		for _, outer := range pairs[:i] {
			nested = nested || pairs[i].fromCol < outer.toCol
		}
	}
	if !nested {
		return line
	}
	// the style of each byte: 1 italic, 2 bold, 3 both; 0 none, as a span's own
	// brackets have; -1 is a marker
	style := make([]int, len(line))
	for _, e := range pairs {
		for i := e.fromCol; i < e.toCol; i++ {
			style[i] |= len(e.mark)
		}
	}
	for _, m := range allSpans(line) {
		style[m[0]] = 0
		for i := m[3]; i < m[1]; i++ {
			style[i] = 0
		}
	}
	for _, e := range pairs {
		for i := range e.mark {
			style[e.fromCol+i], style[e.toCol+i] = -1, -1
		}
	}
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
