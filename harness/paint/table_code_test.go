package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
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

// paintHome is a sandbox home the tests share, so bat's cache is built once.
var paintHome = sync.OnceValue(func() string {
	dir, _ := os.MkdirTemp("", "paint")
	return dir
})

func TestMain(m *testing.M) {
	code := m.Run()
	os.RemoveAll(paintHome())
	os.Exit(code)
}

// paintedTable runs a table through the whole pipeline, painted by bat in a
// sandbox home, and returns the lines a user sees: colors taken out, and the
// backslashes escape adds dropped, as Claude Code's renderer drops them, with the hair space after a
// URL.
func paintedTable(t *testing.T, in string) []string {
	if _, err := exec.LookPath("bat"); err != nil {
		t.Skip("bat not found")
	}
	t.Setenv("HOME", paintHome())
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
		"dollars":                {top + "| $5 | $6 |\n", "", "$5 ¦ $6"},
		"dollars in a grid":      {top + "| $5 | $6 |\n| " + filler + " | two |\n", "", "$5 ¦ $6\n" + filler + " ¦ two"},
		"backticks":              {top + "| one ` tick | ``a`b`` |\n", "", "one ` tick ¦ a`b"},
		"dollar after":           {top + "| $5 | 6$ |\n", "", "$5 ¦ 6$"},
		"code pipe, narrow":      {top + "| `a | b` | one |\n", "", "a | b ¦ one"},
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

// inBars is the lines of text with a quote's bar in front.
func inBars(lines []string) string {
	return "│ " + strings.Join(lines, "\n│ ")
}

// TestQuoteDrawsMarkup checks every kind of block looks in a quote, a nested
// one and one in a div as it does outside, behind the bars.
func TestQuoteDrawsMarkup(t *testing.T) {
	for name, in := range map[string]string{
		"heading":    "# Top\n\n## Two *it*\n\nText.",
		"lists":      "- one\n- two\n    - three\n\nText.\n\n1. a\n2. b\n\nText.\n\nA.  c\n    - d",
		"tasks":      "- [ ] todo\n- [x] done",
		"div":        "::: {.warning}\nCareful.\n\n- one\n:::\n\nAfter.",
		"math":       "$$\nE = mc^2\n$$",
		"rule":       "Above.\n\n---\n\nBelow.",
		"rule first": "---\n\nBelow.",
		"definition": "Term\n:   Meaning.",
		"code":       "```sh\nls\n\n  > x | y\n```",
		"table":      "| A | B |\n| --- | --: |\n| `a\\|b` | 1 |",
		"item code":  "- ```sh\n  ls\n  ```\n- two",
	} {
		t.Run(name, func(t *testing.T) {
			plain := paintedTable(t, in)
			quote := "> " + strings.ReplaceAll(in, "\n", "\n> ")
			if got, want := strings.Join(paintedTable(t, quote), "\n"), inBars(plain); got != want {
				t.Errorf("got\n%s\nwant\n%s", got, want)
			}
			nested := "> " + strings.ReplaceAll(quote, "\n", "\n> ")
			if got, want := strings.Join(paintedTable(t, nested), "\n"), inBars(strings.Split(inBars(plain), "\n")); got != want {
				t.Errorf("nested: got\n%s\nwant\n%s", got, want)
			}
			if got, want := strings.Join(paintedTable(t, "::: {.note}\n"+quote+"\n:::"), "\n"), inBars(strings.Split(inBars(plain), "\n")); got != want {
				t.Errorf("in a div: got\n%s\nwant\n%s", got, want)
			}
		})
	}
}

// TestBarsWithinLimit checks long text behind bars, and a long heading, wrap
// within the limit.
func TestBarsWithinLimit(t *testing.T) {
	for _, in := range []string{
		"> ::: {.note}\n> " + words(40) + "\n>\n> - " + words(40) + "\n>\n> > # " + words(40) + "\n> :::",
		"::: {.note}\n" + words(40) + "\n:::\n\n## " + words(19) + " **" + words(9) + "** `a b`",
		"Text.[^1]^[" + words(40) + "]\n\n[^1]: " + words(40),
	} {
		for _, line := range paintedTable(t, in) {
			if cols(line) > limit || strings.Contains(line, "*") {
				t.Errorf("%d columns: %s", cols(line), line)
			}
		}
	}
}

// TestItemStartsWithBlock checks a list item that starts with code or a quote
// has its marker in front of the bar.
func TestItemStartsWithBlock(t *testing.T) {
	for in, want := range map[string]string{
		"- ```sh\n  ls\n    -l\n  ```\n- two":           "• ┃ ls\n  ┃   -l\n\n• two",
		"1. ~~~\n   ls\n   ~~~":                         "1. ┃ ls",
		"> - ```sh\n>   ls\n>   ```":                   "│ • ┃ ls",
		"- > a\n  > b\n- two":                          "• │ a b\n\n• two",
		"- text\n\n  ```sh\n  ls\n  ```\n\n  > quote": "• text\n\n  ┃ ls\n\n  │ quote",
		"- ```\n  ```\n- two":                          "•\n\n• two",
	} {
		got := strings.Join(paintedTable(t, in), "\n")
		if strings.ReplaceAll(got, "• \n", "•\n") != want {
			t.Errorf("%q: got\n%s\nwant\n%s", in, got, want)
		}
	}
}

// TestTableAlignment checks :--, --: and :-: are honoured, on each line of a
// cell that wraps too.
func TestTableAlignment(t *testing.T) {
	got := strings.Join(paintedTable(t, "| Left | Right | Middle | None |\n|:--|--:|:-:|---|\n| a | b | c | d |\n"), "\n")
	if !strings.Contains(got, "│ Left │ Right │ Middle │ None │") || !strings.Contains(got, "│ a    │     b │   c    │ d    │") {
		t.Errorf("not aligned:\n%s", got)
	}
	lines := paintedTable(t, "| R | M |\n|--:|:-:|\n| "+words(12)+" | "+words(13)+" |\n")
	straight(t, lines)
	for _, line := range lines[3 : len(lines)-1] {
		cells := strings.Split(line, "│")
		if !strings.HasSuffix(cells[1], "word ") || strings.HasSuffix(cells[1], "  ") {
			t.Errorf("not at the right: %s", line)
		}
		left, right := len(cells[2])-len(strings.TrimLeft(cells[2], " ")), len(cells[2])-len(strings.TrimRight(cells[2], " "))
		if right-left > 1 || left > right {
			t.Errorf("not in the middle: %s", line)
		}
	}
}

// TestMarkupStaysInCell checks markup never pairs across a border, and a row
// is split where pandoc's pipe_tables splits it.
func TestMarkupStaysInCell(t *testing.T) {
	const top = "| A | B |\n| --- | --- |\n"
	for in, want := range map[string]string{
		"| **✅{.red} >_[ | ]{.red}$>#`` |":              "**✅{.red} >_[ ¦ ]{.red}$>#``",
		"| **b c***x{.red}\\` | ✅ |\n| {.red}{.red} | |^2^[http://a.b==]a |": "b c*x{.red}` ¦ ✅\n{.red}{.red} ¦ |^2a",
		"| [a | b]{.red} |":    "[a ¦ b]{.red}",
		"| ~~a | b~~ ==c |":    "~~a ¦ b~~ ==c",
		"| a ` b | c ` d |":    "a ` b ¦ c ` d",
		"| `` | `x` |":         "`` ¦ x",
		"| `x|y` | ` |":        "x|y ¦ `",
		"| \\` | ` |":          "` ¦ `",
		"| $a | b$ | c |":      "a|b ¦ c",
		"| $5 | US$6 |":        "$5 ¦ US$6",
		"| \\a | C:\\x\\y.z |": "\\a ¦ C:\\x\\y.z",
	} {
		lines := paintedTable(t, top+in+"\n")
		for k, line := range lines {
			if strings.HasPrefix(line, "└") { // notes follow
				lines = lines[:k+1]
				break
			}
		}
		straight(t, lines)
		got := strings.NewReplacer("¹", "").Replace(cellsShown(lines, ""))
		if strings.TrimSpace(got) != strings.TrimSpace("A ¦ B\n"+want) {
			t.Errorf("%s: cells\n%s\nwant\n%s", in, got, want)
		}
	}
}

// TestTableWithMarkersShown checks a narrow and a wrapped table keep every
// marker as written, in straight rows within the limit.
func TestTableWithMarkersShown(t *testing.T) {
	cell := "``a`b`` [red]{.red} **bold** c \\| d `x|y` ⚠️ " + words(20)
	for _, in := range []string{
		"| A | B |\n| --- | --: |\n| ``a`b`` ⚠️ | c \\| d |\n",
		"| A | B |\n| --- | --: |\n| " + cell + " | $x^2$ |\n",
		"> | A | B |\n> | --- | --: |\n> | " + cell + " | $x^2$ |\n",
		// a grid whose source is askew, and one that a tool makes wider than the limit
		"+---+---+\n| ``a`b`` c \\| d | B |\n+===+===+\n| https://example.com/" + strings.Repeat("a", 50) + " | x |\n+---+---+\n",
		"+---+---+\n| ``a`b`` ⚠️ | B |\n+===+==:+\n| $x^2$ c | c \\| d `x|y` |\n+---+---+\n",
		"> +---+---+\n> | ``a`b`` | B |\n> +===+===+\n> | 漢 | c \\| d |\n> +---+---+\n",
	} {
		need(t, "bat")
		t.Setenv("HOME", t.TempDir())
		if err := writeSettings(settings{Markers: "show"}); err != nil {
			t.Fatal(err)
		}
		text, _ := process(in)
		out := ansi.ReplaceAllString(colored(text), "")
		out = strings.ReplaceAll(regexp.MustCompile(`\\(.)`).ReplaceAllString(out, "$1"), "\u200a", "")
		lines := strings.Split(strings.TrimSpace(out), "\n")
		for _, line := range lines {
			if cols(line) != cols(lines[0]) || cols(line) > limit {
				t.Errorf("row is %d columns, the first %d: %s", cols(line), cols(lines[0]), line)
			}
		}
		if !strings.Contains(out, "``a`b``") || !strings.Contains(out, `c \| d`) {
			t.Errorf("not as written:\n%s", out)
		}
	}
}

// TestBrokenMarkupFits checks a cell bat reads otherwise than fit.go does is
// cut to its column: the box stays straight, within the limit.
func TestBrokenMarkupFits(t *testing.T) {
	bad := "[^ ** ]{.red}***bi****it*==[**r** `c`]{.note}==*it***bold b**$```$__]$\\alpha+\\beta_{ij}\\cdot\\gamma$"
	for _, in := range []string{
		"| A | B |\n| --- | --: |\n| " + strings.Repeat(bad, 4) + " | x |\n",
		"> | A | B | C |\n> | --- | :-: | --- |\n> | one | " + strings.Repeat(bad, 2) + " | " + strings.Repeat(bad+" ", 3) + " |\n",
	} {
		straight(t, paintedTable(t, in))
	}
	rows := drawBox([]string{edgeTop, cellBar + " \x1b[31mabcdef\x1b[0m gh ", cellBar + " x " + cellBar, edgeEnd}, []string{alignNone, alignRight}, 14)
	want := []string{"┌──────┬─────┐", "│ \x1b[31mabcd\x1b[0m │   x │", "│ \x1b[31mef\x1b[0m g │     │", "│ h    │     │", "└──────┴─────┘"}
	if got := strings.Join(rows, "\n"); got != strings.Join(want, "\n") {
		t.Errorf("got\n%q\nwant\n%q", got, want)
	}
}

// TestShownMarkersWrapInColor checks bold, code and a link that wrap in a cell
// keep their color on each line with the markers shown, and show no more text.
func TestShownMarkersWrapInColor(t *testing.T) {
	need(t, "bat")
	t.Setenv("HOME", t.TempDir())
	if err := writeSettings(settings{Markers: "show"}); err != nil {
		t.Fatal(err)
	}
	path := strings.Repeat("long/", 20)
	for _, lead := range []string{"", "> "} {
		text, _ := process(lead + "| A | B |\n" + lead + "| --- | --- |\n" + lead + "| one | **bold " + words(20) + " ends** `" + path + "stop` |\n")
		out := strings.ReplaceAll(colored(text), `\`, "")
		for _, want := range []string{`\x1b\[1;[0-9;]*m[^\x1b]*bold`, `\x1b\[1;[0-9;]*m[^\x1b]*ends\x1b`, `38;2;255;175;135mlong/`, `38;2;255;175;135m[^\x1b]*stop`} {
			if !regexp.MustCompile(want).MatchString(out) {
				t.Errorf("no %s in %q", want, out)
			}
		}
		if plain := ansi.ReplaceAllString(out, ""); plain != unseal(text) {
			t.Errorf("not as written: got\n%s\nwant\n%s", plain, unseal(text))
		}
	}
}

// TestWideGridWraps checks a grid table written wider than the limit is wrapped
// as a pipe table is, its alignment kept, with a header or without.
func TestWideGridWraps(t *testing.T) {
	edge := "+" + strings.Repeat("-", 12) + "+" + strings.Repeat("-", 90) + "+\n"
	row := func(a, b string) string {
		return "| " + a + strings.Repeat(" ", 11-cols(a)) + "| " + b + strings.Repeat(" ", 89-cols(b)) + "|\n"
	}
	body := row("漢字", words(17)) + row("", "`a | b` ends") + edge + row("$5", "6$") + edge
	want := "漢字 ¦ " + words(17) + " a | b ends\n$5 ¦ 6$"
	for in, want := range map[string]string{
		edge + row("A", "B") + strings.ReplaceAll(strings.Replace(edge, "-+\n", ":+\n", 1), "-", "=") + body: "A ¦ B\n" + want,
		edge + body: want,
	} {
		lines := paintedTable(t, in)
		straight(t, lines)
		if got := cellsShown(lines, ""); got != want {
			t.Errorf("cells\n%s\nwant\n%s", got, want)
		}
		if strings.HasPrefix(want, "A") && !strings.HasSuffix(lines[1], " B │") {
			t.Errorf("not at the right: %s", lines[1])
		}
	}
}

// TestGridHeldFromPanache checks panache gets 3 lines for a grid table however
// long, for it takes seconds over some, and that the grid comes back straight; a
// straight one, with a cell over several columns or not, comes back as it was.
func TestGridHeldFromPanache(t *testing.T) {
	edge := "+---+---+\n"
	merged := edge + "| a | b |\n+===+===+\n" + strings.Repeat("| over  |\n"+edge, 500)
	for in, want := range map[string]string{
		merged: merged,
		edge + "| a | b |\n+-------+\n| a + b |\n" + edge: edge + "| a | b |\n+-------+\n| a + b |\n" + edge,
		edge + "| a | b |\n+===+==:+\n| $x$ word | ⚠️ |\n" + edge:
			"+----------+-----+\n| a        | b   |\n+==========+====:+\n| $x$ word | ⚠️  |\n+----------+-----+\n",
	} {
		in, want = "- one\n\n  "+strings.ReplaceAll(in, "\n", "\n  ")+"\n", "- one\n\n  "+strings.ReplaceAll(want, "\n", "\n  ")+"\n"
		held, grids := holdGrids(in)
		if len(grids) != 1 || strings.Count(held, "\n") != 6 {
			t.Errorf("not held:\n%s", held[:min(len(held), 200)])
		}
		if got := restoreGrids(held, grids); got != want {
			t.Errorf("got\n%s\nwant\n%s", got[:min(len(got), 300)], want[:min(len(want), 300)])
		}
	}
	code := "```\n" + edge + "| abc | b |\n" + edge + "```\n"
	if held, _ := holdGrids(code); held != code {
		t.Errorf("code changed:\n%s", held)
	}
}

// TestQuotedGridHeaderLine checks the +====+ line of a grid in a quote has its
// color outside one with the markers shown, not a highlight's.
func TestQuotedGridHeaderLine(t *testing.T) {
	need(t, "bat")
	t.Setenv("HOME", t.TempDir())
	if err := writeSettings(settings{Markers: "show"}); err != nil {
		t.Fatal(err)
	}
	grid := "+-----+-----+\n| a   | b   |\n+=====+=====+\n| 1   | 2   |\n+-----+-----+"
	line := regexp.MustCompile(`\x1b\[[0-9;]*m\+=====\+=====\+\x1b\[0m`)
	want := line.FindString(colored(grid))
	for _, quote := range []string{"> ", "> > "} {
		if got := line.FindString(colored(quote + strings.ReplaceAll(grid, "\n", "\n"+quote))); got != want || got == "" {
			t.Errorf("in %q: %q, outside %q", quote, got, want)
		}
	}
}

// TestCellBreaks checks a formula breaks between its tokens, and a path after
// a / - _ or . near the edge.
func TestCellBreaks(t *testing.T) {
	formula := "$" + strings.Repeat(`\alpha+x^{12}\cdot`, 12) + "$"
	for _, line := range wrapCell(formula, 11, false) {
		if got := math(strings.Trim(line, "$")); strings.ContainsAny(got, `\{}^`) || cols(got) > 11 {
			t.Errorf("broken inside a token: %q", line)
		}
	}
	path := "/home/demo/some_project/source-files/file.name.txt"
	if got, want := strings.Join(wrapCell(path, 16, false), "\n"), "/home/demo/some_\nproject/source-\nfiles/file.name.\ntxt"; got != want {
		t.Errorf("got\n%s\nwant\n%s", got, want)
	}
	if got := wrapCell(strings.Repeat("a", 5)+"/"+strings.Repeat("b", 30), 16, false)[0]; len(got) != 16 {
		t.Errorf("broke far from the edge: %q", got)
	}
}

// TestTableInListKeepsIndent checks a table in a list item stands under its
// text, and a table without outer borders is drawn as any other.
func TestTableInListKeepsIndent(t *testing.T) {
	lines := paintedTable(t, "- a\n\n  | A | B |\n  | --- | --- |\n  | 1 | 2 |\n")
	straight(t, lines[2:])
	if !strings.HasPrefix(lines[2], "  ┌") {
		t.Errorf("indent lost: %s", lines[2])
	}
	if got := cellsShown(paintedTable(t, "a | b\n--|--:\n1 | `x|y`\n"), ""); got != "a ¦ b\n1 ¦ x|y" {
		t.Errorf("cells:\n%s", got)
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
		{"list item", "- ```text\n", "  ", "  ```\n", "  ┃ "},
	} {
		lines := append([]string{}, code...)
		if c.name == "tildes" {
			lines = append(lines, "```", "> | a |", "```")
		}
		text, _ := process("Before.\n\n" + c.before + c.lead + strings.Join(lines, "\n"+c.lead) + "\n" + c.after + "\nAfter **it**.\n")
		got := regexp.MustCompile(`\\([\\`+"`"+`*_#>|~\[\]<])`).ReplaceAllString(ansi.ReplaceAllString(colored(text), ""), "$1")
		got = strings.Replace(got, "• ┃", "  ┃", 1)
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

// TestPrivateCharactersInReply checks a reply that holds the painter's own
// marks neither breaks it nor shows them.
func TestPrivateCharactersInReply(t *testing.T) {
	in := "a \ue014 [b\U00100001]{.red} \ue018\n\n::: \ue018\n:::\ue019\n\n```\n\ue014\ue113\n```\n\nicon \ue0a0\n"
	out := strings.Join(paintedTable(t, in), "\n")
	if !strings.Contains(out, "icon \ue0a0") || ours.MatchString(out) {
		t.Errorf("got %q", out)
	}
	held, words := holdSpans("$=^[b c]{.red}$")
	split := strings.Replace(held, string(rune(tokenBase)), string(rune(tokenBase))+" "+string(tokenFiller), 1) // as panache spaces math
	if got := restoreSpans(split, words); got != "$=^[b c]{.red}$" {
		t.Errorf("placeholder left: %q", got)
	}
}
