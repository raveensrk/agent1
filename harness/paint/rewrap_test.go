package main

import (
	"strings"
	"testing"
)

func TestFormatKeepsLinkWhole(t *testing.T) {
	need(t, "panache")
	link := "[The Daily Example](https://www.example.com/news/people-asked-to-file-by-august-31)"
	for name, in := range map[string]string{
		"wraps":            "Sources: " + link + ", [Other](https://example.com/b)",
		"split in source":  "Sources: " + strings.Replace(link, "Daily ", "Daily\n", 1) + " and more",
		"in a list":        "- " + words(12) + " " + link + " end",
		"in a quote":       "> " + words(12) + " " + link + " end",
		"code in its text": words(13) + " " + link + " [`a b`](https://example.com/c d)",
	} {
		if got, _ := format(in); !strings.Contains(got, link) {
			t.Errorf("%s: link was split:\n%s", name, got)
		}
	}
	if got, _ := format("Note^[" + words(20) + "] here."); !strings.Contains(got, "^["+words(20)+"]") {
		t.Errorf("inline note was split:\n%s", got)
	}
	if got, _ := format(words(14) + " `[a b](c)` " + words(5)); strings.Contains(got, linkSpace) || !strings.Contains(got, "`[a b](c)`") {
		t.Errorf("code changed: %q", got)
	}
}

func TestCloseWraps(t *testing.T) {
	cases := []struct{ name, in, want string }{
		{"italic", "*a\nb\nc* d", "*a*\n*b*\n*c* d"},
		{"bold", "x **a\nb** y", "x **a**\n**b** y"},
		{"both", "***a\nb***", "***a***\n***b***"},
		{"highlight", "==a\nb==", "==a==\n==b=="},
		{"one run closed in two parts", "***a\nb** c*", "***a***\n***b** c*"},
		{"nested", "**a *b\nc* d**", "**a *b***\n***c* d**"},
		{"list", "- *a\n  b*", "- *a*\n  *b*"},
		{"quote", "> *a\n> b*", "> *a*\n> *b*"},
		{"inside a span", "[**a]{.red}\n[b**]{.red}", "[**a**]{.red}\n[**b**]{.red}"},
		{"around a span", "**[a]{.red}\n[b]{.red}**", "**[a]{.red}**\n**[b]{.red}**"},
		{"one line stays", "*a* b\nc", "*a* b\nc"},
		{"no partner", "2 * 3 and *a\nb", "2 * 3 and *a\nb"},
		{"not across a paragraph", "*a\n\nb*", "*a\n\nb*"},
		{"not across list items", "- *a\n- b*", "- *a\n- b*"},
		{"not across a heading", "*a\n# b*", "*a\n# b*"},
		{"snake case", "a_b\nc_d", "a_b\nc_d"},
		{"inline code", "`*a`\n`b*`", "`*a`\n`b*`"},
		{"escaped", `\*a` + "\n" + `b\*`, `\*a` + "\n" + `b\*`},
		{"a URL", "https://example.com/*a\nb* c", "https://example.com/*a\nb* c"},
		{"code block", "```text\n*a\nb*\n```", "```text\n*a\nb*\n```"},
		{"after a code block", "```text\n*a\n```\n*b\nc*", "```text\n*a\n```\n*b*\n*c*"},
		{"in a div", "::: {.note}\n*a\nb*\n:::", "::: {.note}\n*a*\n*b*\n:::"},
		{"table", "| *a |\n| b* |", "| *a |\n| b* |"},
		{"empty", "", ""},
	}
	for _, c := range cases {
		if got := closeWraps(c.in); got != c.want {
			t.Errorf("%s:\n got %q\nwant %q", c.name, got, c.want)
		}
	}
}

func TestWrappedEmphasisShowsNoMarkers(t *testing.T) {
	need(t, "panache", "bat")
	for _, mark := range []string{"*", "**", "***", "=="} {
		shown, _ := process("Start " + mark + words(40) + mark + " end.")
		got := ansi.ReplaceAllString(colored(shown), "")
		if strings.ContainsAny(got, "*=") {
			t.Errorf("%s: markers show:\n%s", mark, got)
		}
		for _, line := range strings.Split(got, "\n") {
			if cols(line) > limit {
				t.Errorf("%s: line over %d: %q", mark, limit, line)
			}
		}
	}
}

func TestFlatEmphasis(t *testing.T) {
	cases := []struct{ name, in, want string }{
		{"italic ends bold", "**a *b***", "**a** ***b***"},
		{"italic starts bold", "***a* b**", "***a*** **b**"},
		{"bold starts italic", "***a** b*", "***a*** *b*"},
		{"bold ends italic", "*a **b***", "*a* ***b***"},
		{"italic inside bold", "x **a *b* c** y", "x **a** ***b*** **c** y"},
		{"bold inside italic", "*a **b** c*", "*a* ***b*** *c*"},
		{"underscores", "**a _b_** c", "**a** ***b*** c"},
		{"touching", "**a(*b*)**", "**a(**" + joint + "***b***" + joint + "**)**"},
		{"in a span", "**a [*b*]{.red} c**", "**a** [***b***]{.red} **c**"},
		{"list item", "- **a *b***", "- **a** ***b***"},
		{"side by side stays", "**a** and *b*", "**a** and *b*"},
		{"both at once stays", "***a b***", "***a b***"},
		{"stray star stays", "**a * b** c", "**a * b** c"},
		{"code stays", "`**a *b***`", "`**a *b***`"},
		{"accents", "**é *ü***", "**é** ***ü***"},
		{"empty", "", ""},
	}
	for _, c := range cases {
		if got := flatEmphasis(c.in); got != c.want {
			t.Errorf("%s:\n got %q\nwant %q", c.name, got, c.want)
		}
	}
}

func TestNestedEmphasisShowsNoMarkers(t *testing.T) {
	need(t, "panache", "bat")
	for _, in := range []string{
		"**a *b***", "***a* b**", "*a **b***", "*a **b** c*", "**a(*b*)**", "> **a *b***",
		"1. **a *b* c** d", "| h | i |\n|---|---|\n| **a *b*** | z |",
		"**" + words(20) + " *" + words(20) + "*** end", "*" + words(20) + " **" + words(20) + "** " + words(9) + "*",
	} {
		shown, _ := process(in)
		if got := ansi.ReplaceAllString(colored(shown), ""); strings.ContainsAny(got, "*"+joint) {
			t.Errorf("%q: markers show:\n%s", in, got)
		}
	}
}

func TestFlatEmphasisLeavesCodeAndLinksOut(t *testing.T) {
	cases := []struct{ name, in, want string }{
		{"code in bold", "**a `x` b**", "**a** `x` **b**"},
		{"code in italic", "*a `x`*", "*a* `x`"},
		{"all code", "**`x`** y", "`x` y"},
		{"stars in code", "**a `*x*` b**", "**a** `*x*` **b**"},
		{"link in bold", "**a [l](http://x.com) b**", "**a** [l](http://x.com) **b**"},
		{"image in bold", "**a ![l](http://x.com/i.png)**", "**a** ![l](http://x.com/i.png)"},
		{"markers in link text", "[**a** `b_c` d](http://x.com)", "[a b_c d](http://x.com)"},
		{"code outside stays", "**a** `x` b", "**a** `x` b"},
		{"link in code stays", "`[**a**](b)`", "`[**a**](b)`"},
	}
	for _, c := range cases {
		if got := flatEmphasis(c.in); got != c.want {
			t.Errorf("%s:\n got %q\nwant %q", c.name, got, c.want)
		}
	}
}

func TestInlineMarkupShowsNoMarkers(t *testing.T) {
	need(t, "panache", "bat")
	for in, want := range map[string]string{
		"**run `go vet` first**":                    "run go vet first",
		"**see [the page](http://x.com) now**":      "see the page (http://x.com)",
		"[`a.md`](http://x.com) ok":                 "a.md (http://x.com)",
		"**Error: the `x` broke** again":            "Error: the x broke again",
		"**Note:** fine":                            "Note: fine",
		"| h |\n|---|\n| **a `x`** |":               "a x",
		"# Head **a *b* c** d":                      " Head a b c d ",
		"## Fix `go vet` now":                       " Fix go vet now ",
		"#### See [l](http://x.com) _now_":          " See l (http://x.com) now ",
		"## A [red *b* `c`]{.red} **d** snake_case": " A red b c d snake_case ",
		"Top *a*\n=======":                          " Top a ",
	} {
		shown, _ := process(in)
		got := ansi.ReplaceAllString(colored(shown), "")
		got = strings.NewReplacer("\u200a", "", "\u00a0", " ", `\`, "").Replace(got)
		if !strings.Contains(got, want) || strings.ContainsAny(got, "*`") {
			t.Errorf("%q: want %q in:\n%s", in, want, got)
		}
		if strings.HasPrefix(in, "#") {
			if box := strings.Split(got, "\n"); cols(box[0]) != cols(box[1]) {
				t.Errorf("%q: the box does not line up:\n%s", in, got)
			}
		}
	}
	if got := headingStyle(colorOn+"ff5f5f"+colorOn+"a "+italicOn+"b"+dimOff, "1;2;3", true); !strings.Contains(got, "\x1b[1;3;38;2;255;95;95mb") {
		t.Errorf("italic in a red span lost its color: %q", got)
	}
}
