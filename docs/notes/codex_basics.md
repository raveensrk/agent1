# Codex Basics

This file is reusable guidance for working with Codex in any repo.

## What Codex Is Good At

Use Codex when you want help with:

- planning a change before touching files
- editing code or docs
- reviewing code for bugs and risks
- searching a repo and explaining how it works
- running commands and summarizing the results
- turning rough ideas into clearer tasks

## How To Ask For Work

Good prompts usually include:

- the goal
- the relevant files or folders, if you know them
- what not to change
- how much autonomy you want
- how you want the answer back

Example:

```text
Update the docs to separate reusable guidance from repo-specific guidance.
Keep project rules in AGENTS.md.
Put reusable guidance under docs/shared.
Show me the final structure and what changed.
```

## Useful Prompt Patterns

Ask for a plan:

```text
Make a plan before editing anything. Inspect the repo first.
```

Ask for direct execution:

```text
Implement this end to end. Make reasonable assumptions and tell me what you changed.
```

Ask for a careful review:

```text
Review these changes for bugs, regressions, and missing tests.
Focus on findings first.
```

Ask for a safe rewrite:

```text
Rewrite this file, but preserve all repo-specific rules and keep the result shorter.
```

## How To Steer Codex Better

- Name the file if you know it.
- Say whether you want planning, implementation, or review.
- Give constraints early, especially "do not change X".
- If the repo has special rules, say "follow AGENTS.md".
- If you want small steps, say so.
- If you want Codex to decide details, say "make reasonable assumptions".

## When To Be More Specific

Be more specific when the task could change:

- business logic
- file placement
- names and wording
- data safety
- accounting or financial meaning

If ambiguity changes the outcome, give the missing rule up front.

Keep new helper scripts small and store them in `scripts/` by default.
Generate small helper scripts when the task is likely to repeat or is error-prone to do manually.
Before creating a new helper script, check whether an existing script can be extended safely.

## LIST_TASKS

Rules:

1. Accepted task names are `LIST_TASKS`, `LIST`, and `LS`.
2. Return only task names and supported inline options.
3. Output exactly one task per line.
4. Do not include explanations, descriptions, summaries, or extra prose.
5. Use canonical task names in the output, even when invoked via an alias.

## Script Conventions

Bash scripts should:

- use `#!/usr/bin/env bash`
- quote paths with spaces
- stay simple and easy to inspect

If helper scripts are updated, run them once to confirm hard-coded paths still resolve.

