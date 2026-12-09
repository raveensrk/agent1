package main

import (
	"os"
	"os/exec"
	"regexp"
	"strings"
	"testing"
)

// syntaxScopes lists every Pandoc scope the syntax gives, apart from the
// file's base scope.
func syntaxScopes(t *testing.T) map[string]bool {
	data, err := os.ReadFile("bat/syntaxes/Pandoc.sublime-syntax")
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]bool{}
	for _, m := range regexp.MustCompile(`(?m)(?:scope|meta_scope|meta_content_scope|\d+): ([a-z][a-z0-9. -]*)`).FindAllStringSubmatch(string(data), -1) {
		for _, s := range strings.Fields(m[1]) {
			if strings.HasSuffix(s, ".pandoc") || strings.Contains(s, ".pandoc.") {
				found[s] = true
			}
		}
	}
	delete(found, "text.pandoc")
	return found
}

func TestEveryKindHasAnExample(t *testing.T) {
	scopes := syntaxScopes(t)
	named := map[string]bool{}
	for _, ex := range examples(showExamples) {
		for _, s := range ex.Scopes {
			if !scopes[s] {
				t.Errorf("example %q names %s, which the syntax does not give", ex.Name, s)
			}
			named[s] = true
		}
	}
	for s := range scopes {
		if !named[s] {
			t.Errorf("no example in examples/show.txt shows %s: add one", s)
		}
	}
}

func TestExamplesAreRead(t *testing.T) {
	all := examples(showExamples)
	if len(all) < 40 {
		t.Fatalf("read %d examples, want 40 or more", len(all))
	}
	for _, ex := range all {
		if ex.Group == "" || ex.Name == "" || strings.TrimSpace(ex.Text) == "" || len(ex.Scopes) == 0 {
			t.Errorf("example %+v is missing a part", ex)
		}
	}
}

func TestAnsiHTML(t *testing.T) {
	got := ansiHTML("\x1b[1;38;2;255;135;255mA <b>\x1b[0m plain")
	want := `<span style="font-weight:bold;color:#ff87ff">A &lt;b&gt;</span> plain`
	if got != want {
		t.Errorf("ansiHTML = %q, want %q", got, want)
	}
}

func TestEveryExampleIsPainted(t *testing.T) {
	if _, err := exec.LookPath("bat"); err != nil {
		t.Skip("needs bat")
	}
	t.Setenv("HOME", t.TempDir())
	for _, ex := range examples(showExamples) {
		painted, _ := rendered(ex.Text)
		if !strings.Contains(painted, "\x1b[") {
			t.Errorf("example %q came out with no color", ex.Name)
		}
	}
}

func TestShowDryRunWritesNothing(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	if code := showCommand([]string{"--dry-run"}); code != 0 {
		t.Fatalf("dry run exit %d", code)
	}
	if _, err := os.Stat(showPath()); err == nil {
		t.Error("dry run wrote the page")
	}
	if code := showCommand([]string{"--bogus"}); code != 1 {
		t.Errorf("unknown option exit %d, want 1", code)
	}
}

// TestReplyHasNoFindings: the reply Claude repeats must pass the painter's
// own lint, or the Stop hook sends it back.
func TestReplyHasNoFindings(t *testing.T) {
	all := examples(showExamples)
	for _, g := range strings.Split(groupNames(all), ", ") {
		kept, _ := pick(all, g)
		if _, found := process(reply(kept)); len(found) > 0 {
			t.Errorf("group %s: %v", g, found)
		}
	}
	if _, found := process(reply(all)); len(found) > 0 {
		t.Errorf("all: %v", found)
	}
}

func TestADiffHunkLineIsExampleText(t *testing.T) {
	got := examples("@@ Blocks | Diff | x\n```diff\n@@ -1 +1 @@\n-a\n+b\n```\n")
	if len(got) != 1 || !strings.Contains(got[0].Text, "@@ -1 +1 @@\n-a\n+b") {
		t.Fatalf("got %+v", got)
	}
}
