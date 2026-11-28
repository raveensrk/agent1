# Prompting Guide

This file is reusable guidance for writing better prompts for Codex.

## A Simple Prompt Template

Use this shape:

```text
Goal:
Context:
Constraints:
Files:
Output:
```

Example:

```text
Goal: Reorganize the docs.
Context: I want reusable Codex guidance separate from project-specific finance rules.
Constraints: Keep AGENTS.md repo-specific. Do not lose any task guardrails.
Files: AGENTS.md, docs/, inbox.md
Output: Make the edits and summarize the new structure.
```

## What Makes A Prompt Strong

A strong prompt usually has:

- a clear end state
- enough context to avoid guessing
- explicit constraints
- the right level of autonomy

## Weak Vs Strong Examples

Weak:

```text
Organize my docs.
```

Stronger:

```text
Reorganize the docs so reusable Codex guidance is separate from repo-specific finance rules.
Keep AGENTS.md short and project-specific.
Create shared docs under docs/shared.
Add an inbox.md note for future ideas.
```

## Useful Add-Ons

Add one or more of these when helpful:

- `Inspect first, then edit.`
- `Do not make changes yet; give me a plan.`
- `Implement it end to end.`
- `Be conservative and ask only if ambiguity affects correctness.`
- `Keep the answer concise.`
- `Show file references in the summary.`

## Good Prompt Recipes

For planning:

```text
Inspect the repo and propose a concrete plan.
Do not edit files yet.
```

For implementation:

```text
Implement the agreed plan.
Preserve existing behavior unless I asked for a change.
```

For docs work:

```text
Rewrite this doc to be shorter, clearer, and easier to reuse in other repos.
Keep all repo-specific rules intact.
```

For bookkeeping work:

```text
Check existing account names first.
Draft balanced entries before editing the ledger.
Ask if account choice or transaction meaning is ambiguous.
```

## A Few Practical Tips

- Start with the outcome you want, not the backstory.
- Mention files and paths when you know them.
- Say what success looks like.
- Split big work into plan, implement, and review if you want tighter control.
- If you want to learn, ask Codex to explain why it chose a structure or prompt style.

## Prompt Clarity Rule

If the user's prompt is ambiguous, ask follow-up questions before proceeding.
Ask the smallest number of concrete questions needed to continue safely.
Keep communication simple and concise.
Do not give information in bulk.
Always ask one question at a time.
Follow KISS philosophy: Keep it simple stupid.
