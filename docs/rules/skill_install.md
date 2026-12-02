---
last_reviewed: 2026-12-02
---

# Skill install

How a tool installs the skill that teaches agents to use it. Read it when a
CLI or app ships a `SKILL.md`, or when its install step is written or changed.

The reference is Rex: `rex skill setup` and `rex skill show`. Do it the way
Rex does unless the user says otherwise.

## The rule

A tool installs a stub, never the guide.

- The stub is a small `SKILL.md`: the skill's front matter (`name`,
  `description`) and one instruction, to run a command of the tool and follow
  the guide it prints. Rex: `rex __internal skill`. task-router-2:
  `task-router-2 skill show`.
- The guide is carried in the tool and printed by that command. A new build
  changes what agents read, with no reinstall.
- The stub also says what to do when the command fails, because the installed
  tool may be older than the stub: fall back to the tool's `-h`.
- Why: a copied guide goes stale without a sign. On 2026-12-02
  task-router-2's installed copy was from 2026-11-18, its source from
  2026-11-30, and nothing flagged it.

## What the install step does

- Writes the stub into each agent's skills folder: `~/.claude/skills/<name>`
  for Claude Code, `~/.agents/skills/<name>` for pi, Codex and the rest. A
  real copy, never a symlink.
- Marks the copy as its own. Rex marks the stub itself (`rex-stub: "2"` in the
  front matter and an "Installed by" comment); task-router-2 keeps a marker
  file beside it.
- Leaves alone a skill of the same name it did not install, and reports it.
  Replacing one takes an explicit force.
- Is safe to run again, and then updates a copy an older version installed.
- Has a dry run that prints the plan and writes nothing.
- Has a remove step that takes away only its own copies.

## What the tool offers

| Need            | Rex                 | task-router-2                            |
| --------------- | ------------------- | ---------------------------------------- |
| Install         | `rex skill setup`   | `task-router-2 skill install`            |
| Remove          | `rex skill remove`  | `task-router-2 skill uninstall`          |
| Print the guide | `rex skill show`    | `task-router-2 skill show`               |
| What is there   | `rex skill status`  | `task-router-2 skill install --dry-run`  |

## Limits

- The front matter is still a copy. A changed `name` or `description` needs
  the install step again; say so where the skill's source is edited.
- A session-start hook, which Rex also installs, is not part of this rule.
  Add one only when the tool has something to tell every session.

## Checking it

After a change to the stub or the guide, hand the installed `SKILL.md` alone
to a fresh agent in a sandbox and have it do one real task. It passes when
the agent runs the guide command and finishes with no other source.
