package main

import (
	"regexp"
	"strings"
)

// The reply rule in docs/rules/experimental.md: no line over 80 characters.
const limit = 80

var (
	// a quote's "> " marks and the indent, kept in front of every wrapped line
	lead = regexp.MustCompile(`^(?:\s*>)*\s*`)
	// a list, definition or footnote marker; the lines wrapped under it are
	// indented by its width
	item = regexp.MustCompile(`^(?:[-*+:]|\d+[.)]|\(@[\w-]*\)|[A-Za-z#][.)]|\[\^[^\]\s]+\]:)\s+(?:\[[ xX]\]\s+)?`)
	// a word, with a code span, math, a citation or a link kept whole inside it
	word = regexp.MustCompile("(?:`[^`]*`|\\$[^\\s$][^$]*\\$|\\[@[^\\]]+\\]|\\[[^\\]]*\\]\\([^)]*\\)|\\S)+")
)

// wrapLine breaks one line of prose at spaces so each piece is at most room
// columns. A table row and a heading must stay one line, so they are left
// alone; so is a word longer than the room there is.
func wrapLine(line string, room int) []string {
	if cols(line) <= room {
		return []string{line}
	}
	first := lead.FindString(line)
	rest := line[len(first):]
	if strings.HasPrefix(rest, "|") || strings.HasPrefix(rest, "#") {
		return []string{line}
	}
	marker := item.FindString(rest)
	next := first + strings.Repeat(" ", cols(marker))
	var out []string
	current, empty := first+marker, true
	for _, w := range word.FindAllString(rest[len(marker):], -1) {
		switch {
		case empty:
			current += w
		case cols(current)+1+cols(w) <= room:
			current += " " + w
		default:
			out = append(out, current)
			current = next + w
		}
		empty = false
	}
	return append(out, current)
}

// narrow wraps each paragraph of lifted text that is wider than the bars
// around it leave room for: panache knows no bars, and may not be there.
func narrow(text string) string {
	return eachParagraph(text, func(lines, open []string) []string {
		room, wide := roomIn(open), false
		for _, line := range lines {
			wide = wide || cols(line) > room
		}
		if !wide {
			return lines
		}
		var out []string
		joined := lines[0]
		for _, line := range lines[1:] {
			if strings.HasSuffix(joined, `\`) || strings.HasSuffix(joined, "  ") { // a line break that stays
				out = append(out, wrapLine(joined, room)...)
				joined = line
				continue
			}
			joined += " " + strings.TrimSpace(line)
		}
		return append(out, wrapLine(joined, room)...)
	})
}
