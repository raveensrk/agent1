---
name: idk
metadata:
  scope: global
description: A second name for the ask-simple skill. Use when the user runs /idk, or says idk, I don't understand, or explain simpler.
---

# idk

"I don't understand. Explain simpler."

This skill is a stub: it holds no steps of its own. Read
[../ask-simple/SKILL.md](../ask-simple/SKILL.md) in full and follow it, as if
the user had run `/ask-simple`. Start with its step 1: say the last reply
again in plain words.

## Improve this skill

When: after the run. Signals, from this run only. No signal: say nothing.

1. The agent did not open the ask-simple skill, or followed only part of it.
2. The user typed `/idk` and wanted something other than ask-simple's steps.
3. A trigger phrase in the description fired when the user did not want it.

A signal about the steps themselves belongs to ask-simple's own
`Improve this skill` step, not here. Every suggestion follows
[skill_improvement.md](../../docs/rules/skill_improvement.md). Read it first.
Change nothing without a yes.

Where it goes: this file, or `../ask-simple/SKILL.md` for the steps.
