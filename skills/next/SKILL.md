---
name: next
metadata:
  scope: global
description: After a task ends, ask "What next?" about this session's work, list up to 5 next steps best first, each with why and size, let the user pick one in a question dialog, then do it. After the run it reviews itself and suggests an edit to this skill on a clear miss, applied after a yes. Use when the user says what next, what now, what is left, any follow-ups, or runs /next.
---

# What next?

Run only when the user types `/next`. Never on your own.

## 1. Look

- Source is this session only: the conversation and the work done in it.
- Read-only checks are fine: `git status`, `git diff`, quick file reads.
- Write nothing, run nothing that changes state.

## 2. Find items

Count these kinds, nothing else:

1. Unfinished - left half done, skipped, or not verified.
2. Risk - bug, edge case, missing test the work exposed.
3. Follow-up - natural next work the task turned up.
4. Ship - commit, push, open PR, update docs.

No fresh ideas unrelated to this session's work.

## 3. Rank

- Unfinished first, then risk, follow-up, ship.
- Inside a kind, most useful first.
- Up to 5 items. Fewer if fewer are real. Never pad.

## 4. Show

If nothing is left, say one line: `Nothing next - task complete.` Stop.

Otherwise ask with the question tool (Claude Code: `AskUserQuestion`).
Each option:

- label: one-line action, imperative.
- description: why it matters, then size - `small`, `medium` or `large`.

The tool holds 4 options. With 5 items, print the fifth above the dialog; the
user picks it through "Other".

## 5. Do

- Do the picked item in this session.
- When done, go to step 6. Do not offer another list; the user runs `/next`
  again.
- A pick that changes something outside the repo (push, post, send) still
  follows the usual confirm rules.

## 6. Review this skill

Runs after the picked item is done, or when the dialog was closed with no
pick. Not after `Nothing next`. Judge this skill, not the work. Speak only on
a hard signal from this run:

1. The user picked "Other" - the list missed the real next step.
2. The user picked option 3 or lower - the ranking was off.
3. A listed item was already done or not real.
4. The size label was off by a full step, e.g. `small` that ran `large`.
5. The user corrected an item, or closed the dialog with no pick.

No signal: say nothing. On a signal:

1. Print the signal, its evidence from this run, and one exact edit to this
   file as a diff.
2. Ask `Apply` or `Skip` with the question tool. Skip changes nothing.
3. Apply: edit this file and commit it in its repo. No push.
4. Change or replace a line before adding one. Keep this file within 80
   lines.

Any line here may be changed this way, this step included. This review
covers this skill only; a session-wide improvement note still runs beside it.
