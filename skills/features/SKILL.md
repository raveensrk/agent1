---
name: features
metadata:
  scope: global
description: Compare the user's own customizations across Claude Code, pi and Codex - which are working, broken, missing, impossible or not wanted in each harness - or what two repos give each harness, with the agent1-features CLI. Use when the user asks is feature X in pi or Codex too, which harness is missing what, compare my harnesses, compare two repos such as agent1 and engineering, or runs /features.
---

# Features

Run the CLI and answer from its output. Never answer from memory: the
harnesses change, so each question gets a fresh run.

1. One feature named: `agent1-features FEATURE`. All of them, or a
   harness gap list: `agent1-features`. Add `--no-test` only when the user
   wants it fast.
2. Two repos named ("compare agent1 and engineering"): `agent1-features
   --compare REPO1 REPO2`; `--all` only when the user wants the rows that
   are the same too. A ⚠️ row means both repos give that skill name to one
   harness: say it may load twice.
3. Not sure of the feature id: run `agent1-features --json --no-test` and
   match the user's words against each feature's `about`.
4. Show the table or the detail as the CLI printed it, in a `text` block,
   then 1 to 3 lines on what it means: what is broken, and what is missing
   where it could be added.
5. A cell under Unknown, or a feature not in the registry: say so, and offer
   to add it to `~/repos/agent1/harness/features.toml`.
6. Change nothing else without a yes. Filling a gap is a separate task.

`agent1-features` not found: run `~/repos/agent1/install.py --apply`, or
read `agent1-features --help`.

## Improve this skill

When: after the answer. Judge this skill, not the harnesses.
Signals, from this run only. No signal: say nothing. One suggestion a run.

1. The user said a state was wrong, with evidence.
2. The user's words matched no feature id and the skill guessed.
3. The user asked for a view the steps do not give.

Every suggestion follows
[skill_improvement.md](../../docs/rules/skill_improvement.md). Read it first.
Change nothing without a yes.

Where it goes: this file.
