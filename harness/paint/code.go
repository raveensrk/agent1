package main

// Code blocks, kept as written. rumdl, panache and this program's own steps
// read a reply line by line and would edit a row of code that looks like a
// table, a quote or a list. sealCode hides each code block's text before any
// tool runs: every ASCII character becomes a private one no tool knows.
// restoreCells, or liftCode just before bat, turns them back.

import (
	"regexp"
	"strings"
)

const sealBase = 0xE100

func seal(text string) string {
	return strings.Map(func(r rune) rune {
		if r < 128 {
			return sealBase + r
		}
		return r
	}, text)
}

func unseal(text string) string {
	return strings.Map(func(r rune) rune {
		if r >= sealBase && r < sealBase+128 {
			return r - sealBase
		}
		return r
	}, text)
}

type codePart int

const (
	codeStart codePart = iota // the opening fence
	codeBody
	codeEnd // the closing fence
)

var (
	quoteLeads = regexp.MustCompile(`^(?:\s*> ?)*`)
	// a list item that starts with a code block: - ```sh
	itemFence = regexp.MustCompile("^(\\s*(?:[-*+]|\\d+[.)])\\s+)((?:```+|~~~+)[^`]*)$")
)

// eachCode applies change to each line of every fenced code block, in quotes
// too: the line's quote marks, its indent (the fence's, at most) and the rest.
// A block that its quote ends is given a closing fence.
func eachCode(text string, change func(quotes, indent, rest string, part codePart) string) string {
	var out []string
	var top, quotes, indent string // the open block's fence, and what is before it
	for _, line := range strings.Split(text, "\n") {
		if top != "" {
			rest, left := line, strings.Count(quotes, ">")
			for ; left > 0 && quoteLead.MatchString(rest); left-- {
				rest = rest[len(quoteLead.FindString(rest)):]
			}
			mark := line[:len(line)-len(rest)]
			m := fence.FindStringSubmatch(rest)
			switch {
			case left > 0: // the quote ended
				out = append(out, change(quotes, indent, top, codeEnd))
				top = ""
			case m != nil && strings.TrimSpace(rest) == m[1] && strings.HasPrefix(m[1], top):
				out = append(out, change(mark, rest[:strings.Index(rest, m[1])], m[1], codeEnd))
				top = ""
				continue
			default:
				k := 0
				for k < len(indent) && k < len(rest) && rest[k] == ' ' {
					k++
				}
				out = append(out, change(mark, rest[:k], rest[k:], codeBody))
				continue
			}
		}
		lead := quoteLeads.FindString(line)
		rest := line[len(lead):]
		if m := itemFence.FindStringSubmatch(rest); m != nil { // the fence goes on a line of its own
			out = append(out, lead+m[1])
			rest = strings.Repeat(" ", len(m[1])) + m[2]
		}
		if m := fence.FindStringSubmatch(rest); m != nil {
			top, quotes, indent = m[1], lead, rest[:strings.Index(rest, m[1])]
			out = append(out, change(quotes, indent, rest[len(indent):], codeStart))
			continue
		}
		out = append(out, line)
	}
	return strings.Join(out, "\n")
}

func sealCode(text string) string {
	return sealIndented(eachCode(text, func(quotes, indent, rest string, part codePart) string {
		if part == codeBody && !fence.MatchString(rest) { // a fence in code stays: the tools size the outer one by it
			rest = seal(rest)
		}
		return quotes + indent + rest
	}))
}

// listLike is a line whose indented lines are its own text, not code.
var listLike = regexp.MustCompile(`^(?:[-*+]|\(?[\w#@]+[.)]|\[\^[^\]]+\]:|:)\s`)

// sealIndented seals the code blocks written with 4 spaces and no fence.
func sealIndented(text string) string {
	text = inQuotes(text, func(quoted string, _ int, _ []string) string { return sealIndented(quoted) })
	list, starts := false, true // in a list; a code block may start here
	return outsideFences(text, func(line string) string {
		switch {
		case strings.TrimSpace(line) == "":
			starts = true
		case strings.HasPrefix(line, "    "):
			if starts && !list {
				return "    " + seal(line[4:])
			}
		default:
			list = listLike.MatchString(line) || list && (!starts || line[0] == ' ')
			starts = false
		}
		return line
	})
}

// quoteHeld ends the opening fence of a code block that liftCode took out of a
// quote, once for each level.
const quoteHeld = ""

// liftCode turns sealed code blocks back, and takes one in a quote out of it,
// for bat reads no code block there. colored draws the quote's bars.
func liftCode(text string) string {
	return eachCode(text, func(quotes, indent, rest string, part codePart) string {
		switch part {
		case codeStart:
			rest += strings.Repeat(quoteHeld, strings.Count(quotes, ">"))
		case codeBody:
			rest = unseal(rest)
		}
		return indent + rest
	})
}
