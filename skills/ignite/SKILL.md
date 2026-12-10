---
name: ignite
metadata:
  scope: global
description: Print the machine map - every git repo under ~/repos and ~/dot and every ~/icloud folder with a purpose.txt, each with its purpose - to refresh it mid-session. Use when the user runs /ignite, or says show the machine map, refresh the map, which repos do I have.
---

# Ignite

The machine map is added at session start by a hook (Claude Code, Codex)
or an extension (pi). This skill prints it again on request, fresh from
disk: after a new repo, a new `purpose.txt`, or a compact that lost it.

## 1. Run

```sh
~/repos/agent1/scripts/ignite.sh --map
```

Read only. It takes about 2 s. If it fails, run
`~/repos/agent1/scripts/ignite.sh --help` and report the error.

## 2. Show

Show the output to the user as it is, in a `text` block. Then say how many
folders it lists, and name any marked `(no purpose.txt)`.

Follow the map header: read a folder's `AGENTS.md` (in Claude Code, its
`CLAUDE.md`) only when the task touches that folder.

## 3. Improve this skill

When: after the map is shown. Judge this skill, not the map.

Signals, from this run only. No signal: say nothing. One suggestion a run.

1. The user asked for a folder the map does not list.
2. The script failed or took over 10 s.
3. The user asked for the map in another shape (filtered, shorter).

Every suggestion follows
[skill_improvement.md](../../docs/rules/skill_improvement.md). Read it first.
Change nothing without a yes.

Where it goes: this file, or `scripts/ignite.sh` when the map itself is
wrong.
