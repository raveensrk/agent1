package main

import (
	"reflect"
	"strings"
	"testing"
	"unicode/utf8"
)

func words(n int) string { return strings.TrimSpace(strings.Repeat("word ", n)) }

func TestWrapLine(t *testing.T) {
	cases := []struct {
		name, in string
		want     []string
	}{
		{"short stays", "short line", []string{"short line"}},
		{"prose", words(20), []string{words(16), words(4)}},
		{"bullet indents under its text", "- " + words(20), []string{"- " + words(15), "  " + words(5)}},
		{"numbered", "12. " + words(20), []string{"12. " + words(15), "    " + words(5)}},
		{"lettered, two spaces", "A.  " + words(20), []string{"A.  " + words(15), "    " + words(5)}},
		{"nested", "    - " + words(20), []string{"    - " + words(15), "      " + words(5)}},
		{"quote keeps its mark", "> " + words(20), []string{"> " + words(15), "> " + words(5)}},
		{"table row stays", "| a | " + words(20) + " |", []string{"| a | " + words(20) + " |"}},
		{"heading stays", "## " + words(20), []string{"## " + words(20)}},
		{"code span kept whole", words(14) + " `git log --oneline -5` " + words(3),
			[]string{words(14), "`git log --oneline -5` " + words(3)}},
		{"link kept whole", words(14) + " [the rule file](docs/rules/a.md) end",
			[]string{words(14), "[the rule file](docs/rules/a.md) end"}},
		{"long word alone", "see " + strings.Repeat("x", 90) + " now",
			[]string{"see", strings.Repeat("x", 90), "now"}},
		{"counts characters, not bytes", strings.Repeat("é", 80), []string{strings.Repeat("é", 80)}},
	}
	for _, c := range cases {
		if got := wrapLine(c.in, limit); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s:\n got %q\nwant %q", c.name, got, c.want)
		}
	}
	for _, piece := range wrapLine("1. " + strings.Repeat("a bb ccc dddd ", 40), limit) {
		if n := utf8.RuneCountInString(piece); n > limit {
			t.Errorf("piece is %d characters: %q", n, piece)
		}
	}
}

func TestNarrowLeavesBlocksAlone(t *testing.T) {
	long := words(20)
	for name, c := range map[string]struct{ in, want []string }{
		"code stays": {[]string{long, "```text", long, "```", long}, []string{words(16), words(4), "```text", long, "```", words(16), words(4)}},
		"a bar takes room": {[]string{"::: {.note}", words(16), words(3), ":::"}, []string{"::: {.note}", words(15), words(4), ":::"}},
		"a color div has none": {[]string{"::: {.red}", words(16), words(3), ":::"}, []string{"::: {.red}", words(16), words(3), ":::"}},
		"a line break stays": {[]string{long + `\`, "end"}, []string{words(16), words(4) + `\`, "end"}},
		"definitions stay apart": {[]string{"[a]: http://a.b/" + strings.Repeat("x", 90), "[b]: http://a.b"}, []string{"[a]: http://a.b/" + strings.Repeat("x", 90), "[b]: http://a.b"}},
	} {
		if got := strings.Split(narrow(strings.Join(c.in, "\n")), "\n"); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: got %q\nwant %q", name, got, c.want)
		}
	}
}
