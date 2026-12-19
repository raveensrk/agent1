---
last_reviewed: 2026-12-01
---

# Skill improvement

How a skill improves itself. Every skill in agent1 and agent2 has an
`Improve this skill` step that links here. The skill says when it reviews,
what counts as a signal and where a change goes. This file says how every
suggestion is handled.

[skill_improve_step.py](../../harness/checks/skill_improve_step.py) decides
which skills carry the step: each `SKILL.md` in agent1 and agent2, and each
new one in any repo. Archived ones are left out. It also keeps the step out
of the description, which loads into every session.

## A new skill

Every skill created from 2026-12-01 on, in any repo and for any harness, is
self-improving from its first commit:

- Write its `Improve this skill` step with the skill, not later: When, 3 to 5
  signals that fit this skill, the link to this file, and Where it goes.
- A signal is something seen in one run that says the skill was wrong: a
  correction, a rejected result, a step that failed. Never "anything to
  improve".
- Outside agent1, link this file as
  `~/repos/agent1/docs/rules/skill_improvement.md`.
- A skill made before that date in another repo gets the step when it is next
  edited, after a yes.

## When a skill speaks

- Only on a signal its step lists, seen in this run. No signal: say nothing,
  not even "nothing to improve".
- One suggestion a run, unless the skill's step gives another number.
- A session-wide improvement note still runs beside it.

## Steps

Every suggestion takes these steps:

1. Show what went wrong, the evidence from this run, and the exact edit as a
   diff: which file, what changes.
2. Ask in plain text. Change nothing without a yes.
3. On a yes, make the edit and commit it in this skill's repo. No push.
4. Change or replace a line before adding one. Never record a one-off
   preference as a rule.

## No user to ask

A skill run by another agent, or by an Ishikari ant, cannot ask. It never
edits a skill. It leaves one line, in the notes, detail or summary it already
returns, and nowhere else:

```text
Skill note: <skill name> - <what went wrong> - <the edit to make>
```

Whoever can reach the user takes it from there with the steps above: the
parent session. A reply with no free text field carries no note. Ishikari's
ants return the note in an optional `skillNote` JSON field instead, and
Ishikari files the merged notes as tasks after its retrospective.

## Read-only skills

A skill that promises to change nothing promises it for the work it looks
at: the code it scores, the session it reviews, the store page it reads.
Editing its own `SKILL.md` after a yes is not part of that promise.

## Improve this rule

This rule improves itself the same way a skill does.

When: each time a suggestion made under this file gets its yes or no. Judge
this file, not the skill. Signals, from that suggestion only. No signal: say
nothing. One suggestion a session.

1. The user said no because the suggestion was a one-off, vague or already
   covered: the steps let a bad suggestion through.
2. The user asked what the diff meant, or what would change: step 1 was not
   clear enough.
3. A skill spoke with no signal, or stayed silent on a clear one.
4. A `Skill note:` line was lost, or reached the user in a shape that could
   not be acted on.
5. The user gave a rule for every skill's self-review that is not written
   here.

How: the steps above, with two additions.

- The diff is shown in full, old lines and new lines, never a summary of it.
- This file changes every skill, so the question says that in plain words,
  and names how many skills it reaches.

Where it goes: this file. A change to what the step must contain also goes in
[skill_improve_step.py](../../harness/checks/skill_improve_step.py), with its
test.
