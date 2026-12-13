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
