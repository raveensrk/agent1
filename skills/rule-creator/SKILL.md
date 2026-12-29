---
name: rule-creator
metadata:
  scope: global
description: "Create or change a rule for AI agents: draft it, search the other rules for a clash or a repeat, find out if it is deterministic (then it becomes a check, not a rule), have judge2 score it, fix it, and save it only after the user's yes to the exact text. Close calls get a second opinion from two other AI models. Use every time text in a rule file (AGENTS.md, CLAUDE.md, docs/rules/) is about to be added or changed, when the user says add a rule, make this a rule, from now on, change that rule, or runs /rule-creator."
argument-hint: "[the rule, in your own words]"
---

# Rule creator

Turn what the user wants into a good rule, and save it only after a yes.

## Steps

1. Draft: write the rule from the user's words and keep its meaning. The draft
   stays in the chat, never in the file. No rule given, or its meaning is not
   clear: ask first.
    - The draft replaces old rules: under it, list each old rule as kept,
      changed or dropped, so the user sees what goes.
2. Search the other rules with `rg -i`, over agent1's `docs/rules/`, agent2
   and the repo's own rules, for a clash or a repeat. A similar rule exists:
   change that one instead of adding a second.
3. Type and score: use [judge2](../judge2/SKILL.md), its steps 1 to 5 with its
   section [A rule](../judge2/SKILL.md#a-rule). Skip its Rounds: no subagent
   and no commit.
    - Deterministic: stop. Suggest the check to write, or name the one that
      exists, and ask.
    - Mixed: split it. The deterministic part becomes a check, the rest goes
      on.
    - Not a pass: fix the gaps once and score it again.
4. Second opinion, only on a close call: the type is not sure, or it still
   does not pass. Take personal details out of the draft, then run
   [rule_gate](scripts/rule_gate) `second-opinion` with it on stdin. It asks
   two models, Sol and Neon, which do not see the first score. A model that
   cannot be reached is named, and you go on without it.
5. Pick the file: [Where it goes](#where-it-goes).
6. Show the user the file, the old text, the new text, the type, and every
   score with its why, plus the cost of a second opinion. Opinions that
   disagree are the user's to decide. Wait for a yes to the exact text.
7. After the yes, run `rule_gate approve` with the final text on stdin, save
   it, lint it with [lint.py](../../harness/lint.py) and commit. A hook
   refuses the save and the commit of text that was not approved.

No user to ask: never run `approve`. Give the draft and its score in the
report, and leave the file alone.

## Where it goes

A path the user named wins. Else:

- True only in one project: its `docs/rules/`, or its `AGENTS.md` when it has
  none. `CLAUDE.md` in a project only points to `AGENTS.md`.
- A change to a rule that exists: its own file. It sits in a shared file: move
  it to its own file, unless its meaning stays the same.
- New, for everywhere: a trial rule, `experimental/<name>.md` in agent1's
  `docs/rules/`.
- Private, or true only on the user's machines: `~/repos/agent2/AGENTS.md`.

In a `docs/rules/` folder each rule is its own file, named after what it says.
[experimental.md](../../docs/rules/experimental.md) says how files are named,
where they are `@` imported and where a promoted rule moves. Add the import in
the same commit.

Never a file only one harness reads (`~/.claude/CLAUDE.md`,
`~/.codex/AGENTS.md`, `~/.pi/agent/AGENTS.md`): the others would miss the
rule, and an install overwrites it.

## Improve this skill

When: after the user's yes or no in step 6. Judge this skill, not the rule.
Signals, from this run only. No signal: say nothing. One suggestion a run.

1. The user said no to a draft that passed, or reworded it.
2. The user changed the type, or the file it goes to.
3. A clash or a repeat turned up that step 2 missed.
4. A second opinion changed nothing, or was missing when the user wanted one.
5. The hook refused text the user had said yes to.

Every suggestion follows
[skill_improvement.md](../../docs/rules/skill_improvement.md). Read it first.
Change nothing without a yes.

No user to ask: never ask and never edit. Leave the `Skill note:` line that
file describes.

Where it goes: this file, or [judge2](../judge2/SKILL.md) for a factor.
