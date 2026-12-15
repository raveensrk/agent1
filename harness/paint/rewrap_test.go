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
