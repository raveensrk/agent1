# The plugin and the pi package

Each harness has its own way to load code from a folder. agent1 uses each one's
native way, so nothing is copied or linked and the clone is the only copy.

## pi: a local package

The repo is a pi package. Its package manifest carries the `pi-package` keyword
and a `pi` key with three lists:

- `extensions`: every extension in the harness extensions folder, except the
  model picker, which is opt-in.
- `skills`: the skills folder, except its index page.
- `prompts`: the prompts folder, [docs/prompts](../prompts/README.md). pi turns
  each file name into a slash command, so prompt files keep their names
  (hyphens allowed) and the folder's contents page is left out.

pi's settings list the clone under `packages`; pi then loads it live on every
start. The extensions run in process.

## Claude Code: a directory plugin

The repo is also a Claude Code plugin marketplace with one plugin. The
marketplace manifest names the marketplace `raveen-agents` and its one plugin
`agents`, rooted at the repo itself; the plugin manifest gives the plugin's name,
description and version. Claude reads a directory plugin live from the
checkout: an edit loads at the next session start or `/reload-plugins`, with no
update step. Skills appear as `agents:<skill>`.

Install also copies the plugin root, minus `.git`, into Claude's plugin cache
under the marketplace, plugin and version. That copy is not what loads and goes
stale: only a version bump plus an update writes a new one. It still costs disk,
so a plugin root is kept small (measured with claude 2.1.293 and 2.1.294,
2026-10-09).

## The hook wiring

Claude Code does not run pi extensions. Instead the plugin's hook file, which
the plugin manifest names (it sits beside the entry point in the harness, not
in a `hooks/` folder at the root), wires
each Claude hook event to one command-line entry point, which reads the event
JSON on stdin and calls the same exported functions the pi extensions use:

| Claude event                        | Command  | Shared pi extension       |
| ----------------------------------- | -------- | ------------------------- |
| `SessionStart`                      | `rules`  | rules context             |
| `PreToolUse` on Bash and Edit       | `guard`  | command guard, edit guard |
| `PostToolUse`, `PostToolUseFailure` | `nudge`  | failure nudge             |
| `Stop`                              | `lint`   | harness lint              |
| `Stop`                              | `errors` | error scan (Claude only)  |

A fourth `Stop` command, `judge`, runs the
[question judge](04_harness_checks.md#the-question-judge), the code the pi
extension of that name uses; Codex runs it from its own `Stop` hook.

`errors` scans the turn's tool output for failed calls and error signs, and the
session for an MCP server that did not connect or a hook that failed. It never
holds the stop: each new hit goes to `~/.local/state/agent1/errors.log`, once
per session, so a session closed early still leaves them. A guard's refusal is
not a hit; the guard already named the fix. The all-done skill reviews them:
`error-list` scans the whole session again and prints the hits, and the model
judges each one real, harmless or unclear.

`tmp-start` and `tmp-sweep` clear a session's scratch, Claude Code only.
At `SessionStart` the names in `~/tmp` are recorded. At `SessionEnd` an entry
is the session's when it is new since then and one of the session's tool calls
names it; `keep/` and anything holding a `.git` never are. Jev judges each one
scratch or not, and at 0.9 or more it goes to the Trash; with no answer it is
kept. `tmp-list` prints the last sweeps for the all-done skill.

One more command runs from a shell: `error-list [SESSION_ID]` prints a
session's errors. The rule
lives in the extension; the entry point only translates the
event, so changing a rule changes it in both harnesses.

A command that is removed joins the entry point's retired list, where it exits
0 and does nothing: a session opened before the removal still calls it.

The entry point's contract: exit 0 allows, with the hook's JSON on stdout when
it has something to say; exit 2 blocks (guard), stderr is the reason; exit 1 is
a usage error. `HOME` locates every path. The only other variable it reads is
`CLAUDE_CODE_SESSION_ID`, which names the session for `error-list` when it is
given no id. For the Stop hook it finds the edited files by reading the
transcript for Edit, Write and NotebookEdit tool calls. Each hook costs about
0.1 s of startup (measured 2026-10-08).
## Codex

Codex gets the skills as a plugin and the hooks through its own hook file; see
[Install and uninstall](07_install_and_uninstall.md). It has no import syntax:
it reads its instruction file verbatim, so a project tells it in words to read
the rules entry page. See the
[manual](../manual/01_install.md#codex).

______________________________________________________________________

[Previous: Git hooks](05_git_hooks.md) · [Next: Install and uninstall](07_install_and_uninstall.md)
