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

var (
	// listLike is a line whose indented lines are its own text, not code.
	listLike  = regexp.MustCompile(`^(?:[-*+]|\(?[\w#@]+[.)]|:)\s`)
	noteStart = regexp.MustCompile(`^\[\^[^\]]+\]:\s`)
)

// sealIndented seals the code blocks written with 4 spaces and no fence.
func sealIndented(text string) string {
	type place struct {
		list   bool   // in a list
		margin string // of the text: a note's lines stand 4 spaces in
	}
	var in place
	starts := true     // a code block may start here
	var around []place // of each open quote
	return outsideFences(text, func(line string) string {
		rest, inside := strings.CutPrefix(line, in.margin)
		bare := strings.TrimSpace(line)
		if noteStart.MatchString(line) {
			in, starts = place{margin: "    "}, false
			return line
		}
		if !inside && starts && bare != "" {
			in = place{}
		}
		inList := listLike.MatchString(rest) || in.list && (!starts || strings.HasPrefix(rest, " "))
		switch {
		case bare == "":
			starts = true
		case bare == quoteOpen:
			in.list = inList
			around = append(around, in)
			in, starts = place{}, true
		case bare == quoteEnd:
			in, starts = around[len(around)-1], false
			around = around[:len(around)-1]
		case strings.HasPrefix(rest, "    "):
			if starts && !in.list {
				return line[:len(line)-len(rest)] + "    " + seal(rest[4:])
			}
		default:
			in.list, starts = inList, false
		}
		return line
	})
}

// bareCode turns sealed code blocks back, without the indent of their fence:
// bars draws it.
func bareCode(text string) string {
	return eachCode(text, func(_, rest string) string { return unseal(rest) })
}
