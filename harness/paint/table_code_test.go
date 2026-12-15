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

// borders lists the visible columns of the box borders in one painted line,
// with the markers bat hides taken out.
func borders(line string) []int {
	var at []int
	for i, r := range []rune(withoutMarkers(line)) {
		if strings.ContainsRune("│┌┬┐├┼┤└┴┘╞╪╡", r) {
			at = append(at, i)
		}
	}
	return at
}

// TestGridWithCodeKeepsBorders draws a wide table with code spans the way a
// reply is painted, and checks every row's borders sit at the same columns.
func TestGridWithCodeKeepsBorders(t *testing.T) {
	shownText, _ := format(codeTable)
	lines := strings.Split(plainTables(shownText), "\n")
	want := borders(lines[0])
	for _, line := range lines {
		if strings.TrimSpace(line) == "" {
			continue
		}
		if got := borders(line); len(got) != len(want) || !same(got, want) {
			t.Errorf("borders %v, want %v:\n%s", got, want, line)
		}
	}
}

func same(a, b []int) bool {
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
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
// backslashes escape adds dropped, as Claude Code's renderer drops them.
func paintedTable(t *testing.T, in string) []string {
	if _, err := exec.LookPath("bat"); err != nil {
		t.Skip("bat not found")
	}
	t.Setenv("HOME", t.TempDir())
	text, _ := format(in)
	out := ansi.ReplaceAllString(colored(text), "")
	out = regexp.MustCompile(`\\(.)`).ReplaceAllString(out, "$1")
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
			want := borders(lines[0])
			for _, line := range lines {
				if strings.ContainsAny(line, "*`|") {
					t.Errorf("marker or pipe on screen: %s", line)
				}
				if got := borders(line); !same(got, want) || len(got) != len(want) {
					t.Errorf("borders %v, want %v: %s", got, want, line)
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
func TestTableSizedBySpanText(t *testing.T) {
	for _, in := range []string{
		"| [g [r]{.red} g]{.green} |\n|---|\n| x |",
		"| [cell long text here]{.red} | x |\n|---|---|\n| a | b |",
		"| [**ok**]{.success} | 漢字 |\n|---|---|\n| a | b |",
	} {
		lines := strings.Split(plainTables(in), "\n")
		top := cols(lines[0])
		for _, l := range lines[1:] {
			if w := cols(unmarked(withoutMarkers(spanText(l)))); w != top {
				t.Errorf("%q: row %q shows %d columns, box is %d", in, l, w, top)
			}
		}
		if !strings.Contains(lines[1], "]{") {
			t.Errorf("%q: span markup lost, cell would not be colored: %q", in, lines[1])
		}
	}
	if w := widest([]string{"| [cell long text here]{.red} |"}); w != 23 {
		t.Errorf("widest counts span markup: %d", w)
	}
}

// TestTableKeepsMarkersInCode checks a marker that is text, such as the * of a
// wildcard in code or of 3 * 4, counts as text: it needs no extra space.
func TestTableKeepsMarkersInCode(t *testing.T) {
	long := "| `rm -f ~/tmp/*.txt` and a cell long enough to make pandoc redraw the whole table as a grid | `a == b` |\n"
	for name, in := range map[string]string{
		"wildcard": "| Command | Result |\n| --- | --- |\n" +
			"| `trash ~/tmp/sample.*` | Blocked |\n| `rm -f ~/tmp/*.txt` | Blocked |\n" +
			"| `trash ~/tmp/sample.Ab12` | Allowed |\n| `rm -f ~/tmp/run1/*.png` | Allowed |\n",
		"other markers": "| A | B |\n| --- | --- |\n| `__init__` | `a == b` |\n| `~~x~~` | **bold** `**` |\n",
		"plain text":    "| A | B |\n| --- | --- |\n| 3 * 4 | a == b |\n| snake__x | *it* and **bold `*` more** |\n| a \\* b \\_ c | `a\\*b` |\n",
		"wrapped bold":  "| A | B |\n| --- | --- |\n| one | some words **and a bold part long enough to wrap over two whole lines of the cell, ends** here |\n",
		"grid":          "| Command | Test |\n| --- | --- |\n" + long + "| `ls *` | plain |\n",
	} {
		t.Run(name, func(t *testing.T) {
			lines := paintedTable(t, in)
			for _, line := range lines {
				if cols(line) != cols(lines[0]) {
					t.Errorf("row is %d columns, box is %d: %s", cols(line), cols(lines[0]), line)
				}
			}
		})
	}
}

// TestCodeKeepsBackslash checks inline code shows its backslash, in a line and
// in a table, while an escaped marker in plain text loses its own.
func TestCodeKeepsBackslash(t *testing.T) {
	for _, in := range []string{"Run `rg 'a\\.b'` on 3 \\* 4.\n", "| A |\n| --- |\n| `rg 'a\\.b'` on 3 \\* 4. |\n"} {
		paintedTable(t, in) // skips without bat, sets a sandbox home
		text, _ := format(in)
		out := ansi.ReplaceAllString(colored(text), "")
		// the escape pass doubles a shown backslash for Claude Code's renderer
		if !strings.Contains(out, `a\\`) || strings.Contains(out, `3 \\`) {
			t.Errorf("%q painted as %q", in, out)
		}
	}
}
