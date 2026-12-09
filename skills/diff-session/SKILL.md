---
name: diff-session
metadata:
  scope: global
description: Show every change this Claude Code session made, across every repo it touched - its commits by default, or its uncommitted changes - in delta in a Rex split. Use when the user says diff this session, what did this session change, show the session diff, or runs /diff-session.
---

# Diff this session

Run only when the user asks. It changes nothing: it reads git and the
transcript, and writes one `.diff` file under `~/tmp/diff-session/`.

## 1. Run

Session id: `${CLAUDE_SESSION_ID}`. If that line still shows the literal
`${...}` text, read the id from the newest file name in
`~/.claude/projects/*/` whose content holds this session's first prompt.

| User says                   | Command                                   |
| --------------------------- | ----------------------------------------- |
| `/diff-session`             | `diff_session --session <id>`             |
| `/diff-session uncommitted` | `diff_session uncommitted --session <id>` |

`diff_session` is `~/repos/agent1/skills/diff-session/diff_session`. Its
`--help` says how it finds commits and repos. Outside Rex it prints the diff
instead of opening a split.

Tests: `timeout 60 python3 -m unittest
skills/diff-session/test_diff_session.py`, from the repo root.

## 2. Report

Paste the summary lines it printed (one per repo) and the `.diff` path.
Do not paste the diff itself; it is open in the split. Say `q` closes it.

## Improve this skill

When: at the end of each run. Signals, seen in this run only:

1. The user named a commit or file this session changed that the diff left
   out.
2. The diff held a commit or repo another session made.
3. The split failed to open, or `delta` showed it unreadably.
4. The session id was not substituted and the fallback picked the wrong
   transcript.

How: [skill_improvement.md](../../docs/rules/skill_improvement.md).
Where it goes: this file, or the matching part of `diff_session`.
