package main

import (
	"bytes"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func need(t *testing.T, tools ...string) {
	for _, name := range tools {
		if _, err := exec.LookPath(name); err != nil {
			t.Skipf("%s is not installed", name)
		}
	}
}

func TestFixLettered(t *testing.T) {
	in := "A. one space\nB.  two already\n    C. nested\n> D. quoted\nA sentence. Not a marker.\n```\nE. in code\n```"
	want := "A.  one space\nB.  two already\n    C.  nested\n> D.  quoted\nA sentence. Not a marker.\n```\nE. in code\n```"
	if got := fixLettered(in); got != want {
		t.Errorf("got %q\nwant %q", got, want)
	}
}

func TestFixAndLint(t *testing.T) {
	need(t, "rumdl", "panache")
	fixed := fix("Steps:\n- one\n- two\n\n```\ncode\n```\n")
	for _, want := range []string{"Steps:\n\n- one", "```text\ncode"} {
		if !strings.Contains(unseal(fixed), want) {
			t.Errorf("fix left %q out of %q", want, fixed)
		}
	}
	if found := lint(fixed); len(found) != 0 {
		t.Errorf("a fixed reply still has findings: %+v", found)
	}
	found := lint("A note.[^9]\n")
	if len(found) == 0 || found[0].Line != 1 || found[0].Text != "A note.[^9]" {
		t.Errorf("an undefined footnote is not found: %+v", found)
	}
	good := "## ❓ Pick one\n\n> Context.\n\nA.  **Yes** ⭐ ***(recommended)***\n    - Detail.\n\nB.  **No**\n\n::: {.warning}\nCareful.\n:::\n"
	if found := lint(fix(good)); len(found) != 0 {
		t.Errorf("a good reply has findings: %+v", found)
	}
}

func TestFormat(t *testing.T) {
	need(t, "panache")
	cell := strings.TrimSpace(strings.Repeat("word ", 30))
	shown, found := format(strings.TrimSpace(strings.Repeat("word ", 40)) + "\n\n| a | b |\n| - | - |\n| " + cell + " | y |\n\n```text\n" + cell + "\n```\n")
	if len(found) != 0 {
		t.Errorf("findings: %+v", found)
	}
	fence := false
	for _, line := range strings.Split(shown, "\n") {
		if strings.HasPrefix(line, "```") {
			fence = !fence
		}
		if !fence && len([]rune(line)) > limit {
			t.Errorf("line over the limit: %q", line)
		}
	}
	if !strings.Contains(shown, "+---") || !strings.Contains(shown, cell) {
		t.Errorf("the wide table is not a grid table, or the code block changed:\n%s", shown)
	}
	// a table with too many columns is left alone and reported
	wide := "| " + strings.Repeat("c | ", 60) + "\n|" + strings.Repeat(" - |", 60) + "\n| " + strings.Repeat("1 | ", 60)
	if _, found := fitTables(wide); len(found) != 1 || found[0].Rule != "wide-table" {
		t.Errorf("an unfittable table is not reported: %+v", found)
	}
}

// send gives hook one event and returns what would be displayed: the text,
// "" for hidden, or "<original>" when hook printed nothing.
func send(session, message, delta string, final bool) string {
	in, _ := json.Marshal(event{session, message, delta, final})
	var out bytes.Buffer
	hook(bytes.NewReader(in), &out)
	if out.Len() == 0 {
		return "<original>"
	}
	var reply struct {
		Output struct {
			Text string `json:"displayContent"`
		} `json:"hookSpecificOutput"`
	}
	json.Unmarshal(out.Bytes(), &reply)
	return ansi.ReplaceAllString(reply.Output.Text, "")
}

func TestHookHoldsThenShowsOnce(t *testing.T) {
	need(t, "rumdl", "panache")
	home := t.TempDir()
	t.Setenv("HOME", home)
	judged := func(session, body string) {
		dir := filepath.Join(home, ".local", "state", "agent1", "sessions")
		os.MkdirAll(dir, 0o755)
		os.WriteFile(filepath.Join(dir, session+".reply.json"), []byte(body), 0o644)
	}
	blocked := func(text string) string {
		return `{"rewrites":1,"hash":"` + hashOf(text) + `","decision":"block"}`
	}
	bad, good := "A note.[^9]\n", "The rewrite, clean.\n"

	// held until final, then shown whole
	if got := send("s", "m1", "First line.\n", false); got != "" {
		t.Errorf("a batch before the last is shown: %q", got)
	}
	if got := send("s", "m1", "", true); !strings.Contains(got, "First line.") {
		t.Errorf("the reply is not shown at its end: %q", got)
	}
	// no verdict yet in this session: a reply with a finding is shown, not risked
	if got := send("s", "m2", bad, true); !strings.Contains(got, "A note.") {
		t.Errorf("without a Stop verdict the reply is hidden: %q", got)
	}
	// the Stop hook runs here: the reply is hidden, and the rewrite takes its place
	judged("a", `{"rewrites":0,"hash":"","decision":"show"}`)
	if got := send("a", "m1", bad, true); got != "" {
		t.Errorf("a reply that is sent back is shown: %q", got)
	}
	judged("a", blocked(bad))
	if got := send("a", "m2", good, true); strings.Contains(got, "A note.") || !strings.Contains(got, "The rewrite") {
		t.Errorf("after a block: %q", got)
	}
	// a note before a tool call is never judged: it is shown with the next reply
	judged("b", `{"rewrites":0,"hash":"","decision":"show"}`)
	send("b", "m1", bad, true)
	if got := send("b", "m2", good, true); !strings.Contains(got, "A note.") || !strings.Contains(got, "The rewrite") {
		t.Errorf("an unjudged note is lost: %q", got)
	}
	// after maxRewrites in a row the reply is shown
	judged("c", `{"rewrites":2,"hash":"x","decision":"block"}`)
	if got := send("c", "m1", bad, true); !strings.Contains(got, "A note.") {
		t.Errorf("the reply after the last rewrite is hidden: %q", got)
	}
	// the Stop hook already let this very text through
	judged("d", `{"rewrites":0,"hash":"`+hashOf(bad)+`","decision":"show"}`)
	if got := send("d", "m1", bad, true); !strings.Contains(got, "A note.") {
		t.Errorf("a reply the Stop hook let through is hidden: %q", got)
	}
	// switched off: nothing is printed, Claude Code shows the reply as it came
	setEnabled(false)
	if got := send("s", "m9", good, true); got != "<original>" {
		t.Errorf("switched off: %q", got)
	}
}

// The gate: a question the judge fails is never shown, one it passes is, and
// a gate that cannot run hides nothing.
func TestGateHidesFailedQuestion(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	gate := filepath.Join(home, "gate.sh")
	os.WriteFile(gate, []byte("#!/bin/sh\nif grep -q Weak; then echo block; else echo show; fi\n"), 0o755)
	saved := gateCommand
	defer func() { gateCommand = saved }()
	gateCommand = []string{gate}
	weak, fine := "## ❓ Weak question?\n", "## ❓ Fine question?\n"
	if got := send("q", "m1", weak, true); got != "" {
		t.Errorf("a question the gate fails is shown: %q", got)
	}
	if got := send("q", "m2", fine, true); strings.Contains(got, "Weak") || !strings.Contains(got, "Fine question") {
		t.Errorf("after a gate block: %q", got)
	}
	if got := send("", "m3", weak, true); !strings.Contains(got, "Weak") {
		t.Errorf("without a session the gate hides the reply: %q", got)
	}
	gateCommand = []string{filepath.Join(home, "missing")}
	if got := send("q", "m4", weak, true); !strings.Contains(got, "Weak") {
		t.Errorf("a gate that cannot run hides the reply: %q", got)
	}
}

func TestHashListIsNotAHeading(t *testing.T) {
	if _, err := exec.LookPath("rumdl"); err != nil {
		t.Skip("needs rumdl")
	}
	shown, _ := process("#. First step\n#. Second step\n")
	if !strings.Contains(shown, "#. First step") || !strings.Contains(shown, "#. Second step") {
		t.Errorf("a #. list was changed: %q", shown)
	}
}

func TestLintStatusLabel(t *testing.T) {
	need(t, "panache")
	for _, f := range lint("## ❓ [2/6] What next?\n\nSee [nope].\n") {
		if strings.Contains(f.Message, "[2/6]") {
			t.Fatalf("status label flagged: %+v", f)
		}
	}
	if len(lint("See [nope].\n")) == 0 {
		t.Fatal("real undefined label not flagged")
	}
}

// A second # heading keeps its level: rumdl's one-top-heading fix would move
// it down to ##.
func TestSecondTopHeadingKept(t *testing.T) {
	in := "# One\n\ntext\n\n# Two\n"
	if got, _ := process(in); !strings.Contains(got, "\n# Two") {
		t.Errorf("got %q", got)
	}
}

func TestFormatKeepsSpanSpace(t *testing.T) {
	got, _ := format("the [`rex` CLI]{.yellow} here\n")
	if !strings.Contains(got, "[`rex` CLI]{.yellow}") {
		t.Errorf("space lost: %q", got)
	}
}

// TestSpaceBeforeNoteKept checks the space before an inline note stays with the
// markers shown, so a long path and its note are two words.
func TestSpaceBeforeNoteKept(t *testing.T) {
	need(t, "bat", "panache")
	t.Setenv("HOME", t.TempDir())
	if err := writeSettings(settings{Markers: "show"}); err != nil {
		t.Fatal(err)
	}
	path := "/" + strings.Repeat("a", 60)
	text, _ := format("Short a/b ^[note] end. See " + path + " ^[a longer note here] and\n^[one more].\n")
	want := "Short a/b ^[note] end. See\n" + path + "\n^[a longer note here] and ^[one more].\n"
	if got := unseal(text); got != want {
		t.Errorf("got\n%s\nwant\n%s", got, want)
	}
}

func TestFormatWrapsSpanByVisibleWidth(t *testing.T) {
	need(t, "panache")
	words := strings.Repeat("word ", 10) // 50 columns
	got, _ := format(words + "[a long span of colored words]{.red} tail\n")
	first := strings.Split(got, "\n")[0]
	if !strings.Contains(first, "[a long span of colored words]{.red}") {
		t.Errorf("span wrapped by its markup, not its text: %q", got)
	}
}

func TestFormatSplitsLongSpanKeepingColor(t *testing.T) {
	need(t, "panache")
	long := strings.TrimSpace(strings.Repeat("alpha beta ", 12))
	got, _ := format("aa [" + long + "]{.cyan} end\n")
	lines := strings.Split(strings.TrimSpace(got), "\n")
	if len(lines) < 2 {
		t.Fatalf("long span did not wrap: %q", got)
	}
	var text []string
	for _, l := range lines {
		visible := spanText(l)
		if len([]rune(visible)) > limit || !strings.Contains(l, "]{.cyan}") {
			t.Errorf("line over the limit or uncolored: %q", l)
		}
		text = append(text, visible)
	}
	if strings.Join(text, " ") != "aa "+long+" end" {
		t.Errorf("text changed: %q", got)
	}
}

func TestLintUnknownSpanColor(t *testing.T) {
	found := 0
	for _, f := range lint("x [m]{.magenta} [h]{color=#ggg} [s]{.sidebar} [r]{.red}\n") {
		if f.Rule == "unknown-span-color" {
			found++
		}
	}
	if found != 2 {
		t.Errorf("want 2 unknown-span-color findings, got %d", found)
	}
}

func TestWideSpanWrapsWithin80(t *testing.T) {
	in := "[日本語のテキスト日本語のテキスト日本語のテキスト]{.red} followed by some more plain words that should wrap around at eighty columns ok"
	out, _ := process(in)
	for _, line := range strings.Split(prose(out), "\n") {
		if w := cols(unmarked(line)); w > 80 {
			t.Errorf("line is %d columns: %q", w, line)
		}
	}
}

func TestLintUnknownDivColor(t *testing.T) {
	found := 0
	for _, f := range lint("::: {color=#ggg}\nx\n:::\n\n::: {.magenta}\ny\n:::\n\n::: {.red}\nz\n:::\n") {
		if f.Rule == "unknown-span-color" {
			found++
		}
	}
	if found != 2 {
		t.Errorf("want 2 findings, got %d", found)
	}
}

func TestColorDivWrapsWithin80(t *testing.T) {
	out, _ := process("::: {.red}\n" + strings.Repeat("word ", 40) + "\n:::\n")
	n := 0
	for _, line := range strings.Split(prose(out), "\n") {
		if w := cols(unmarked(line)); w > 80 {
			t.Errorf("line is %d columns: %q", w, line)
		}
		if strings.Contains(line, "word") {
			n++
			if !strings.HasPrefix(line, colorOn+"ff5f5f") {
				t.Errorf("wrapped line lost its color: %q", line)
			}
		}
	}
	if n < 2 {
		t.Errorf("did not wrap")
	}
}

func TestFormatWrapsNestedSpan(t *testing.T) {
	need(t, "panache")
	long := strings.TrimSpace(strings.Repeat("alpha beta ", 6))
	in := "aa [" + long + " [" + long + " [deep]{.blue}]{.red} " + long + "]{.green} end"
	got, _ := format(in + "\n")
	lines := strings.Split(strings.TrimSpace(got), "\n")
	if len(lines) < 3 {
		t.Fatalf("did not wrap: %q", got)
	}
	var text []string
	for _, l := range lines {
		if len([]rune(spanText(l))) > limit || !strings.Contains(l, "]{.green}") || strings.Count(l, "[") != strings.Count(l, "]{") {
			t.Errorf("bad line: %q", l)
		}
		text = append(text, spanText(l))
	}
	if strings.Join(text, " ") != spanText(in) {
		t.Errorf("text changed: %q", got)
	}
	if !strings.Contains(got, "[[deep]{.blue}]{.red}") && !strings.Contains(got, " [deep]{.blue}]{.red}") {
		t.Errorf("inner spans lost: %q", got)
	}
}

func TestLintNestedSpanColor(t *testing.T) {
	found := 0
	for _, f := range lint("x [a [m]{.magenta} b]{.red}\n") {
		if f.Rule == "unknown-span-color" {
			found++
		}
	}
	if found != 1 {
		t.Errorf("want 1 finding, got %d", found)
	}
}

func TestJoinSpanLines(t *testing.T) {
	cases := []struct{ name, in, want string }{
		{"two lines", "a [b\nc]{.red} d\ne", "a [b c]{.red} d\ne"},
		{"nested over three in a div",
			"::: {.success}\nSuccess: x\n[the `db` step\nbecause [y]{.red}]{.yellow}.\n:::",
			"::: {.success}\nSuccess: x\n[the `db` step because [y]{.red}]{.yellow}.\n:::"},
		{"list item", "1.  one\n    [a\n    b]{.green} c", "1.  one\n    [a b]{.green} c"},
		{"open bracket never closes", "a [ b\nc\nd [e]{.red}", "a [ b\nc\nd [e]{.red}"},
		{"no join across blank line", "a [b\n\nc]{.red}", "a [b\n\nc]{.red}"},
		{"no join in a code fence", "```\na [b\nc]{.red}\n```", "```\na [b\nc]{.red}\n```"},
		{"no join into a heading", "a [b\n# c]{.red}", "a [b\n# c]{.red}"},
	}
	for _, c := range cases {
		if got := joinSpanLines(c.in); got != c.want {
			t.Errorf("%s:\ngot  %q\nwant %q", c.name, got, c.want)
		}
	}
}

// TestMayWrap checks which lines joinSpanLines looks past: it reads the rest of
// the paragraph for each, which takes seconds when every line has a link.
func TestMayWrap(t *testing.T) {
	for line, want := range map[string]bool{
		"plain": false, "a [link](http://a.b/c) and [x]{.red} here": false, "[ ] task [^1]": false,
		"a [link": true, "[a](http://a.b": true, "[a]{.red": true, "[a](b \"title": true, "[a `]` b": true, "[a `b] c": true,
	} {
		if got := mayWrap(line); got != want {
			t.Errorf("mayWrap(%q) = %v", line, got)
		}
	}
}

func TestSpanAcrossLinesRenders(t *testing.T) {
	in := "::: {.success}\nSuccess: the deploy finished. All steps completed except\n[the `db` step, where migration `0042_orders` was skipped\nbecause [index `idx_orders_customer` failed to build]{.red}]{.yellow}.\n:::\n"
	out, _ := process(in)
	shown := colored(out)
	if strings.Contains(shown, "{.red}") || strings.Contains(shown, "{.yellow}") || strings.Contains(shown, `\[`) {
		t.Errorf("span markup shown raw:\n%s", out)
	}
}

// TestFindingLines checks a finding names its line of the reply, whatever the
// tools added or redrew before it.
func TestFindingLines(t *testing.T) {
	wide := "| " + strings.Repeat("c | ", 60) + "\n> |" + strings.Repeat(" - |", 60) + "\n> | " + strings.Repeat("1 | ", 60)
	in := "Text:\n- ```sh\n  ls\n  ```\n- two\n\n> | a | b |\n> |---|---|\n> | " + words(40) + " | x |\n>\n> [x]{.teal}\n>\n> " + wide + "\n\n2. [y]{.navy}\n"
	_, found := process(in)
	want := map[int]bool{11: true, 13: true, 17: true}
	for _, f := range found {
		if f.Tool == "agent1-paint" && !want[f.Line] {
			t.Errorf("wrong line: %+v", f)
		}
		if f.Tool == "agent1-paint" {
			delete(want, f.Line)
		}
	}
	if len(want) > 0 {
		t.Errorf("lines with no finding: %v in %+v", want, found)
	}
}
