package main

import "testing"

func TestEscapeLeavesColorCodesAndURLsAlone(t *testing.T) {
	got := escape("\x1b[1;38;2;1;2;3m**b**\x1b[0m see https://x.dev/a_b\x1b[0m and a_b")
	want := "\x1b[1;38;2;1;2;3m\\*\\*b\\*\\*\x1b[0m see https://x.dev/a_b \x1b[0m and a\\_b"
	if got != want {
		t.Errorf("escape:\n got %q\nwant %q", got, want)
	}
}

func TestStillOpen(t *testing.T) {
	cases := []struct {
		name   string
		lines  []string
		opener string
		want   string
	}{
		{"opens", []string{"text", "```python", "x = 1"}, "", "```python"},
		{"closes", []string{"x = 1", "```", "after"}, "```python", ""},
		{"tilde does not close backticks", []string{"~~~"}, "```python", "```python"},
		{"fence with a language does not close", []string{"```bash"}, "```python", "```python"},
		{"math opens and closes", []string{"$$", "E = mc^2", "$$"}, "", ""},
		{"math stays open", []string{"$$", "E"}, "", "$$"},
		{"closed then reopened", []string{"```", "~~~sh"}, "```", "~~~sh"},
	}
	for _, c := range cases {
		if got := stillOpen(c.lines, c.opener); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}
