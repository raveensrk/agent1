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
		if got := wrapLine(c.in); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s:\n got %q\nwant %q", c.name, got, c.want)
		}
	}
	for _, piece := range wrapLine("1. " + strings.Repeat("a bb ccc dddd ", 40)) {
		if n := utf8.RuneCountInString(piece); n > limit {
			t.Errorf("piece is %d characters: %q", n, piece)
		}
	}
}

func TestWrapLeavesBlocksAlone(t *testing.T) {
	long := words(20)
	got := wrap([]string{long, "```text", long, "```", long}, nil)
	want := []string{words(16), words(4), "```text", long, "```", words(16), words(4)}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %q\nwant %q", got, want)
	}
	// a block opened in an earlier call is still open here
	if got := wrap([]string{long, "```", long}, []string{"```sh"}); !reflect.DeepEqual(got, []string{long, "```", words(16), words(4)}) {
		t.Errorf("open block: got %q", got)
	}
	// inside a div, prose is still prose
	if got := wrap([]string{"::: {.note}", long, ":::"}, nil); len(got) != 4 {
		t.Errorf("div: got %q", got)
	}
}
