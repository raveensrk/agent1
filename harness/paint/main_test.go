package main

import (
	"os/exec"
	"regexp"
	"strings"
	"testing"
)

func TestEscapeLeavesColorCodesAndURLsAlone(t *testing.T) {
	got := escape("\x1b[1;38;2;1;2;3m**b**\x1b[0m see https://x.dev/a_b\x1b[0m and a_b")
	want := "\x1b[1;38;2;1;2;3m\\*\\*b\\*\\*\x1b[0m see https://x.dev/a_b \x1b[0m and a\\_b"
	if got != want {
		t.Errorf("escape:\n got %q\nwant %q", got, want)
	}
}

func TestStillOpen(t *testing.T) {
	cases := []struct {
		name  string
		lines []string
		open  []string
		want  []string
	}{
		{"opens", []string{"text", "```python", "x = 1"}, nil, []string{"```python"}},
		{"closes", []string{"x = 1", "```", "after"}, []string{"```python"}, nil},
		{"tilde does not close backticks", []string{"~~~"}, []string{"```python"}, []string{"```python"}},
		{"fence with a language does not close", []string{"```bash"}, []string{"```python"}, []string{"```python"}},
		{"math opens and closes", []string{"$$", "E = mc^2", "$$"}, nil, nil},
		{"math stays open", []string{"$$", "E"}, nil, []string{"$$"}},
		{"shorter fence does not close", []string{"```"}, []string{"````text"}, []string{"````text"}},
		{"closed then reopened", []string{"```", "~~~sh"}, []string{"```"}, []string{"~~~sh"}},
		{"div holds a code block", []string{"::: {.warning}", "```sh"}, nil, []string{"::: {.warning}", "```sh"}},
		{"code closes, div stays", []string{"```"}, []string{"::: warning", "```sh"}, []string{"::: warning"}},
		{"div closes", []string{"text", ":::"}, []string{"::: warning"}, nil},
		{"a div line inside code is code", []string{":::"}, []string{"```"}, []string{"```"}},
		{"a bare ::: with nothing open is ignored", []string{":::"}, nil, nil},
	}
	for _, c := range cases {
		if got := stillOpen(c.lines, c.open); strings.Join(got, "|") != strings.Join(c.want, "|") {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}

func TestHighlightBecomesBlackOnYellow(t *testing.T) {
	env, err := batEnv()
	if err != nil {
		t.Skip("bat missing:", err)
	}
	got, ok := paint([]string{"A ==marked== word."}, env)
	if !ok || !strings.Contains(got[0], highlightOn) {
		t.Fatalf("got %q", got)
	}
}

func TestHeadingBoxByLevel(t *testing.T) {
	box := headingBox(1, "Hi")
	if len(box) != 3 || !strings.Contains(box[0], "╔═") || !strings.Contains(box[1], "Hi") {
		t.Fatalf("level 1: %q", box)
	}
	if !strings.Contains(headingBox(4, "Hi")[0], "╭┄") {
		t.Fatal("level 4 is dashed")
	}
	if lvl, _ := headingOf([]string{"#hashtag"}, 0); lvl != 0 {
		t.Fatal("not a heading")
	}
	if lvl, text := headingOf([]string{"Top", "==="}, 0); lvl != 1 || text != "Top" {
		t.Fatal("setext level 1")
	}
}

func TestSetextHeadingText(t *testing.T) {
	if !setext("A heading", "=====") || !setext("Two", "---") {
		t.Fatal("setext heading not seen")
	}
	if setext("", "===") || setext("| a | b |", "---") {
		t.Fatal("not a setext heading")
	}
}

func TestHideMarkers(t *testing.T) {
	in := "\x1b[38;2;88;88;89m**\x1b[0m\x1b[1mbold\x1b[0m\x1b[38;2;88;88;89m**\x1b[0m \x1b[38;2;88;88;90m\\*\x1b[0m"
	got := ansi.ReplaceAllString(hideMarkers(in, false), "")
	if got != "bold *" {
		t.Fatalf("got %q", got)
	}
}

func TestHideEscapes(t *testing.T) {
	got := ansi.ReplaceAllString(hideMarkers("\x1b[38;2;208;208;208m\\*s\\*\x1b[0m", false), "")
	if got != "*s*" {
		t.Fatalf("escape: %q", got)
	}
	if got := hideMarkers("\\*s\\*", true); got != "\\*s\\*" {
		t.Fatalf("code: %q", got)
	}
}

// TestRealBatHidesMarkers runs the real bat with the carried theme, so a
// theme edit that moves a marker color breaks this test, not the replies.
func TestRealBatHidesMarkers(t *testing.T) {
	if _, err := exec.LookPath("bat"); err != nil {
		t.Skip("needs bat")
	}
	t.Setenv("HOME", t.TempDir()) // a fresh switch file and bat cache
	in := "Some **bold** and *it*, `code`, ~~gone~~, ==hi==, \\*star\\*.\n\n" +
		"> A quote.\n\n::: {.note}\nIn a div.\n:::\n\n" +
		"Read the [manual](https://example.com/m).\n\n" +
		"| **A** | B |\n| --- | --- |\n| x | `y` |"
	got := ansi.ReplaceAllString(colored(in), "")
	got = regexp.MustCompile(`\\(.)`).ReplaceAllString(got, "$1") // the mod's unescape
	got = strings.ReplaceAll(got, " ", "")
	want := "Some bold and it, code, gone, hi, *star*.\n\n" +
		"│ A quote.\n\n│ In a div.\n\n" +
		"Read the manual (https://example.com/m).\n\n" +
		"┌─────┬─────┐\n│ A   │ B   │\n╞═════╪═════╡\n│ x   │ y   │\n└─────┴─────┘"
	if got != want {
		t.Fatalf("got\n%s\nwant\n%s", got, want)
	}
}

func TestTablesInCodeBlocksStay(t *testing.T) {
	in := "```text\n| **A** | $5 |\n| --- | --- |\n| a \\| b | 6$ |\n```"
	for _, in := range []string{in, "::: {.note}\n" + in + "\n:::"} {
		if got := markTables(holdCells(in)); got != in {
			t.Fatalf("got\n%s", got)
		}
	}
}

func TestFencesAndAttrsHidden(t *testing.T) {
	t.Setenv("XDG_STATE_HOME", t.TempDir()) // default settings: markers hidden
	got := ansi.ReplaceAllString(colored("### Install {#install .unnumbered}\n\n```python\nx = 1\n```\n"), "")
	for _, bad := range []string{"```", "{#install", "python"} {
		if strings.Contains(got, bad) {
			t.Errorf("%q still shown in:\n%s", bad, got)
		}
	}
	for _, want := range []string{"Install", "x = 1"} {
		if !strings.Contains(got, want) {
			t.Errorf("%q missing from:\n%s", want, got)
		}
	}
}

func TestNestedFenceShown(t *testing.T) {
	t.Setenv("XDG_STATE_HOME", t.TempDir())
	got := strings.ReplaceAll(ansi.ReplaceAllString(colored("````text\n```sh\nmake\n```\n````\n\n```sh\nmake\n```\n"), ""), "\\`", "`") // escape() guards backticks for the mod
	if want := "┃ ```sh\n┃ make\n┃ ```\n\n┃ make\n"; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestDivGetsBar(t *testing.T) {
	t.Setenv("XDG_STATE_HOME", t.TempDir())
	got := ansi.ReplaceAllString(colored("::: {.sidebar}\nInside.\n:::\n\nAfter.\n"), "")
	if want := "┆ Inside.\n\nAfter.\n"; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestInlineCodeHasBackground(t *testing.T) {
	t.Setenv("XDG_STATE_HOME", t.TempDir())
	if got := colored("Run `make` now.\n"); !strings.Contains(got, "48;2;58;58;58m") {
		t.Errorf("no background on inline code: %q", got)
	}
}

func TestGoSpanIsBlackOnGreen(t *testing.T) {
	t.Setenv("XDG_STATE_HOME", t.TempDir())
	if got := colored("[All done - safe to exit.]{.go}\n"); !strings.Contains(got, "1;38;2;0;0;0;48;2;30;140;58m") || strings.Contains(got, "{.go}") {
		t.Errorf("go span not bold black on green: %q", got)
	}
}

func TestBgSpan(t *testing.T) {
	t.Setenv("XDG_STATE_HOME", t.TempDir())
	got := colored("Say [ready]{color=#000 bg=#1e8c3a} and [warm]{bg=#f80} now.\n")
	for _, want := range []string{"38;2;0;0;0;48;2;30;140;58m", "48;2;255;136;0m"} {
		if !strings.Contains(got, want) {
			t.Errorf("bg span misses %s: %q", want, got)
		}
	}
	if strings.Contains(got, "bg=") {
		t.Errorf("bg attrs shown: %q", got)
	}
	if hex, _ := spanColor("fg=#F80 bg=#000"); hex != "ff8800" {
		t.Errorf("fg= not read as the text color, got %q", hex)
	}
	if _, bad := spanColor("bg=#zz"); bad != "bg=#zz" {
		t.Errorf("bad bg not reported, got %q", bad)
	}
}

// TestNoSplitTextAndBackground guards what Claude Code can draw: a text color
// and a background must come in one code, after a reset. Sent as two codes,
// or on top of another color, Claude Code keeps the old text color.
func TestNoSplitTextAndBackground(t *testing.T) {
	t.Setenv("XDG_STATE_HOME", t.TempDir())
	got := colored("A `code`, [a]{fg=#ff0000 bg=#303030}, [b]{color=#000 bg=#1e8c3a}, [c]{bg=#f80}, ==hi== and\n\n[All done - safe to exit.]{.go}\n")
	split := regexp.MustCompile(`\x1b\[[0-9;]*38;2;\d+;\d+;\d+m\x1b\[48;2;`)
	if m := split.FindString(got); m != "" {
		t.Errorf("text color and background sent as two codes: %q", m)
	}
	both := regexp.MustCompile(`(.{0,4})\x1b\[(?:1;)?38;2;\d+;\d+;\d+;48;2;`)
	for _, m := range both.FindAllStringSubmatch(got, -1) {
		if !strings.HasSuffix(m[1], "\x1b[0m") {
			t.Errorf("text color and background without a reset before: %q", m[0])
		}
	}
}

func TestColorDivNoBar(t *testing.T) {
	t.Setenv("XDG_STATE_HOME", t.TempDir())
	raw := colored("::: {.red}\nInside.\n:::\n\n::: warning\nWarn.\n:::\n")
	if got := ansi.ReplaceAllString(raw, ""); got != "Inside.\n\n│ Warn.\n" {
		t.Errorf("got %q", got)
	}
	if !strings.Contains(raw, "38;2;255;95;95mInside.") {
		t.Errorf("text not red: %q", raw)
	}
}

func TestLongDivCloserCloses(t *testing.T) {
	if got := stillOpen([]string{"::: {.red}", "::::: {.blue}", "x", ":::::"}, nil); len(got) != 1 {
		t.Errorf("got %q", got)
	}
}

func TestHelpNamesColorDivs(t *testing.T) {
	if !strings.Contains(short, "Color divs, ::: {.red}") || !strings.Contains(short, colorWords()) {
		t.Error("help does not mention color divs")
	}
}

func TestQuoteInColorDiv(t *testing.T) {
	t.Setenv("XDG_STATE_HOME", t.TempDir())
	raw := colored("::: {.red}\n> a quote inside\n:::\n")
	if got := ansi.ReplaceAllString(raw, ""); got != "│ a quote inside\n" {
		t.Errorf("got %q", got)
	}
	if !strings.Contains(raw, "38;2;255;95;95ma quote inside") {
		t.Errorf("quote text not red: %q", raw)
	}
}

func TestColorDivKeepsOuterBar(t *testing.T) {
	t.Setenv("XDG_STATE_HOME", t.TempDir())
	raw := colored("::: {.note}\n::: {.green}\ngreen inside\n:::\nnote after\n:::\n")
	if got := ansi.ReplaceAllString(raw, ""); got != "│ green inside\n│ note after\n" {
		t.Errorf("got %q", got)
	}
	nested := colored("::: {.note}\n::: {.warning}\nw\n:::\nn\n:::\n")
	if !strings.HasPrefix(nested, "\x1b[38;2;255;215;95m│") { // two status divs: the innermost bar only
		t.Errorf("got %q", nested)
	}
}

func TestStatusColorAfterSpan(t *testing.T) {
	t.Setenv("XDG_STATE_HOME", t.TempDir())
	raw := colored("::: {.note}\nNote div with a [red]{.red} word.\n:::\n")
	if !strings.Contains(raw, "\x1b[38;2;95;175;255m word.") {
		t.Errorf("text after the span not blue: %q", raw)
	}
}

// TestEmojiLineStaysPlain: a status emoji colors nothing; a line takes color
// only from a label, a div or a color span.
func TestEmojiLineStaysPlain(t *testing.T) {
	plain := "\x1b[38;2;208;208;208m"
	for _, e := range []string{"⚠️", "🟡", "❌", "🔴", "✅", "🟢", "ℹ️", "🔵"} {
		if got := colored(e + " some line"); !strings.HasPrefix(got, plain+e) {
			t.Errorf("%s line not plain: %q", e, got)
		}
	}
	if got := colored("[❌ x]{.red}"); !strings.Contains(got, "\x1b[38;2;255;95;95m❌ x") {
		t.Errorf("span did not color the line: %q", got)
	}
}

func TestColsOfSigns(t *testing.T) {
	for text, want := range map[string]int{"✓": 1, "⚠": 1, "⚠️": 2, "✅": 2, "漢": 2, "e\u0301": 1, "👍🏽": 2, "👩\u200d💻": 2, "🟡": 2} {
		if got := cols(text); got != want {
			t.Errorf("cols(%q) = %d, want %d", text, got, want)
		}
	}
}

func TestHeadingMarkup(t *testing.T) {
	need(t, "bat")
	t.Setenv("HOME", t.TempDir())
	text, _ := process("# A ~~s~~ ==h== b\\|c ``d`e``\n")
	if got := strings.ReplaceAll(ansi.ReplaceAllString(colored(text), ""), "\\", ""); !strings.Contains(got, "║ A s h b|c d`e\u00a0║") {
		t.Errorf("got\n%s", got)
	}
}
