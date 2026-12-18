---
name: next
metadata:
  scope: global
description: After a task ends, ask "What next?" about this session's work, list up to 5 next steps best first, each with why and size, let the user pick one, then do it. Use when the user says what next, what now, what is left, any follow-ups, or runs /next.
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
2. Risk - bug, edge case, missing test the work exposed. First of
   these: anything shipped that no check could verify.
3. Follow-up - natural next work the task turned up. When it is a step
   toward something the user is waiting for, name that thing in the label.
4. Ship - commit, update docs. Never a push.

No fresh ideas unrelated to this session's work.
An item that names a machine, account or path checks it first
(`scutil --get ComputerName`, `tailscale status`); never name one from memory.
An item that runs a skill is listed only after reading that skill's rules
against this session's decisions; leave it out when they clash.
Leave out an item the user has passed over twice in this session, unless
they bring it up again.

## 3. Rank

- The item you recommend first. Then unfinished, risk, follow-up, ship.
- Inside a kind, most useful first.
- A large item the user has not asked for goes last.
- Up to 5 items. Fewer if fewer are real. Never pad.

## 4. Show

If nothing is left, say one line: `Nothing next - task complete.` Stop.

Otherwise show the steps as a numbered list, each line the action, why it
matters, and size - `small`, `medium` or `large`. Then follow the
[ask-simple skill](../ask-simple/SKILL.md): one question per item, in
order, asking what to do with it (do it, skip it, or change it).

## 5. Do

- Do the items the user chose in this session, in the order that avoids rework.
- When done, go to step 6. Do not offer another list; the user runs `/next`
  again.
- A pick that changes something outside the repo (post, send) still
  follows the usual confirm rules.

## 6. Improve this skill

When: after the picked item is done, or when the user picked nothing. Not
after `Nothing next`. Judge this skill, not the work.

Signals, from this run only. No signal: say nothing. One suggestion a run.

1. The user asked for a step not on the list - the list missed it.
2. The user picked item 3 or lower - the ranking was off.
3. A listed item was already done or not real.
4. The size label was off by a full step, e.g. `small` that ran `large`.
5. The user corrected an item, or picked nothing.

Every suggestion follows
[skill_improvement.md](../../docs/rules/skill_improvement.md). Read it first.
Change nothing without a yes.

Where it goes: this file, kept within 80 lines. Any line may change this
way, this step included. A session-wide improvement note still runs beside it.
