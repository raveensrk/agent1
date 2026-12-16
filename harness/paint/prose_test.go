package main

import (
	"strings"
	"testing"
)

func TestProseRenders(t *testing.T) {
	cases := map[string]string{
		"Area x^2^, and water is H~2~O.":         "Area x², and water is H₂O.",
		"The area is $\\pi r^2$.":                "The area is " + mathOn + "πr²" + dimOff + ".",
		"A word in [Small Caps]{.smallcaps}.":    "A word in Sᴍᴀʟʟ Cᴀᴘs.",
		"A [span of words]{.note} with a class.": "A " + noteOn + "span of words" + dimOff + " with a class.",
		"A [span]{.sidebar} here.":               "A span here.",
		"[@doe2020, p. 12] shows it.":            dimOn + "(doe2020, p. 12)" + dimOff + " shows it.",
		"See <https://pandoc.org> for more.":     "See " + linkOn + "https://pandoc.org" + linkOff + " for more.",
		"- [ ] Write\n- [x] Draw":                greyOn + "◯" + dimOff + " Write\n" + greenOn + "✔" + dimOff + " Draw",
		"- One\n- Two\n    - Three":              "• One\n• Two\n    ◦ Three",
		"#. One\n#. Two":                         "1. One\n2. Two",
		"(@) One\n(@) Two":                       "(1) One\n(2) Two",
		"Hook\n:   A program.":                   termOn + "Hook" + dimOff + "\n  " + dimOn + "│" + dimOff + " A program.",
		"Hook\n\n:   A program.":                 termOn + "Hook" + dimOff + "\n\n  " + dimOn + "│" + dimOff + " A program.",
		"Two\nlines.\n\n:   No term.":           "Two\nlines.\n\n  " + dimOn + "│" + dimOff + " No term.",
		"# Head\n\n:   No term.":                "# Head\n\n  " + dimOn + "│" + dimOff + " No term.",
		"Above.\n\n* * *\n\nBelow.":              "Above.\n\n" + strings.Repeat("─", 40) + "\n\nBelow.",
		"Read [it][m].\n\n[m]: https://x.org":    "Read [it](https://x.org).\n",
		"A claim.[^1]\n\n[^1]: The source.":      "A claim.¹\n\n" + noteRule + "\n¹ The source.",
		"Here.^[Inline note.]\n\nNext.":          "Here.¹\n\nNext.\n\n" + noteRule + "\n¹ Inline note.",
		"$$\nE = mc^2\n$$":                       "$$\nE = mc²\n$$",
		"Run `x^2^ $a$` here.":                   "Run `x^2^ $a$` here.",
		"```text\nx^2^ and \\*s\\*\n```":         "```text\nx^2^ and \\*s\\*\n```",
	}
	for in, want := range cases {
		if got := prose(in); got != want {
			t.Errorf("prose(%q)\n got %q\nwant %q", in, got, want)
		}
	}
}

// noteRule is the dim line above the notes at the end of a reply.
const noteRule = "\x1b[38;2;88;88;88m────────────────────\x1b[0m"

func TestColorSpan(t *testing.T) {
	got := styled(prose("[Red]{.red} [Hex]{color=#00ff80} [Short]{color=#f00}"))
	for _, want := range []string{"\x1b[38;2;255;95;95mRed", "\x1b[38;2;0;255;128mHex", "\x1b[38;2;255;0;0mShort"} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in %q", want, got)
		}
	}
}

func TestColorSpanWithCode(t *testing.T) {
	got := styled(prose("the [`rex` CLI]{.yellow} here"))
	if strings.Contains(got, "{.yellow}") || !strings.Contains(got, "`rex`\x1b[38;2;255;215;95m CLI") {
		t.Errorf("span with code not colored: %q", got)
	}
}

func TestColorSpanInCodeStaysLiteral(t *testing.T) {
	if got := prose("see `[code]{.red}` ok"); got != "see `[code]{.red}` ok" {
		t.Errorf("span in code changed: %q", got)
	}
}

func TestColorSpanClassAnywhere(t *testing.T) {
	red := colorOn + colorNames["red"] + colorOn
	for _, in := range []string{"[two]{.red .bold}", "[two]{#id .red}", "[two]{.bold .red}"} {
		if got := prose(in); got != red+"two"+dimOff {
			t.Errorf("prose(%q) = %q", in, got)
		}
	}
}

func TestColorSpanEmptyAndNested(t *testing.T) {
	if got := prose("a[]{.red}b"); got != "ab" {
		t.Errorf("empty span: %q", got)
	}
	if got := prose("[a [b] c]{.red}"); got != colorOn+colorNames["red"]+colorOn+"a [b] c"+dimOff {
		t.Errorf("nested brackets: %q", got)
	}
}

func TestColorSpanAfterBold(t *testing.T) {
	green := colorOn + colorNames["green"] + colorOn
	if got := prose("[**b2** x]{.green}"); got != green+"**b2**"+green+" x"+dimOff {
		t.Errorf("color not set again after bold: %q", got)
	}
}

func TestSpanColor(t *testing.T) {
	cases := []struct{ attrs, hex, bad string }{
		{".red", "ff5f5f", ""}, {"color=#F00", "ff0000", ""}, {".magenta", "", ".magenta"},
		{"color=#ggg", "", "color=#ggg"}, {"color=#12345", "", "color=#12345"},
		{".sidebar", "", ""}, {".smallcaps", "", ""}, {".note", "", ""},
	}
	for _, c := range cases {
		if hex, bad := spanColor(c.attrs); hex != c.hex || bad != c.bad {
			t.Errorf("spanColor(%q) = %q, %q", c.attrs, hex, bad)
		}
	}
}

func TestHelpListsEveryColor(t *testing.T) {
	for _, c := range colorList {
		if !strings.Contains(short, c.name) {
			t.Errorf("help misses %s", c.name)
		}
	}
}

func TestColorSpanOnlyAfterClosingEmphasis(t *testing.T) {
	pink := colorOn + colorNames["pink"] + colorOn
	cases := map[string]string{
		"[*it* and b]{.pink}":                      pink + "*it*" + pink + " and b" + dimOff,
		"[**all bold**]{.cyan}":                    colorOn + colorNames["cyan"] + colorOn + "**all bold**" + colorOn + colorNames["cyan"] + colorOn + dimOff,
		"[*it* and `c` and **b**]{.pink} after":    pink + "*it*" + pink + " and `c`" + pink + " and **b**" + pink + dimOff + " after",
		"[snake_case_name]{.red}":                  colorOn + colorNames["red"] + colorOn + "snake_case_name" + dimOff,
	}
	for in, want := range cases {
		if got := prose(in); got != want {
			t.Errorf("prose(%q)\n got %q\nwant %q", in, got, want)
		}
	}
}

func TestHeadingDrawsSpanColor(t *testing.T) {
	for _, in := range []string{"Heading [hot]{.red}", "Sub [n]{.note} x"} {
		box := headingBox(1, prose(in))
		mid := box[1]
		if strings.ContainsAny(mid, "\ue00c\ue007\ue003") || strings.Contains(mid, "ff5f5f") {
			t.Errorf("heading %q leaks marks: %q", in, mid)
		}
		if cols(ansi.ReplaceAllString(mid, "")) != cols(ansi.ReplaceAllString(box[0], "")) {
			t.Errorf("heading %q: middle line width differs from border", in)
		}
	}
	if mid := headingBox(1, prose("H [hot]{.red} tail"))[1]; !strings.Contains(mid, "\x1b[38;2;255;95;95mhot\x1b[0m\x1b[1;38;2;255;135;255m tail") {
		t.Errorf("heading style not set again after the span: %q", mid)
	}
}

func TestWideSpanPlaceholderWidth(t *testing.T) {
	text, _ := holdSpans("[日本語]{.red} x")
	if got := cols(strings.TrimSuffix(text, " x")); got != 6 {
		t.Errorf("placeholder for 日本語 is %d columns, want 6", got)
	}
}

func TestProseFootnoteInline(t *testing.T) {
	got := prose("Footnote[^1] here.\n\n[^1]: note [n]{.note} and x^2^\n")
	if strings.Contains(got, "{.note}") || strings.Contains(got, "^2^") {
		t.Fatalf("footnote text not styled: %q", got)
	}
	if !strings.Contains(got, noteOn+"n"+dimOff) || !strings.Contains(got, "x²") {
		t.Fatalf("footnote spans missing: %q", got)
	}
}

// TestFootnoteBlocks checks code, a list, a quote and a table in a footnote are
// drawn under it at the end, the code as written.
func TestFootnoteBlocks(t *testing.T) {
	note := "Text[^1] and[^2].\n\n[^1]: The note.\n\n    ```sh\n    ls  *a* | `b`\n\n      # **c**\n    ```\n\n" +
		"    - one\n        - two\n\n        ``x`` *y*  | z\n\n    > quoted *it*\n\n    | A | B |\n    | - | - |\n    | x | `a|b` |\n\n" +
		"[^2]: ```\n    > x\n    ```\n\nAfter.\n"
	want := []string{"After.", "", strings.Repeat("─", 20), "¹ The note.", "", "  ┃ ls  *a* | `b`", "  ┃ ", "  ┃   # **c**", "", "  • one", "    ◦ two", "",
		"    x y | z", "", "  │ quoted it", "", "  ┌─────┬─────┐", "  │ A   │ B   │", "  ╞═════╪═════╡", "  │ x   │ a|b │", "  └─────┴─────┘", "² ", "  ┃ > x"}
	if got := paintedTable(t, note); got[0] != "Text¹ and²." || strings.Join(got[2:], "\n") != strings.Join(want, "\n") {
		t.Errorf("got\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	quote := strings.Join(paintedTable(t, "> a[^1]\n>\n> [^1]: b\n>\n>         ``x`` *y*  | z\n>\n> c\n"), "\n")
	if !strings.HasPrefix(quote, "│ a¹\n│ \n│ c\n") || !strings.Contains(quote, "¹ b\n\n  ┃ ``x`` *y*  | z") {
		t.Errorf("note in a quote:\n%s", quote)
	}
}

func TestColorDiv(t *testing.T) {
	red := colorOn + "ff5f5f" + colorOn
	green := colorOn + "00ff00" + colorOn
	blue := colorOn + "5fafff" + colorOn
	cases := map[string]string{
		"::: {.red}\nPlain.\n:::":                    "::: {.red}\n" + red + "Plain.\n:::",
		"::: {.x .red}\n- one\n:::":                  "::: {.x .red}\n" + red + "• one\n:::",
		"::: {color=#0f0}\nA **b** c\n:::":           "::: {color=#0f0}\n" + green + "A **b**" + green + " c\n:::",
		"::: {.red}\nA `c` d\n:::":                   "::: {.red}\n" + red + "A `c`" + red + " d\n:::",
		"::: {.red}\nA [b]{.blue} c\n:::":            "::: {.red}\n" + red + "A " + blue + "b" + dimOff + red + " c\n:::",
		"::: {.red}\n# H\n\n| a |\n:::":              "::: {.red}\n# H\n\n| a |\n:::",
		"::: {.red}\n```\nx\n```\n:::":               "::: {.red}\n```\nx\n```\n:::",
		"::: {.red}\n::: {color=#0f0}\ni\n:::\no\n:::": "::: {.red}\n::: {color=#0f0}\n" + green + "i\n:::\n" + red + "o\n:::",
		"::: warning\nw\n:::":                        "::: warning\n" + colorOn + "ffd700" + colorOn + "w\n:::", // a status div's text color, put back after a span
		"::: {.x}\nw\n:::":                          "::: {.x}\nw\n:::",
		"::: {.red}\n> q\n:::":                      "::: {.red}\n> " + red + "q\n:::",
	}
	for in, want := range cases {
		if got := prose(in); got != want {
			t.Errorf("prose(%q)\n got %q\nwant %q", in, got, want)
		}
	}
}

func TestNestedColorSpans(t *testing.T) {
	c := func(n string) string { return colorOn + colorNames[n] + colorOn }
	g, r, bl := c("green"), c("red"), c("blue")
	cases := map[string]string{
		"[outer [inner]{.red} outer again]{.green} done": g + "outer " + r + "inner" + dimOff + g + " outer again" + dimOff + " done",
		"[a [b [c]{.blue} b]{.red} a]{.green}":           g + "a " + r + "b " + bl + "c" + dimOff + r + " b" + dimOff + g + " a" + dimOff,
		"[a [b] c]{.red}":                                r + "a [b] c" + dimOff,
		"[a [**b** `k` x]{.red} y]{.green}":              g + "a " + r + "**b**" + r + " `k`" + r + " x" + dimOff + g + " y" + dimOff,
		"`[a [b]{.red}]{.green}` [x `[y]{.red}`]{.blue}": "`[a [b]{.red}]{.green}` " + bl + "x `[y]{.red}`" + bl + dimOff,
	}
	for in, want := range cases {
		if got := colorSpans(in); got != want {
			t.Errorf("colorSpans(%q)\n got %q\nwant %q", in, got, want)
		}
	}
}

func TestNonColorSpanInColorSpan(t *testing.T) {
	g := colorOn + colorNames["green"] + colorOn
	if got := prose("[a [n]{.note} b]{.green}"); got != g+"a "+noteOn+"n"+dimOff+g+" b"+dimOff {
		t.Errorf("status in color span: %q", got)
	}
	if got := prose("[a [x]{.smallcaps} b]{.green}"); got != g+"a "+prose("[x]{.smallcaps}")+g+" b"+dimOff {
		t.Errorf("smallcaps in color span: %q", got)
	}
}

func TestNestedSpanInColorDiv(t *testing.T) {
	t.Setenv("XDG_STATE_HOME", t.TempDir())
	raw := colored("::: {.blue}\nd [g [r]{.red} g]{.green} d\n:::\n")
	red, green, blue := "\x1b[38;2;255;95;95m", "\x1b[38;2;95;215;95m", "\x1b[38;2;95;175;255m"
	for _, want := range []string{red + "r", green + " g", blue + " d"} {
		if !strings.Contains(raw, want) {
			t.Errorf("missing %q in %q", want, raw)
		}
	}
}

// spanText is line with every span's markup taken out: what it shows.
func spanText(line string) string {
	var b strings.Builder
	last := 0
	for _, m := range spansOutsideCode(line) {
		b.WriteString(line[last:m[0]] + spanText(line[m[2]:m[3]]))
		last = m[1]
	}
	return b.String() + line[last:]
}

// Broken span markup is left as written: no character of it vanishes.
func TestBrokenSpanKeepsText(t *testing.T) {
	for in, want := range map[string]string{
		"[a [b]{.red c]{.green} z": "a [b]{.red c z",
		"[a [b]{.red} c z":         "[a b c z",
		"[x]{":                     "[x]{",
		"[x]{.red":                 "[x]{.red",
		"]{.red}":                  "]{.red}",
	} {
		if got := spanText(in); got != want {
			t.Errorf("spanText(%q) = %q, want %q", in, got, want)
		}
	}
}
