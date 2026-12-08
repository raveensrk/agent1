package main

import (
	"regexp"
	"strings"
	"unicode/utf8"
)

// The reply rule in docs/rules/experimental.md: no line over 80 characters.
const limit = 80

var (
	// a quote's "> " marks and the indent, kept in front of every wrapped line
	lead = regexp.MustCompile(`^(?:\s*>)*\s*`)
	// a list marker; the lines wrapped under it are indented by its width
	item = regexp.MustCompile(`^(?:[-*+]|\d+[.)]|\(@[\w-]*\)|[A-Za-z#][.)])\s+(?:\[[ xX]\]\s+)?`)
	// a word, with a code span or a link kept whole inside it
	word = regexp.MustCompile("(?:`[^`]*`|\\[[^\\]]*\\]\\([^)]*\\)|\\S)+")
)

// wrapLine breaks one line of prose at spaces so each piece is at most limit
// characters. A table row and a heading must stay one line, so they are left
// alone; so is a word longer than the room there is.
func wrapLine(line string) []string {
	if utf8.RuneCountInString(line) <= limit {
		return []string{line}
	}
	first := lead.FindString(line)
	rest := line[len(first):]
	if strings.HasPrefix(rest, "|") || strings.HasPrefix(rest, "#") {
		return []string{line}
	}
	marker := item.FindString(rest)
	next := first + strings.Repeat(" ", utf8.RuneCountInString(marker))
	var out []string
	current, empty := first+marker, true
	for _, w := range word.FindAllString(rest[len(marker):], -1) {
		switch {
		case empty:
			current += w
		case utf8.RuneCountInString(current)+1+utf8.RuneCountInString(w) <= limit:
			current += " " + w
		default:
			out = append(out, current)
			current = next + w
		}
		empty = false
	}
	return append(out, current)
}

// wrap applies wrapLine to lines that came after the open lines. Text inside
// a code or math block is shown as it is, and a line that opens or closes a
// block is left alone.
func wrap(lines []string, open []string) []string {
	var out []string
	for _, line := range lines {
		top := ""
		if len(open) > 0 {
			top = strings.TrimSpace(open[len(open)-1])
		}
		after := stillOpen([]string{line}, open)
		raw := top == "$$" || strings.HasPrefix(top, "`") || strings.HasPrefix(top, "~")
		if raw || len(after) != len(open) {
			out = append(out, line)
		} else {
			out = append(out, wrapLine(line)...)
		}
		open = after
	}
	return out
}
