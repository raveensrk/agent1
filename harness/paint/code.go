package main

// Code blocks, kept as written. rumdl, panache and this program's own steps
// read a reply line by line and would edit a row of code that looks like a
// table, a quote or a list. sealCode hides each code block's text before any
// tool runs: every ASCII character becomes a private one no tool knows.
// unseal, at the end or just before bat, turns them back.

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

func unseal(text string) string { return strings.Map(unsealed, text) }

func unsealed(r rune) rune {
	if r >= sealBase && r < sealBase+128 {
		return r - sealBase
	}
	return r
}

// ours are the private characters this program gives a meaning: a reply that
// holds one, such as an icon of a patched font, shows a replacement sign.
var ours = regexp.MustCompile(`[\x{E000}-\x{E020}\x{E100}-\x{E17F}\x{100000}-\x{10FFFF}]`)

// eachCode applies change to each line inside a fenced code block: its indent,
// the fence's at most, and the rest.
func eachCode(text string, change func(indent, rest string) string) string {
	lines := strings.Split(text, "\n")
	var top, indent string // the open block's fence
	for i, line := range lines {
		m := fence.FindStringSubmatch(line)
		switch {
		case top == "" && m != nil:
			top, indent = m[1], indentOf(line)
		case top == "":
		case m != nil && strings.TrimSpace(line) == m[1] && strings.HasPrefix(m[1], top):
			top = ""
		default:
			k := 0
			for k < len(indent) && k < len(line) && line[k] == ' ' {
				k++
			}
			lines[i] = change(line[:k], line[k:])
		}
	}
	return strings.Join(lines, "\n")
}

// sealCode seals the code blocks of text, and lifts its quotes to find theirs.
func sealCode(text string) string {
	text = ours.ReplaceAllString(text, "\uFFFD")
	text = liftQuotes(sealIndented(text))
	return sealIndented(eachCode(text, func(indent, rest string) string {
		if !fence.MatchString(rest) { // a fence in code stays: the tools size the outer one by it
			rest = seal(rest)
		}
		return indent + rest
	}))
}

// listLike is a line whose indented lines are its own text, not code.
var listLike = regexp.MustCompile(`^(?:[-*+]|\(?[\w#@]+[.)]|\[\^[^\]]+\]:|:)\s`)

// sealIndented seals the code blocks written with 4 spaces and no fence.
func sealIndented(text string) string {
	list, starts := false, true // in a list; a code block may start here
	var around []bool           // list, outside each open quote
	return outsideFences(text, func(line string) string {
		inList := listLike.MatchString(line) || list && (!starts || strings.HasPrefix(line, " "))
		switch {
		case strings.TrimSpace(line) == "":
			starts = true
		case strings.TrimSpace(line) == quoteOpen:
			around = append(around, inList)
			list, starts = false, true
		case strings.TrimSpace(line) == quoteEnd:
			list, starts = around[len(around)-1], false
			around = around[:len(around)-1]
		case strings.HasPrefix(line, "    "):
			if starts && !list {
				return "    " + seal(line[4:])
			}
		default:
			list, starts = inList, false
		}
		return line
	})
}

// bareCode turns sealed code blocks back, without the indent of their fence:
// bars draws it.
func bareCode(text string) string {
	return eachCode(text, func(_, rest string) string { return unseal(rest) })
}
