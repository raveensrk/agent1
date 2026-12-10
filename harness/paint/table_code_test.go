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
