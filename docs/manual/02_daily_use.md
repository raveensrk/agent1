# Daily use

Once installed, agent1 mostly works without being asked. This chapter says what
you see and what you can type.

## Sessions

Every new session starts with the rules already in its prompt: the rules entry
page, the list of topic files with when to read each, and the trial rules. You
do not need to tell the agent to read them. When you edit a rule, start a new
session to see it (pi picks it up on its next request).

While you work:

- A command that is known to hang (a recursive grep, an unbounded
  `curl | sh`) is refused, with the command to use instead.
- An edit whose old text is not in the file exactly once is refused, with the
  nearest text shown.
- Two failed tool calls in a row bring one line offering to learn from the
  failure.
- When the agent stops, the files it edited are linted, and new findings send
  it back to fix them, at most three times a session.
- A question the agent asks you is scored for format and plain words; a
  weak one is rewritten, at most twice, then shown with its score.

## Slash commands

In pi:

| Command                           | What it does                                                     |
| --------------------------------- | ---------------------------------------------------------------- |
| `/telegraph on`, `off`            | Turn the short telegraph voice on or off                         |
| `/<prompt name>`                  | Paste a prompt template from [the prompts](../prompts/README.md) |

`/telegraph on`, `off` and `status` work in Claude Code too, on the same
switch as pi. It is off by default and stays as set for every new session.

While it is off, replies copy your own writing style, the trial rule "Talk
like me". Claude Code reminds the agent of the voice in force on every
prompt; the reason is in
[How rules load](../design/02_how_rules_load.md#the-talk-like-me-voice).

In Claude Code, `/paint on`, `off` or `status` switches the reply
painter: bat colors each reply as Pandoc Markdown. It
needs `bat` and the `agent1-paint` program that `install.py` builds; without
either, replies show unpainted. `agent1-paint --help` has the rest. pi and
Codex have no way to repaint a reply, so they are not painted.

In Claude Code, `/quiet-tools` shows each tool call as 1 line and
`/quiet-spinner` hides the numbers around the spinner. Bare, each lists its
parts; add a part and `on` or `off` to switch it. `ctrl+o` shows everything.
While Claude Code's task list has open tasks, the spinner's numbers come back.
The setting `showTurnDuration` hides the line after a turn, in `ctrl+o` too.

Claude Code 2.1.337 ignores what a `MessageDisplay` hook returns, so the
plugin no longer registers one; the painting is drawn by the paint-reply mod
([README](../../mods/paint-reply/README.md)): it redraws each reply block in
place, and `/paint-pane` shows the last reply in a pane.

The painter renders a reply rather than only coloring it:

1. The Markdown markers are hidden: `**`, `*`, backticks, `~~`, `==`, a quote's
    `>`, a div's `:::` lines and the backslash of an escape. A link shows its
    text, then its URL dim in brackets. Code blocks keep everything as written.
2. Each heading sits in a box that gets lighter as the level goes down: a wide
    double box with a fill for level 1, down to a dashed box for the fourth
    level. A heading's `{#id .class}` attributes show dim after its title.
3. A pipe table is padded by its rendered width, so its columns still line up
    once the markers are gone. One wider than 80 columns has its cells
    wrapped, and a URL too long for its cell moves to a numbered line under
    the table. Column alignment such as `--:` is kept.
4. A quote shows its inside, such as a list, a table or code, as it looks
    outside one, behind one bar for each level of quoting.

`/paint markers show` puts the markers back, and `/paint markers hide`
hides them again; `/paint status` says which is on.

`/paint show` prints every Pandoc Markdown example raw, then as itself, as a
reply; `/paint show lists` prints one group, and `/paint show --html` opens
the raw-beside-painted web page.

`/paint selftest` checks the render end to end in a new Rex tab, so this
chat stays short: a second Claude there prints the examples, photographs
them, has a subagent score them with
`/agents:judge2` for appearance and correctness, fixes what fails and runs
again, up to 5 rounds, then reports in that tab. Keep that tab in front
until it reports, as the pictures take the whole screen; they stay in
`~/tmp/paint_selftest/`.

## Skills

Skills load on demand when a task matches their description, or by name: in
Claude Code as `/agents:<skill>` (for example `/agents:next`), in pi as
`/skill:<skill>`. The list is in [skills/index.md](../../skills/index.md).

## Comparing harnesses and repos

`agent1-features` shows each customization side by side in Claude Code, pi
and Codex: ✅ working, ⚠️ broken, ❌ missing, ⛔ can't, ➖ not wanted. Each
feature and its parts are listed in
[harness/features.toml](../../harness/features.toml); add a feature there.

| You want                         | Run                                  |
| -------------------------------- | ------------------------------------ |
| Every feature in every harness   | `agent1-features`                    |
| One feature, parts and tests     | `agent1-features question-judge`     |
| What two repos give each harness | `agent1-features --compare R1 R2`    |

The `/agents:features` skill runs it for a question in plain words, such as
"is the question judge in Codex?". `agent1-features --help` has the rest.

## The self-improvement line

agent1 calls itself Optimus Prime. When a task ends it looks back for one way to
improve agent1, and if it finds one it ends its reply with a line like:

```
Optimus Prime: add a check for X, in harness/checks/
```

The same line is logged, dated, in
[self_improvement.md](../notes/self_improvement.md). Nothing changes until you
say yes.

______________________________________________________________________

[Previous: Install](01_install.md) · [Next: Add a rule](03_add_a_rule.md)
