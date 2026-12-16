package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

const codeTable = "| Id   | Task                                               | Due    | Tag          |\n" +
	"| ---- | -------------------------------------------------- | ------ | ------------ |\n" +
	"| 7ny9 | Build the TUI redesign (priority B)                | 03 Dec | -            |\n" +
	"| ksrb | Refuse `--only` together with `--not-only` on edit | -      | bug          |\n" +
	"| 54gc | Test sync on atlas-1 and Volt, real machines       | -      | task_router  |\n" +
	"| 3s9y | Give the app's Focus view a Metro style            | -      | task_router  |\n"

// straight checks every line of a painted table is as wide as its box, with a
// border at each column the box's top has one.
func straight(t *testing.T, lines []string) {
	t.Helper()
	at := func(line, marks string) map[int]bool {
		found, n := map[int]bool{}, 0
		for _, r := range line {
			if strings.ContainsRune(marks, r) {
				found[n] = true
			}
			n += cols(string(r))
		}
		return found
	}
	top := at(lines[0], "┌┬┐")
	for _, line := range lines {
		if cols(line) != cols(lines[0]) {
			t.Errorf("row is %d columns, box is %d: %s", cols(line), cols(lines[0]), line)
		}
		here := at(line, "│┌┬┐├┼┤└┴┘╞╪╡")
		for n := range top {
			if !here[n] {
				t.Errorf("no border at column %d: %s", n, line)
			}
		}
		if cols(line) > limit {
			t.Errorf("row is %d columns, over the limit: %s", cols(line), line)
		}
	}
}

// TestGridKeepsShortColumnsWhole checks a short cell such as a date is not
// split over two lines when a wide table is redrawn.
func TestGridKeepsShortColumnsWhole(t *testing.T) {
	got, _ := format(codeTable)
	t.Log("\n" + got)
	if !strings.Contains(got, "03 Dec") {
		t.Errorf("03 Dec wrapped:\n%s", got)
	}
}

// TestGridWithManyMediumColumns checks a wide table of short and medium
// columns, near the 15 cutoff, still fits the limit with its short cells whole.
func TestGridWithManyMediumColumns(t *testing.T) {
	in := "| Alpha one two | Beta three fo | Gamma five si | Delta seven eight nine | Epsilon ten eleven twe |\n" +
		"| --- | --- | --- | --- | --- |\n" +
		"| short cell 14 | short cell 13 | short cell 12 | a medium cell of twenty | another medium cell here |\n"
	got, _ := format(in)
	t.Log("\n" + got)
	if w := widest(strings.Split(got, "\n")); w > limit-4 {
		t.Errorf("table is %d wide, want at most %d", w, limit-4)
	}
	for _, cell := range []string{"short cell 14", "short cell 13", "short cell 12"} {
		if !strings.Contains(got, cell) {
			t.Errorf("%q wrapped", cell)
		}
	}
}

const narrowTable = "| ID     | Pri | Due        | Tags                 |\n" +
	"| ------ | --- | ---------- | -------------------- |\n" +
	"| `r1wb` | C   | 2026-12-03 | web, raveenkumar_com |\n"

// paintedTable runs a table through the whole pipeline, painted by bat in a
// sandbox home, and returns the lines a user sees: colors taken out, and the
// backslashes escape adds dropped, as Claude Code's renderer drops them, with the hair space after a
// URL.
func paintedTable(t *testing.T, in string) []string {
	if _, err := exec.LookPath("bat"); err != nil {
		t.Skip("bat not found")
	}
	t.Setenv("HOME", t.TempDir())
	text, _ := process(in)
	out := ansi.ReplaceAllString(colored(text), "")
	out = regexp.MustCompile(`\\(.)`).ReplaceAllString(out, "$1")
	out = strings.ReplaceAll(out, "\u200a", "")
	t.Log("\n" + out)
	return strings.Split(strings.TrimRight(out, "\n"), "\n")
}

// TestPaintedTablesHideMarkers checks a narrow and a wide table come out of
// the painter with no ** or backticks on screen, and one set of borders at
// the same columns on every line.
func TestPaintedTablesHideMarkers(t *testing.T) {
	for name, in := range map[string]string{"narrow": narrowTable, "wide": codeTable} {
		t.Run(name, func(t *testing.T) {
			lines := paintedTable(t, in)
			straight(t, lines)
			for _, line := range lines {
				if strings.ContainsAny(line, "*`|") {
					t.Errorf("marker or pipe on screen: %s", line)
				}
			}
		})
	}
}

// TestUnpaintedReplyIsRaw checks a bat that fails, such as one whose cache
// an older bat built, leaves the reply as written, not half rendered.
func TestUnpaintedReplyIsRaw(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "bat"), []byte("#!/bin/sh\nexit 1\n"), 0o755)
	t.Setenv("PATH", dir+":/usr/bin:/bin")
	t.Setenv("HOME", t.TempDir())
	if got := colored(narrowTable); got != narrowTable {
		t.Errorf("got\n%s\nwant the table as written", got)
	}
}

// A table's box is as wide as the text it shows: span markup is not counted.
func widest(lines []string) int {
	most := 0
	for _, line := range lines {
		most = max(most, cols(spanText(line)))
	}
	return most
}

func TestTableSizedBySpanText(t *testing.T) {
	for _, in := range []string{
		"| [g [r]{.red} g]{.green} |\n|---|\n| x |",
		"| [cell long text here]{.red} | x |\n|---|---|\n| a | b |",
		"| [**ok**]{.success} | 漢字 |\n|---|---|\n| a | b |",
	} {
		straight(t, paintedTable(t, in))
	}
	if w := widest([]string{"| [cell long text here]{.red} |"}); w != 23 {
		t.Errorf("widest counts span markup: %d", w)
	}
}

// TestTableBordersStraight checks a row keeps the box's width whatever its
// cells hold: markers that are text, in code or not, and markup that is drawn
// shorter than it is written.
func TestTableBordersStraight(t *testing.T) {
	long := "| `rm -f ~/tmp/*.txt` and a cell long enough to make pandoc redraw the whole table as a grid | `a == b` |\n"
	for name, in := range map[string]string{
		"wildcard": "| Command | Result |\n| --- | --- |\n" +
			"| `trash ~/tmp/sample.*` | Blocked |\n| `rm -f ~/tmp/*.txt` | Blocked |\n" +
			"| `trash ~/tmp/sample.Ab12` | Allowed |\n| `rm -f ~/tmp/run1/*.png` | Allowed |\n",
		"other markers": "| A | B |\n| --- | --- |\n| `__init__` | `a == b` |\n| `~~x~~` | **bold** `**` |\n",
		"plain text":    "| A | B |\n| --- | --- |\n| 3 * 4 | a == b |\n| snake__x | *it* and **bold `*` more** |\n| a \\* b \\_ c | `a\\*b` |\n",
		"stars":         "| A | B |\n| --- | --- |\n| 2*3*4 | a ** b ** c |\n",
		"lone backtick": "| A | B |\n| --- | --- |\n| one ` tick | x |\n",
		"double ticks":  "| A | B |\n| --- | --- |\n| ``a`b`` | `` `x` `` |\n",
		"scripts":       "| A | B |\n| --- | --- |\n| x^2^ H~2~O | $a^2$ |\n",
		"link":          "| A | B |\n| --- | --- |\n| [link](http://a.b) | <http://a.b> |\n",
		"pipes":         "| A | B |\n| --- | --- |\n| `a | b` | c \\| d |\n| e | f |\n",
		"grid pipes":    "| A | B |\n| --- | --- |\n| `a | b` | a cell long enough to make pandoc redraw the whole table as a grid, with \\| in it |\n",
		"wide glyphs":   "| A | 漢字 |\n| --- | --- |\n| ✅ ok | [漢](http://a.b) |\n",
		"grid":          "| Command | Test |\n| --- | --- |\n" + long + "| `ls *` | plain |\n",
	} {
		t.Run(name, func(t *testing.T) {
			straight(t, paintedTable(t, in))
		})
	}
}

// TestGridBoldWraps checks bold that wraps inside a cell is bold on each of its
// lines, with no ** on screen.
func TestGridBoldWraps(t *testing.T) {
	in := "| A | B |\n| --- | --- |\n| one | some words **and a bold part long enough to wrap over two whole lines of the cell, ends** here |\n"
	lines := paintedTable(t, in)
	straight(t, lines)
	if all := strings.Join(lines, "\n"); strings.Contains(all, "*") {
		t.Errorf("marker on screen:\n%s", all)
	}
	text, _ := process(in)
	out := colored(text)
	for _, part := range []string{"and a bold part", "ends"} {
		if !regexp.MustCompile(`\x1b\[1;[0-9;]*m[^\x1b]*` + part).MatchString(out) {
			t.Errorf("%q is not bold: %q", part, out)
		}
	}
}

// cellsShown reads a painted table back: each row's cells, the lines of a
// wrapped cell joined by a space. bar is what the div around it draws.
func cellsShown(lines []string, bar string) string {
	var rows []string
	var row []string
	for _, line := range lines {
		line = strings.TrimPrefix(line, bar)
		if !strings.HasPrefix(line, "│") {
			if row != nil {
				rows = append(rows, strings.Join(row, " ¦ "))
			}
			row = nil
			continue
		}
		cells := strings.Split(strings.Trim(line, "│"), "│")
		if row == nil {
			row = make([]string, len(cells))
		}
		for k, c := range cells {
			row[k] = strings.TrimSpace(row[k] + " " + strings.TrimSpace(c))
		}
	}
	return strings.Join(rows, "\n")
}

// TestTableTextInOwnCell checks every cell's text lands whole in its own
// column, in a box of at most 80 columns.
func TestTableTextInOwnCell(t *testing.T) {
	const top = "| A | B |\n| --- | --- |\n"
	const filler = "filler words that go on and on so pandoc must draw this whole table as a grid with wrapped cells"
	const red = "a red part long enough to wrap over two whole lines of the cell and on, ends"
	for name, c := range map[string]struct{ in, bar, want string }{
		"escaped pipe in a grid": {top + "| a \\| b | one |\n| " + filler + " | two |\n", "", "a | b ¦ one\n" + filler + " ¦ two"},
		"code pipe in a grid":    {top + "| `a | b` | one |\n| " + filler + " | two |\n", "", "a | b ¦ one\n" + filler + " ¦ two"},
		"dollars":                {top + "| $5 | 6$ |\n", "", "$5 ¦ 6$"},
		"dollars in a grid":      {top + "| $5 | 6$ |\n| " + filler + " | two |\n", "", "$5 ¦ 6$\n" + filler + " ¦ two"},
		"backticks":              {top + "| one ` tick | ``a`b`` |\n", "", "one ` tick ¦ a`b"},
		"stars":                  {top + "| 2 *3 | 4* 5 |\n", "", "2 *3 ¦ 4* 5"},
		"empty cell":             {top + "| `a | b` |  |\n", "", "a | b ¦"},
		"wrapped color":          {top + "| one | some words [" + red + "]{.red} here |\n", "", "one ¦ some words " + red + " here"},
		"div":                    {"::: {.warning}\n" + top + "| `x` | 漢字 |\n:::\n", "│ ", "x ¦ 漢字"},
		"grid in a div":          {"::: {.warning}\n" + top + "| " + filler + " | two |\n:::\n", "│ ", filler + " ¦ two"},
		"quote":                  {"> " + strings.ReplaceAll(top, "\n", "\n> ") + "| `a*` | 1 |\n", "│ ", "a* ¦ 1"},
		"grid in a nested quote": {"> > " + strings.ReplaceAll(top, "\n", "\n> > ") + "| " + filler + " | two |\n", "│ │ ", filler + " ¦ two"},
		"pipe escaped in code":   {top + "| `ls \\| wc` | `a\\.b` `x\\*y` |\n", "", `ls | wc ¦ a\.b x\*y`},
		"reference link": {top + "| [m][r] | short |\n\n[r]: http://example.com/a/b/c/d\n", "", "m (http://example.com/a/b/c/d) ¦ short"},
		"long path":      {top + "| `/home/demo/" + strings.Repeat("long/", 20) + "end` | two |\n", "", ""},
		"long word":      {top + "| [" + strings.Repeat("long", 25) + "]{.red} | **" + strings.Repeat("word", 20) + "** |\n", "", ""},
		"many columns":   {"| Alpha | Bravo | Charlie | Delta | Echo | Foxtrot | Golf | Hotel | India | Juliet |\n|---|---|---|---|---|---|---|---|---|---|\n| alphabet | bravo one | configuration | d | e | foxtrot | golfing | h | indian | jul |\n", "", ""},
	} {
		t.Run(name, func(t *testing.T) {
			lines := paintedTable(t, c.in)
			straight(t, lines)
			if c.want == "" { // broken inside a word: only the text in order counts
				clean := regexp.MustCompile("[^a-z/]")
				for k, cell := range strings.Split(strings.Split(c.in, "\n")[2], " | ") {
					rows := strings.Split(cellsShown(lines, c.bar), "\n")
					got := strings.Split(rows[1], " ¦ ")[k]
					if want := strings.TrimSuffix(clean.ReplaceAllString(cell, ""), "red"); clean.ReplaceAllString(got, "") != want {
						t.Errorf("cell %q, want %q", got, want)
					}
				}
				return
			}
			if got := cellsShown(lines, c.bar); strings.TrimSpace(got) != strings.TrimSpace("A ¦ B\n"+c.want) {
				t.Errorf("cells\n%s\nwant\n%s", got, c.want)
			}
		})
	}
}

// TestQuoteAroundTable checks the text of a quote keeps its bar before and
// after a table, and a table in a code block in a quote stays as written.
func TestQuoteAroundTable(t *testing.T) {
	lines := paintedTable(t, "> Before.\n>\n> | A | B |\n> | --- | --- |\n> | a | 1 |\n>\n> After.\n\nRun `ls \\| wc`.\n")
	straight(t, lines[2:7])
	if lines[0] != "│ Before." || lines[8] != "│ After." || lines[10] != `Run ls \| wc.` {
		t.Errorf("text around the table: %q", lines)
	}
	in := "> ```text\n> | a | $5 |\n> | --- | --- |\n> | b \\| c | 6$ |\n> ```"
	if got := markTables(holdCells(in)); got != in {
		t.Errorf("code block changed:\n%s", got)
	}
}

// TestTableURLNotes checks a URL too long for its column goes whole under the
// table, with its number in the cell, in a quote and a div too, and that the
// notes of the reply count on.
func TestTableURLNotes(t *testing.T) {
	url := "http://example.com/a/rather/long/path_x_y/to/make/it/wide/(indeed)/yes"
	table := "| A | B |\n| --- | --- |\n| [the manual](" + url + ") | filler words that go on and on |\n| " + url + "2 | x[^1] |\n"
	for bar, in := range map[string]string{
		"":   table + "\nAfter.\n\n[^1]: Mine.\n",
		"│ ": "> " + strings.ReplaceAll(strings.TrimSpace(table), "\n", "\n> ") + "\n\n[^1]: Mine.\n",
	} {
		out := paintedTable(t, in)
		box := 0
		for !strings.HasPrefix(out[box], bar+"└") {
			box++
		}
		straight(t, out[:box+1])
		if out[box+1] != bar+"¹ "+url || out[box+2] != bar+"² "+url+"2" {
			t.Errorf("notes under the table: %q", out[box+1:])
		}
		all := strings.Join(out, "\n")
		for _, want := range []string{"the manual¹", "…²", "x³", "\n³ Mine."} {
			if !strings.Contains(all, want) {
				t.Errorf("%q is missing", want)
			}
		}
	}
}

// TestCodeBlockAsWritten checks every line of a code block is shown as it was
// written, behind its bar, at the top, in quotes, a div and a list.
func TestCodeBlockAsWritten(t *testing.T) {
	code := []string{"> | a | b |", "> |---|---|", "> hello", "| `a*`|b | $5 |", "| --- | --- | --- |", "* li", "1) x", "#. y",
		"# head  ", "#head", "", "", "::: {.note}", ":::", "$x^2$ \\* \\\\ a\\|b", "[x]{.red} [a][b] ~~s~~", "\ttab  ", "$$", "A. one", "---", "==="}
	paintedTable(t, "x") // skips without bat, sets a sandbox home
	for _, c := range []struct{ name, before, lead, after, bar string }{
		{"top", "```text\n", "", "```\n", "┃ "},
		{"tildes", "~~~~\n", "", "~~~~\n", "┃ "},
		{"quote", "> ```text\n", "> ", "> ```\n", "│ ┃ "},
		{"nested quote", "> > ```text\n", "> > ", "> > ```\n", "│ │ ┃ "},
		{"quote in a div", "::: {.note}\n> ```text\n", "> ", "> ```\n:::\n", "│ │ ┃ "},
		{"div", "::: {.note}\n```text\n", "", "```\n:::\n", "│ ┃ "},
		{"list item", "- ```text\n", "  ", "  ```\n", "┃   "},
	} {
		lines := append([]string{}, code...)
		if c.name == "tildes" {
			lines = append(lines, "```", "> | a |", "```")
		}
		text, _ := process("Before.\n\n" + c.before + c.lead + strings.Join(lines, "\n"+c.lead) + "\n" + c.after + "\nAfter **it**.\n")
		got := regexp.MustCompile(`\\([\\`+"`"+`*_#>|~\[\]<])`).ReplaceAllString(ansi.ReplaceAllString(colored(text), ""), "$1")
		got = strings.ReplaceAll(got, "┃ \n", c.bar[strings.Index(c.bar, "┃"):]+"\n") // a blank line has no indent
		if want := c.bar + strings.Join(lines, "\n"+c.bar) + "\n"; !strings.Contains(got, want) {
			t.Errorf("%s: got\n%s\nwant\n%s", c.name, got, want)
		}
		if strings.Contains(got, "```text") || !strings.HasSuffix(strings.TrimSpace(got), "\nAfter it.") {
			t.Errorf("%s: around the code:\n%s", c.name, got)
		}
	}
}

// TestGridColorWraps checks a color span that wraps inside a cell colors each
// of its lines.
func TestGridColorWraps(t *testing.T) {
	in := "| A | B |\n| --- | --- |\n| one | some words [a red part long enough to wrap over two whole lines of the cell and on, ends]{.red} here |\n"
	paintedTable(t, in) // skips without bat, sets a sandbox home
	text, _ := process(in)
	out := colored(text)
	for _, part := range []string{"a red part", "ends"} {
		if !regexp.MustCompile(`\x1b\[38;2;255;95;95m[^\x1b]*` + part).MatchString(out) {
			t.Errorf("%q is not red: %q", part, out)
		}
	}
}

// TestGridStarInWord checks the stars of 2*3 and 4*5, on two lines of a cell,
// are not closed and opened again as emphasis.
func TestGridStarInWord(t *testing.T) {
	lines := paintedTable(t, "| A | B |\n| --- | --- |\n| area | it is 2*3 and then some words long enough to wrap over two whole lines of the cell 4*5 here |\n")
	straight(t, lines)
	if n := strings.Count(strings.Join(lines, ""), "*"); n != 2 {
		t.Errorf("%d stars shown, want 2", n)
	}
}

// TestCodeKeepsBackslash checks inline code shows its backslash, in a line and
// in a table, while an escaped marker in plain text loses its own.
func TestCodeKeepsBackslash(t *testing.T) {
	for _, in := range []string{"Run `rg 'a\\.b'` on 3 \\* 4.\n", "| A |\n| --- |\n| `rg 'a\\.b'` on 3 \\* 4. |\n"} {
		paintedTable(t, in) // skips without bat, sets a sandbox home
		text, _ := process(in)
		out := ansi.ReplaceAllString(colored(text), "")
		// the escape pass doubles a shown backslash for Claude Code's renderer
		if !strings.Contains(out, `a\\`) || strings.Contains(out, `3 \\`) {
			t.Errorf("%q painted as %q", in, out)
		}
	}
}
