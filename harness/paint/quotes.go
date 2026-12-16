package main

// Blockquotes. Every step here, and bat, reads a reply line by line and knows
// markup by how its line starts, so a > in front hides it. liftQuotes writes
// each quote as a div of its own instead: its text stands at the margin, is
// read as any other text is, and bars draws the quote's bar in front at the
// end. lowerQuotes writes the > again, for rumdl, panache and the reply itself.

import (
	"regexp"
	"strings"
)

// The fences of a lifted quote. A ::: in its text never closes it.
const (
	quoteOpen = "::: "
	quoteEnd  = ":::"
)

const itemMark = `(?:[-*+]|\d+[.)]|[A-Z#][.)])`

var (
	quoteLead  = regexp.MustCompile(`^(\s*)> ?`)
	quoteLeads = regexp.MustCompile(`^(?:\s*> ?)*`)
	// a list item that starts with a code block or a quote: - ```sh
	itemBlock = regexp.MustCompile("^(\\s*" + itemMark + "\\s+)((?:```+|~~~+)[^`]*|>.*)$")
	noteBlock = regexp.MustCompile("^(\\s*\\[\\^[^\\]\\s]+\\]:\\s+)((?:```+|~~~+)[^`]*|>.*)$")
	loneItem  = regexp.MustCompile(`^(?:\s*> ?)*\s*` + itemMark + `\s*$`)
)

func indentOf(line string) string { return line[:len(line)-len(strings.TrimLeft(line, " \t"))] }

// splitItem puts the block a list item or a note starts with on its own line.
func splitItem(line string) (marker, block string) {
	if m := itemBlock.FindStringSubmatch(line); m != nil {
		return m[1], strings.Repeat(" ", len(m[1])) + m[2]
	}
	if m := noteBlock.FindStringSubmatch(line); m != nil {
		return m[1], indentOf(line) + "    " + m[2]
	}
	return "", line
}

func liftQuotes(text string) string { return lift(text, false) }

// lift lifts the quotes of text. Code or math still open where its quote ends
// is closed there. To be drawn, a div is too, and a quote starts and ends with
// text: the tools leave blank lines around a code block.
func lift(text string, drawn bool) string {
	lines := strings.Split(text, "\n")
	var out, open []string
	for i := 0; i < len(lines); {
		var quoted []string
		j := i
		if !codeOpen(open) {
			if marker, block := splitItem(lines[i]); marker != "" {
				out = append(out, marker)
				lines[i] = block
			}
			for ; j < len(lines) && quoteLead.MatchString(lines[j]); j++ {
				quoted = append(quoted, lines[j][len(quoteLead.FindString(lines[j])):])
			}
		}
		if j == i {
			open = stillOpen(lines[i:i+1], open)
			out = append(out, lines[i])
			i++
			continue
		}
		for drawn && len(quoted) > 1 && strings.TrimSpace(quoted[0]) == "" {
			quoted = quoted[1:]
		}
		for drawn && len(quoted) > 1 && strings.TrimSpace(quoted[len(quoted)-1]) == "" {
			quoted = quoted[:len(quoted)-1]
		}
		indent, inner := indentOf(lines[i]), lift(strings.Join(quoted, "\n"), drawn)
		out = append(out, indent+quoteOpen, inner)
		left := stillOpen(strings.Split(inner, "\n"), nil)
		for k := len(left) - 1; k >= 0; k-- {
			end := strings.TrimSpace(left[k])
			if m := fence.FindStringSubmatch(end); m != nil {
				end = m[1]
			} else if end != "$$" {
				if !drawn {
					continue
				}
				end = ":::"
			}
			out = append(out, indentOf(left[k])+end)
		}
		out = append(out, indent+quoteEnd)
		i = j
	}
	return strings.Join(out, "\n")
}

func lowerQuotes(text string) string {
	var out []string
	var marks []string // of the open quotes, outermost first
	for _, line := range strings.Split(text, "\n") {
		switch strings.TrimSpace(line) {
		case quoteOpen:
			marks = append(marks, indentOf(line)+"> ")
			continue
		case quoteEnd:
			marks = marks[:len(marks)-1]
			continue
		}
		if len(marks) > 0 {
			line = strings.Join(marks, "") + line
			line = strings.TrimSuffix(line, " ")
		}
		out = append(out, line)
	}
	return strings.Join(out, "\n")
}

// joinItems puts the block a list item starts with back on the item's line.
// The tools get it on its own: rumdl reads code after a marker as never closed.
func joinItems(text string) string {
	var out []string
	for _, line := range strings.Split(text, "\n") {
		if k := len(out) - 1; k >= 0 && loneItem.MatchString(out[k]) {
			marker := strings.TrimRight(out[k], " ")
			quotes := quoteLeads.FindString(marker)
			block := strings.TrimLeft(strings.TrimPrefix(line, quotes), " ")
			if strings.HasPrefix(line, quotes) && len(line)-len(block) > len(marker) && (fence.MatchString(block) || strings.HasPrefix(block, ">")) {
				out[k] = marker + line[len(marker):]
				continue
			}
		}
		out = append(out, line)
	}
	return strings.Join(out, "\n")
}
