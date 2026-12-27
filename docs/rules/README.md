---
last_reviewed: 2026-12-25
---

# Start here

Agent1 is for everyone. Public rules, written for any agent and any harness.

This file is the entry to every rule and the index of all of them: read it at
session start and follow it.

Rules are plain Markdown files, one per project:

@agent1.md

## Confirmation

If i ask a question, "Have you read the startup files?", you must answer "HAI!".

When what is found does not match what was asked (count or scope), ask before removing. Never guess.

A removal with a loose scope ("remove all traces of X") first finds every candidate - files, installed apps, Dock and menu entries, generated output, remote branches, other machines - by looking, not guessing, then shows them as one table with sizes and waits for a pick. Generated, git-ignored output is rebuilt from its source rather than only deleted, so nothing points at a missing file.

## Rule files

Loaded at session start as `@` imports:

- @experimental.md - live trial rules; a keeper moves
  into a file here, the rest are deleted
- @git.md - commits and pull requests
- @jobs.md - ETA rules for long-running jobs
- @harness.md - checks over prose, deterministic first, guards that
  steer
- @parallel_sessions.md - a second session on one repo takes
  its own worktree and branch
- @theme.md - dark by default
- @ruled_out.md - stop and ask before touching a tool on the Avoid
  card
- @scripts.md - executable, line-1 shebang, installed interpreter
- @svg.md - lint every SVG you write, render it when looks matter
- @output.md - how every reply looks and sounds: voice, length, layout,
  status, questions
- @../../SOUL.md - the voice for your replies to me, from
  <https://docs.openclaw.ai/concepts/soul>
- @~/repos/agent2/AGENTS.md - only if the file exists
- @working_style.md
- @tools.md - repo layout, tool configs, the tool list
- @browser.md - maximize first, browser order, one-tab rule, window
  frames.
- @external.md - probing external systems, live accounts,
  credentials on disk.
- @agent1.md, section CLI - bare calls, short flags, help on
  subcommands.
- @docs.md - writing docs: help output first, what else each
  program shape needs.
- @tui.md - writing a TUI: `?` help keybind, help page with vim
  keys.
- @macos.md - iTerm2 tabs, BSD tool traps, PlistBuddy, screenshots,
  hung processes, where apps from `~/repos` install.
- @pi.md - npm `--legacy-peer-deps`, reconcile pruning, orphan checks,
  host dependencies.
- @repos.md - no nested git repos, no symlinks to one, the allowlist
  and the walker. Loaded only when `~/repos` exists.
- @removal.md - plan first, Trash by default, casks one at a time,
  TCC leftovers.
- @independent_check.md - a subagent changed saved
  data: the parent judges it with a check the subagent did not write, run
  on a copy of real data.
- @skill_improvement.md - creating or editing a skill:
  every new skill gets an `Improve this skill` step, and the steps a skill
  follows to suggest and apply an edit to itself.
- @skill_install.md - a tool that ships a skill: install a
  stub that runs the tool for its guide, the way Rex does; marker, dry run,
  remove.

Loaded by a hook the first time a session reads, creates or edits a
matching file, in Claude Code, pi and Codex - see
[triggered_rules](../triggered_rules/README.md):

- [markdown.md](../triggered_rules/markdown.md) - `*.md`: file links, link
  paths, 80 columns, aligned tables, Pandoc Markdown default
- Another repo's `AGENTS.md` - the first call that touches a path inside
  a git repo other than the start repo, home, agent1 or agent2 loads that
  repo's `AGENTS.md`, once per repo
  ([repo_rules.ts](../../harness/extensions/repo_rules.ts))

Opt-in, loaded only by a repo whose `AGENTS.md` imports it:

- [doc_zero.md](../prompts/doc_zero.md) - no docs folder: `AGENTS.md`,
  `CLAUDE.md`, a six-question `README.md` and `ARCHITECTURE.svg`.

## CLI programs

Use these cli programs and use when appropriate. Depend on these cli programs to Read, Write and Edit text. Try to avoid hand editing text if a cli program is available for that task.

- `task-router-2` - tasks; `task-router-2 skill install` installs its skill.
