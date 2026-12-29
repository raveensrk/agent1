# Add a rule

A rule is plain Markdown in [docs/rules](../rules/README.md). Before you write
one, ask whether a program could decide it; if so, write a check instead
([Add a check](05_add_a_check.md)) and keep only the judgement in prose.

## Try it first

New rules start in [experimental.md](../rules/experimental.md). Ask a session to
add one, or say yes when a session proposes one. Every session loads the file
whole, so the rule is live at once. Only you move it out:

- It holds up: move its file into the folder of the topic it belongs to.
- It does not: delete it. Git keeps the record.

## How a draft is judged

Say what you want, or run `/agents:rule-creator`. The
[rule-creator skill](../../skills/rule-creator/SKILL.md) writes the draft and
has [judge2](../../skills/judge2/SKILL.md#a-rule) score it before it is saved:

- A deterministic rule, one a program can decide, becomes a check instead.
- A close call also gets a second opinion from two other models, which costs
  a little money and sends them the draft.
- You see the old text, the new text and every opinion, and nothing is saved
  before your yes.

A hook holds a session to it: new rule text you have not said yes to is
refused, on save and on commit. A typo fix passes, and so does a rule you type
and commit yourself.

## Make it permanent

- Each new rule is its own file, named after what it says. Move it from
  `experimental/<name>.md` to the folder of the topic it fits, such as
  `git/no_push.md` for commits.
- Move its `@` import too, from the end of `experimental.md` to the end of the
  topic file, here `git.md`.
- Old rules stay in their shared files until their meaning changes.
- A new topic file needs a line in the [rules entry page](../rules/README.md)
  saying when to read it. If it must be read at session start, add it to the
  topic list in the rules context extension too, so the prompt names it.
- Machine-specific rules go in the private agent2 repo, not here.

Start a new session to load it.

______________________________________________________________________

[Previous: Daily use](02_daily_use.md) · [Next: Add a skill](04_add_a_skill.md)
