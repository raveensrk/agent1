---
last_reviewed: 2026-11-30
---

# Skill improvement

How a skill improves itself. A skill with an `Improve this skill` step links
here. The skill says when it reviews, what counts as a signal and where a
change goes. This file says how every suggestion is handled.

Skills that use it: [all-done](../../skills/all-done/SKILL.md),
[next](../../skills/next/SKILL.md),
[docs-to-doorstop](../../skills/docs-to-doorstop/SKILL.md) and
[redesign-ui](../../skills/redesign-ui/SKILL.md).

## Steps

Every suggestion takes these steps:

1. Show what went wrong, the evidence from this run, and the exact edit as a
   diff: which file, what changes.
2. Ask with the question tool. Change nothing without a yes.
3. On a yes, make the edit and commit it in this skill's repo. No push.
4. Change or replace a line before adding one. Never record a one-off
   preference as a rule.

## Changing this file

A suggestion may edit this file. It then changes every skill listed above, so
the diff in step 1 says so.
