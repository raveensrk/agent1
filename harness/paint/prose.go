package main

import (
	"fmt"
	"regexp"
	"strings"
)

// prose renders the Pandoc Markdown that has no marker colors of its own,
// before bat paints the text: super and subscripts, math, footnotes, spans,
// citations, bare links, task, auto-numbered, example and definition lists,
// and horizontal rules. Code blocks and inline code are left as written.
func prose(text string) string {
	lines := strings.Split(text, "\n")
	var out, notes, defs []string
	var open []string
	numbered, example := 0, 0
	refs := map[string]int{}
	note := func(id string) int {
		if n, ok := refs[id]; ok {
			return n
		}
		refs[id] = len(refs) + 1
		return refs[id]
	}
	flush := func() {
		for _, n := range notes {
			out = append(out, n)
		}
		notes = nil
	}
	for i, line := range lines {
		top := ""
		if len(open) > 0 {
			top = strings.TrimSpace(open[len(open)-1])
		}
		code := strings.HasPrefix(top, "`") || strings.HasPrefix(top, "~")
		next := stillOpen([]string{line}, open)
		switch {
		case code:
		case top == "$$":
			if strings.TrimSpace(line) != "$$" {
				line = math(line)
			}
		case len(next) > len(open) && !divOpen.MatchString(line):
			// a code fence or $$ opens: keep the line
		default:
			if m := footDef.FindStringSubmatch(line); m != nil {
				defs = append(defs, fmt.Sprintf("%s %s", sup(fmt.Sprint(note(m[1]))), m[2]))
				open = next
				continue
			}
			if refDef.MatchString(line) {
				open = next
				continue // pandoc draws no link definition
			}
			line = outside(inlineCode, line, func(t string) string {
				t = footRef.ReplaceAllStringFunc(t, func(s string) string {
					return sup(fmt.Sprint(note(footRef.FindStringSubmatch(s)[1])))
				})
				t = inlineNote.ReplaceAllStringFunc(t, func(s string) string {
					n := note(fmt.Sprintf("inline-%d", len(refs)))
					notes = append(notes, fmt.Sprintf("%s %s", sup(fmt.Sprint(n)), inlineNote.FindStringSubmatch(s)[1]))
					return sup(fmt.Sprint(n))
				})
				t = inlineMath.ReplaceAllStringFunc(t, func(s string) string { return math(s[1 : len(s)-1]) })
				t = supRun.ReplaceAllStringFunc(t, func(s string) string { return sup(s[1 : len(s)-1]) })
				t = subRun.ReplaceAllStringFunc(t, func(s string) string {
					m := subRun.FindStringSubmatch(s)
					return m[1] + sub(m[2])
				})
				t = smallCaps.ReplaceAllStringFunc(t, func(s string) string { return caps(smallCaps.FindStringSubmatch(s)[1]) })
				t = classSpan.ReplaceAllString(t, "$1")
				t = citation.ReplaceAllStringFunc(t, func(s string) string {
					return "(" + strings.ReplaceAll(s[1:len(s)-1], "@", "") + ")"
				})
				return bareLink.ReplaceAllString(t, "$1")
			})
			line = taskOpen.ReplaceAllString(line, "$1☐ ")
			line = taskDone.ReplaceAllString(line, "$1☑ ")
			if autoItem.MatchString(line) {
				numbered++
				line = autoItem.ReplaceAllString(line, fmt.Sprintf("${1}%d.", numbered))
			} else if strings.TrimSpace(line) != "" {
				numbered = 0
			}
			line = exampleItem.ReplaceAllStringFunc(line, func(s string) string {
				example++
				return strings.Replace(s, "(@)", fmt.Sprintf("(%d)", example), 1)
			})
			if i+1 < len(lines) && defLine.MatchString(lines[i+1]) && strings.TrimSpace(line) != "" && !defLine.MatchString(line) {
				line = "**" + strings.TrimSpace(line) + "**"
			}
			line = defLine.ReplaceAllString(line, "    ")
			if rule.MatchString(line) && (i == 0 || strings.TrimSpace(lines[i-1]) == "") {
				line = strings.Repeat("─", 40)
			}
		}
		out = append(out, line)
		open = next
		if strings.TrimSpace(line) == "" && len(open) == 0 {
			flush()
		}
	}
	flush()
	if len(defs) > 0 {
		out = append(out, "")
		out = append(out, defs...)
	}
	return strings.Join(out, "\n")
}

var (
	inlineCode  = regexp.MustCompile("`[^`]*`")
	footDef     = regexp.MustCompile(`^\[\^([^\]]+)\]:\s*(.*)$`)
	refDef      = regexp.MustCompile(`^\s{0,3}\[[^\]^]+\]:\s+\S+`)
	footRef     = regexp.MustCompile(`\[\^([^\]]+)\]`)
	inlineNote  = regexp.MustCompile(`\^\[([^\]]+)\]`)
	inlineMath  = regexp.MustCompile(`\$[^\s$][^$]*[^\s$\\]\$|\$[^\s$]\$`)
	supRun      = regexp.MustCompile(`\^[^\s^\[]+\^`)
	subRun      = regexp.MustCompile(`(^|[^~])~([^\s~]+)~`)
	smallCaps   = regexp.MustCompile(`\[([^\]]+)\]\{\.smallcaps\}`)
	classSpan   = regexp.MustCompile(`\[([^\]]+)\]\{[^}]*\}`)
	citation    = regexp.MustCompile(`\[@[^\]]+\]`)
	bareLink    = regexp.MustCompile(`<(https?://[^>\s]+)>`)
	taskOpen    = regexp.MustCompile(`^(\s*)[-*+] \[ \] `)
	taskDone    = regexp.MustCompile(`^(\s*)[-*+] \[[xX]\] `)
	autoItem    = regexp.MustCompile(`^(\s*)#\.`)
	exampleItem = regexp.MustCompile(`^\s*\(@\)`)
	defLine     = regexp.MustCompile(`^:\s{1,3}`)
	rule        = regexp.MustCompile(`^\s{0,3}([-*_])(\s*[-*_]){2,}\s*$`)
)

var (
	supMap  = strings.NewReplacer("0", "⁰", "1", "¹", "2", "²", "3", "³", "4", "⁴", "5", "⁵", "6", "⁶", "7", "⁷", "8", "⁸", "9", "⁹", "+", "⁺", "-", "⁻", "=", "⁼", "(", "⁽", ")", "⁾", "n", "ⁿ", "i", "ⁱ")
	subMap  = strings.NewReplacer("0", "₀", "1", "₁", "2", "₂", "3", "₃", "4", "₄", "5", "₅", "6", "₆", "7", "₇", "8", "₈", "9", "₉", "+", "₊", "-", "₋", "=", "₌", "(", "₍", ")", "₎")
	capsMap = strings.NewReplacer("a", "ᴀ", "b", "ʙ", "c", "ᴄ", "d", "ᴅ", "e", "ᴇ", "f", "ꜰ", "g", "ɢ", "h", "ʜ", "i", "ɪ", "j", "ᴊ", "k", "ᴋ", "l", "ʟ", "m", "ᴍ", "n", "ɴ", "o", "ᴏ", "p", "ᴘ", "q", "ǫ", "r", "ʀ", "s", "ꜱ", "t", "ᴛ", "u", "ᴜ", "v", "ᴠ", "w", "ᴡ", "y", "ʏ", "z", "ᴢ")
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

func caps(text string) string { return capsMap.Replace(text) }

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
