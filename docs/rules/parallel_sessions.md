---
last_reviewed: 2026-12-23
---

# Parallel sessions

- A second concurrent session on one repo takes its own worktree and branch: run
  `/worktree` in that session before it edits anything. One branch per worktree;
  land it on main when the task ends ([Landing a
  Branch](git.md#landing-a-branch)).
- [shared_tree_guard.ts](../../harness/extensions/shared_tree_guard.ts) blocks
  a call once when the tree has fresh changes this session did not make. Stop
  there: find out whose they are before the next edit, and take the worktree
  if another session is live.
- Before you tell the user that a change is not yours, look it up:
  [session_wrote.py](../../skills/learn-from-session/scripts/session_wrote.py)
  `FILE`. An interrupted turn drops out of your view, but its edits stay on
  disk. Say "not mine" only when it answers `no`.

## Briefing an agent

A brief handed to a subagent or a parallel agent starts with
[agent_brief_header.md](../prompts/agent_brief_header.md): its safety, git,
test and report rules, written once. The brief adds the task below it and may
tighten those rules, never loosen them.

@../prompts/agent_brief_header.md
