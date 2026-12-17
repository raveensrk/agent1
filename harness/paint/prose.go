package main

import (
	"fmt"
	"regexp"
	"sort"
	"strings"
)

// prose renders the Pandoc Markdown that has no marker colors of its own,
// before bat paints the text: super and subscripts, math, footnotes, spans,
// citations, bare links, task, auto-numbered, example and definition lists,
// and horizontal rules. Code blocks and inline code are left as written. The
// footnotes go at the end, as pandoc puts them.
func prose(text string) string {
	lines := strings.Split(text, "\n")
	p := proser{refs: map[string]int{}, urls: refURLs(lines)}
	return strings.Join(p.drawNotes(p.draw(lines)), "\n")
}

// proser is what the lines of a reply and of its footnotes share.
type proser struct {
	refs    map[string]int    // the number of each note, by its label
	urls    map[string]string // of each link definition
	notes   []footnote
	example int
}

// footnote is the lines of a note as written, at the margin, or done: drawn.
type footnote struct {
	number int
	lines  []string
	done   bool
}

func (p *proser) note(id string) int {
	if _, ok := p.refs[id]; !ok {
		p.refs[id] = len(p.refs) + 1
	}
	return p.refs[id]
}

// drawNotes adds the notes to out, each one's text and blocks indented under
// its number.
func (p *proser) drawNotes(out []string) []string {
	if len(p.notes) == 0 {
		return out
	}
	for k := 0; k < len(p.notes); k++ { // drawing one may add another
		if n := p.notes[k]; !n.done {
			p.notes[k].lines = p.draw(n.lines)
		}
	}
	for len(out) > 0 && strings.TrimSpace(out[len(out)-1]) == "" {
		out = out[:len(out)-1]
	}
	out = append(out, "", "\x1b[38;2;88;88;88m"+strings.Repeat("─", 20)+"\x1b[0m")
	sort.SliceStable(p.notes, func(a, b int) bool { return p.notes[a].number < p.notes[b].number })
	for _, n := range p.notes {
		var open []string
		for k, line := range n.lines {
			switch {
			case k == 0:
				line = sup(fmt.Sprint(n.number)) + " " + line
			case len(open) == 0 && strings.TrimSpace(line) != "" && !strings.HasPrefix(line, cellBar): // what is in a block moves with its fence
				line = "  " + line
			}
			out = append(out, line)
			open = stillOpen([]string{n.lines[k]}, open)
		}
	}
	return out
}

// noteLines is the lines of the note that starts at lines[0] with text, without
// their indent, and how many lines it takes. Text at the margin right after a
// line of it is its own too; what is in a block has no indent by now.
func noteLines(text string, lines []string) (note []string, size int) {
	note, size = []string{text}, 1
	open := stillOpen(note, nil)
	for i := 1; i < len(lines); i++ {
		line, inside := strings.CutPrefix(lines[i], "    ")
		blank := strings.TrimSpace(line) == ""
		switch {
		case len(open) > 0:
			line = lines[i]
			if len(stillOpen([]string{line}, open)) == 0 {
				line = strings.TrimSpace(line)
			}
		case !inside && !blank && !inTable(line) && (paraEnd.MatchString(line) || strings.TrimSpace(lines[i-1]) == ""):
			return note, size
		}
		open = stillOpen([]string{line}, open)
		if note = append(note, line); !blank {
			size = i + 1
		}
	}
	return note, size
}

// inTable is whether line is a part of a table that markTables marked.
func inTable(line string) bool {
	return strings.HasPrefix(line, cellBar) || strings.HasPrefix(line, edgeHead) || strings.HasPrefix(line, edgeRow) || strings.HasPrefix(line, edgeEnd)
}

// inline styles the text of a line: the body's and a footnote's alike.
func (p *proser) inline(line string) string {
	if !strings.ContainsAny(line, "*_~=[^$<") {
		return line
	}
	line = splitLabel(flatEmphasis(inlineRefs(line, p.urls)))
	line = colorSpans(line) // before inline code is cut out: a span may hold code
	return outside(inlineCode, line, func(t string) string {
		t = footRef.ReplaceAllStringFunc(t, func(s string) string {
			return sup(fmt.Sprint(p.note(footRef.FindStringSubmatch(s)[1])))
		})
		t = inlineNote.ReplaceAllStringFunc(t, func(s string) string {
			n := p.note(fmt.Sprintf("inline-%d", len(p.refs)))
			p.notes = append(p.notes, footnote{n, wrapCell(inlineNote.FindStringSubmatch(s)[1], limit-4, false), true})
			return sup(fmt.Sprint(n))
		})
		t = inlineMath.ReplaceAllStringFunc(t, func(s string) string { return mathOn + math(texSpaces(s[1:len(s)-1])) + dimOff })
		t = supRun.ReplaceAllStringFunc(t, func(s string) string { return sup(s[1 : len(s)-1]) })
		t = subRun.ReplaceAllStringFunc(t, func(s string) string {
			m := subRun.FindStringSubmatch(s)
			return m[1] + sub(m[2])
		})
		t = smallCaps.ReplaceAllStringFunc(t, func(s string) string { return capsMap.Replace(smallCaps.FindStringSubmatch(s)[1]) })
		t = citation.ReplaceAllStringFunc(t, func(s string) string {
			return dimOn + "(" + strings.ReplaceAll(s[1:len(s)-1], "@", "") + ")" + dimOff
		})
		return bareLink.ReplaceAllString(t, linkOn+"$1"+linkOff)
	})
}

// draw renders lines, and keeps the footnotes among them for drawNotes.
func (p *proser) draw(lines []string) []string {
	var out, open []string
	var list listState
	dropBlank := false
	for i := 0; i < len(lines); i++ {
		line, top := lines[i], innermost(open)
		code := inCode(open)
		next := stillOpen([]string{line}, open)
		if list.lettered && !code && len(open) == list.around && strings.HasPrefix(line, "    ") {
			line = line[1:] // its nested lines move in by the column the marker lost
		}
		switch {
		case code:
		case top == "$$":
			if strings.TrimSpace(line) != "$$" {
				line = math(strings.TrimSpace(line)) // at the block margin: the bar marks it, as code's does
			}
		case len(next) > len(open) && !divOpen.MatchString(line):
			// a code fence or $$ opens: keep the line
		case strings.HasPrefix(line, cellBar): // a table's cell starts no list, term or rule
			line = p.inline(line)
			if hex := textColor(open); hex != "" {
				line = divColorLine(line, hex)
			}
		case linkDef.MatchString(line): // it stays under its table
			m := linkDef.FindStringSubmatch(line)
			line = m[1] + sup(fmt.Sprint(p.note(m[2]))) + " " + linkOn + m[3] + linkOff
		default:
			if size := p.definition(line, lines[i:]); size > 0 {
				i += size - 1
				dropBlank = true // it moves to the end, or goes: so does its blank line
				continue
			}
			line = p.text(line, lines, i, open, &list)
		}
		open = next
		if !dropBlank || strings.TrimSpace(line) != "" || len(out) == 0 || strings.TrimSpace(out[len(out)-1]) != "" {
			out = append(out, line)
		}
		dropBlank = false
	}
	return out
}

// definition is how many lines the footnote or the link definition takes that
// starts with line, at lines[0], 0 for none. It keeps a note for drawNotes;
// pandoc draws no link definition.
func (p *proser) definition(line string, lines []string) int {
	if m := footDef.FindStringSubmatch(line); m != nil {
		text, size := noteLines(m[2], lines)
		p.notes = append(p.notes, footnote{number: p.note(m[1]), lines: text[:size]})
		return size
	}
	if refDef.MatchString(line) {
		return 1
	}
	return 0
}

// text draws line, which is lines[i], inside the open blocks.
func (p *proser) text(line string, lines []string, i int, open []string, list *listState) string {
	// a list item goes on until a line at the margin that starts no item
	inside := len(open) > list.around || strings.HasPrefix(line, " ") || strings.TrimSpace(line) == ""
	line = p.inline(line)
	line = taskOpen.ReplaceAllString(line, "$1"+greyOn+"◯"+dimOff+" ")
	line = taskDone.ReplaceAllString(line, "$1"+greenOn+"✔"+dimOff+" ")
	line = list.mark(line, len(open), inside)
	line = exampleItem.ReplaceAllStringFunc(line, func(s string) string {
		p.example++
		return strings.Replace(s, "(@)", fmt.Sprintf("(%d)", p.example), 1)
	})
	if isTerm(lines, i) {
		line = termOn + strings.TrimSpace(line) + dimOff // bold white: bold alone is yellow, an example title's color
	}
	line = defLine.ReplaceAllString(line, "  "+dimOn+"│"+dimOff+" ")
	if rule.MatchString(line) && (i == 0 || strings.TrimSpace(lines[i-1]) == "" || divOpen.MatchString(lines[i-1])) {
		line = strings.Repeat("─", 40)
	} else if m := bullet.FindStringSubmatch(line); m != nil {
		mark := "•"
		if m[1] != "" {
			mark = "◦" // a nested item
		}
		line = m[1] + mark + line[len(m[1])+1:]
	}
	if strings.HasSuffix(line, `\`) && !strings.HasSuffix(line, `\\`) {
		line = line[:len(line)-1] // a line break
	}
	if hex := textColor(open); hex != "" && !divOpen.MatchString(line) && !divEnd.MatchString(line) {
		line = divColorLine(line, hex)
	}
	return line
}

// listState is the list a line may be in.
type listState struct {
	numbered int  // the last number given to a #. item
	lettered bool // inside a lettered item, whose marker is drawn a column shorter
	around   int  // the blocks open around that item, or around the last numbered one
}

// mark numbers a #. item and draws a lettered one's marker. depth is how many
// blocks are open; inside, whether the line goes on with an item before it.
func (l *listState) mark(line string, depth int, inside bool) string {
	if autoItem.MatchString(line) {
		l.numbered++
		line = autoItem.ReplaceAllString(line, fmt.Sprintf("${1}%d.", l.numbered))
		l.around = depth
	} else if !inside {
		l.numbered = 0
	}
	if letterItem.MatchString(line) {
		l.lettered, l.around = true, depth
		line = letterItem.ReplaceAllString(line, "$1 ") // A.  needs two spaces in pandoc; drawn, one, as 1. has
	} else if !inside {
		l.lettered = false
	}
	return line
}

// isTerm is whether lines[i] is a term: its definition starts on the next line,
// or after a blank one when the term is a paragraph of its own.
func isTerm(lines []string, i int) bool {
	blank := func(k int) bool { return k < 0 || k >= len(lines) || strings.TrimSpace(lines[k]) == "" }
	if blank(i) || defLine.MatchString(lines[i]) {
		return false
	}
	if blank(i+1) && !strings.HasPrefix(lines[i], " ") && !paraEnd.MatchString(lines[i]) && (blank(i-1) || divOpen.MatchString(lines[i-1]) || strings.TrimSpace(lines[i-1]) == quoteOpen) {
		i++
	}
	return i+1 < len(lines) && defLine.MatchString(lines[i+1])
}

// refURLs is the URL of each link definition in lines, by its lower case label.
func refURLs(lines []string) map[string]string {
	urls := map[string]string{}
	for _, l := range lines {
		if m := refDef.FindStringSubmatch(l); m != nil {
			urls[strings.ToLower(m[1])] = m[2]
		}
	}
	return urls
}

// inlineRefs writes each reference link of line with its URL: [text](url).
func inlineRefs(line string, urls map[string]string) string {
	return refLink.ReplaceAllStringFunc(line, func(s string) string {
		m := refLink.FindStringSubmatch(s)
		id := m[2]
		if id == "" {
			id = m[1]
		}
		if url, ok := urls[strings.ToLower(id)]; ok {
			return "[" + m[1] + "](" + url + ")"
		}
		return s
	})
}

// linkNote starts the label of a note that holds a table's URL.
const linkNote = "url-"

// Marks prose leaves for styles bat cannot give; styled draws them.
const (
	linkOn  = "\ue000"
	linkOff = "\ue001"
	dimOn   = "\ue002"
	dimOff  = "\ue003"
	greenOn = "\ue004"
	greyOn  = "\ue005"
	mathOn  = "\ue006"
	noteOn  = "\ue007"
	warnOn  = "\ue008"
	errorOn = "\ue009"
	okOn    = "\ue00a"
	termOn  = "\ue00b"
	// in a heading only; \ue00d and \ue00e are linkSpace and joint, \ue013 to
	// \ue01d tables and quotes, \ue100 to \ue17f sealed text
	italicOn = "\ue00f"
	boldOn   = "\ue010"
	bothOn   = "\ue011"
	codeOn   = "\ue012"
	strikeOn = "\ue01f"
	highOn   = "\ue020"
	goOn     = "\ue021" // bold black on green: the all-clear line
	bgOn     = "\ue022" // then six hex digits and bgOn again: a span background
	goesOn   = "\ue01e" // starts a line of a heading that goes on from the one before

	colorOn = "\ue00c" // then six hex digits and colorOn again: a true color span
)

var colorMark = regexp.MustCompile("\ue00c([0-9a-f]{6})\ue00c?")

var bgMark = regexp.MustCompile("\ue022([0-9a-f]{6})\ue022?")

// colorBgMark is a text color right before a background. They are drawn as
// one code: Claude Code drops the text color when the background comes in a
// code of its own.
var colorBgMark = regexp.MustCompile("\ue00c([0-9a-f]{6})\ue00c?\ue022([0-9a-f]{6})\ue022?")

var marks = strings.NewReplacer(
	linkOn, "\x1b[4;38;2;95;175;255m", linkOff, "\x1b[0m",
	dimOn, "\x1b[38;2;128;128;128m", dimOff, "\x1b[0m",
	greenOn, "\x1b[38;2;95;215;95m",
	greyOn, "\x1b[38;2;168;168;168m",
	mathOn, "\x1b[3;38;2;175;215;135m", // italic green, as display math
	noteOn, "\x1b[38;2;135;175;255m",
	warnOn, "\x1b[38;2;255;215;95m",
	errorOn, "\x1b[38;2;255;95;95m",
	okOn, "\x1b[38;2;95;215;95m",
	strikeOn, "\x1b[9;38;2;188;188;188m",
	highOn, "\x1b["+highlightOn,
	goOn, "\x1b[0m\x1b[1;38;2;0;0;0;48;2;30;140;58m", // a reset first: Claude Code drops a text color set before a background otherwise
	termOn, "\x1b[1;38;2;238;238;238m",
	joint, "",
	codeOn, "\x1b[38;2;255;175;135;48;2;58;58;58m", // as inline code in the body
)

// statusOn is the mark that colors a span of a status class like its div.
var statusOn = map[string]string{"note": noteOn, "warning": warnOn, "error": errorOn, "danger": errorOn, "success": okOn, "go": goOn}

// styled turns prose's marks into colors, and draws a rule dim.
func styled(line string) string {
	if ansi.ReplaceAllString(line, "") == strings.Repeat("─", 40) {
		return "\x1b[38;2;88;88;88m" + strings.Repeat("─", 40) + "\x1b[0m"
	}
	line = colorBgMark.ReplaceAllStringFunc(line, func(s string) string {
		m := colorBgMark.FindStringSubmatch(s)
		return "\x1b[38;2;" + rgb(m[1]) + ";48;2;" + rgb(m[2]) + "m"
	})
	line = colorMark.ReplaceAllStringFunc(line, func(s string) string {
		return "\x1b[38;2;" + rgb(colorMark.FindStringSubmatch(s)[1]) + "m"
	})
	line = bgMark.ReplaceAllStringFunc(line, func(s string) string {
		return "\x1b[48;2;" + rgb(bgMark.FindStringSubmatch(s)[1]) + "m"
	})
	return marks.Replace(line)
}

// rgb is a color of six hex digits as "r;g;b".
func rgb(hex string) string {
	var r, g, b int
	fmt.Sscanf(hex, "%02x%02x%02x", &r, &g, &b)
	return fmt.Sprintf("%d;%d;%d", r, g, b)
}

var (
	inlineCode  = regexp.MustCompile("`[^`]*`")
	linkDef     = regexp.MustCompile(`^(\s*)\[\^(` + linkNote + `\w+)\]: (\S+)$`)
	footDef     = regexp.MustCompile(`^\[\^([^\]]+)\]:\s*(.*)$`)
	refDef      = regexp.MustCompile(`^\s{0,3}\[([^\]^]+)\]:\s+(\S+)`)
	refLink     = regexp.MustCompile(`\[([^\]]+)\]\[([^\]]*)\]`)
	footRef     = regexp.MustCompile("\\[\\^([^\\[\\]\\s`<>^]+)\\]")
	inlineNote  = regexp.MustCompile(`\^\[([^\]]+)\]`)
	inlineMath  = regexp.MustCompile(`\$[^\s$][^$]*[^\s$\\]\$|\$[^\s$]\$`)
	supRun      = regexp.MustCompile(`\^[^\s^\[]+\^`)
	subRun      = regexp.MustCompile(`(^|[^~])~([^\s~]+)~`)
	smallCaps   = regexp.MustCompile(`\[([^\]]+)\]\{\.smallcaps\}`)
	citation    = regexp.MustCompile(`\[@[^\]]+\]`)
	bareLink    = regexp.MustCompile(`<(https?://[^>\s]+)>`)
	bullet      = regexp.MustCompile(`^(\s*)[-*+](?: |$)`)
	taskOpen    = regexp.MustCompile(`^(\s*)[-*+] \[ \] `)
	taskDone    = regexp.MustCompile(`^(\s*)[-*+] \[[xX]\] `)
	autoItem    = regexp.MustCompile(`^(\s*)#\.`)
	exampleItem = regexp.MustCompile(`^\s*\(@\)`)
	letterItem  = regexp.MustCompile(`^(\s*[A-Za-z][.)]) {2,}`)
	defLine     = regexp.MustCompile(`^:\s{1,3}`)
	rule        = regexp.MustCompile(`^\s{0,3}([-*_])(\s*[-*_]){2,}\s*$`)
)

var (
	supMap  = strings.NewReplacer("0", "⁰", "1", "¹", "2", "²", "3", "³", "4", "⁴", "5", "⁵", "6", "⁶", "7", "⁷", "8", "⁸", "9", "⁹", "+", "⁺", "-", "⁻", "=", "⁼", "(", "⁽", ")", "⁾", "n", "ⁿ", "i", "ⁱ")
	subMap  = strings.NewReplacer("0", "₀", "1", "₁", "2", "₂", "3", "₃", "4", "₄", "5", "₅", "6", "₆", "7", "₇", "8", "₈", "9", "₉", "+", "₊", "-", "₋", "=", "₌", "(", "₍", ")", "₎")
	capsMap = strings.NewReplacer("a", "ᴀ", "b", "ʙ", "c", "ᴄ", "d", "ᴅ", "e", "ᴇ", "f", "ꜰ", "g", "ɢ", "h", "ʜ", "i", "ɪ", "j", "ᴊ", "k", "ᴋ", "l", "ʟ", "m", "ᴍ", "n", "ɴ", "o", "ᴏ", "p", "ᴘ", "q", "ǫ", "r", "ʀ", "s", "s", "t", "ᴛ", "u", "ᴜ", "v", "ᴠ", "w", "ᴡ", "y", "ʏ", "z", "ᴢ")
	greek   = strings.NewReplacer(`\alpha`, "α", `\beta`, "β", `\gamma`, "γ", `\delta`, "δ", `\epsilon`, "ε", `\theta`, "θ", `\lambda`, "λ", `\mu`, "μ", `\pi`, "π", `\sigma`, "σ", `\phi`, "φ", `\omega`, "ω", `\Delta`, "Δ", `\Sigma`, "Σ", `\Omega`, "Ω", `\cdot`, "·", `\times`, "×", `\le`, "≤", `\ge`, "≥", `\ne`, "≠", `\infty`, "∞", `\sqrt`, "√")
	mathSup = regexp.MustCompile(`\^(\{[^}]*\}|.)`)
	mathSub = regexp.MustCompile(`_(\{[^}]*\}|.)`)
)

// sup and sub write text in Unicode super or subscript; a character with no
// such form keeps its caret or tilde form.
func sup(text string) string { return script(text, supMap, "^") }
func sub(text string) string { return script(text, subMap, "~") }

func script(text string, table *strings.Replacer, mark string) string {
	done := table.Replace(text)
	for _, r := range done {
		if r < 128 {
			return mark + text + mark
		}
	}
	return done
}

// texSpaces drops the spaces TeX ignores in math; \, and "\ " stay spaces.
func texSpaces(text string) string {
	text = strings.NewReplacer(`\,`, "\x00", `\ `, "\x00").Replace(text)
	return strings.ReplaceAll(strings.ReplaceAll(text, " ", ""), "\x00", " ")
}

// math draws simple TeX as text: Greek letters and common symbols, then
// ^ and _ as super and subscripts.
func math(text string) string {
	text = greek.Replace(text)
	text = mathSup.ReplaceAllStringFunc(text, func(s string) string {
		return sup(strings.Trim(s[1:], "{}"))
	})
	return mathSub.ReplaceAllStringFunc(text, func(s string) string {
		return sub(strings.Trim(s[1:], "{}"))
	})
}
