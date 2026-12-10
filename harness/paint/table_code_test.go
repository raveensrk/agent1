package main

import (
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
	for i, r := range []rune(cellMarkers.ReplaceAllString(line, "")) {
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
