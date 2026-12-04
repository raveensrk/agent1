---
last_reviewed: 2026-11-02
---

# Harness

The harness is everything around the model that turns a rule into a signal:
checks, generators, hooks and guards. Prose is the fallback, not the default.
The quadrants and the check contract live in
[Harness checks](../design/04_harness_checks.md); the commands in
[Add a check](../manual/05_add_a_check.md).

- A rule a check can decide belongs in a check, not in prose. Write it in
  [harness/checks](../../harness/checks), run by [lint.py](../../harness/lint.py), and
  keep the prose rule only if it says something the check cannot.
- Deterministic first, and pick the shape the rule needs: decidable after the
  work, a check, like
  [markdown_list_indent.py](../../harness/checks/markdown_list_indent.py);
  judgement stays prose, never faked with a regex, and Jev only when the answer
  is a label or a score with a threshold. Convert with the
  [determinize](../../skills/determinize/SKILL.md) skill.
- Instruction files stay thin: decisions and routing, nothing else. The file
  names the decision and the program that decides it; the detail lives in an
  on-demand doc or inside the check.
- A mistake that happened twice means a signal is missing, not that a rule was
  too quiet. Ask "how could this be the last time?" and name the check,
  generator or hook that will catch it next time, before you touch rule text.
- A refusal, block or guard always prints the exact replacement command with its
  syntax. Never block without steering; the next attempt must be the right one.
- When code needs a semantic decision (is this a refund request, is this line
  relevant), call Jev for a typed, threshold-able answer instead of asking an
  LLM for JSON. See [typesafe-ai](~/.agents/skills/typesafe-ai/SKILL.md).
