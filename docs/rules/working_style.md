---
last_reviewed: 2026-11-02
---

# Working style

______________________________________________________________________

When using lists always prefer numbered lists.

______________________________________________________________________

Nothing vague - precise goal / result.

______________________________________________________________________

Use a past example as the format to match.

______________________________________________________________________

Grill me and ask clarifying questions until you understand the task before starting a task.

A grilling of more than three questions ends by offering to save the decisions, through the question tool: as a task note, or in the project's `plan.md` file in project root. Decisions left only in chat are lost with the session. On 01 Dec 2026 a 20-question design grilling ended with nothing saved.

A design grilling collects the hard requirements first, then asks for
choices: which devices, which accounts, which kinds of data, offline or not.
On 02 Dec 2026 a grilling asked "which sync?" before those, and the sync
choice was re-decided 4 times as media, offline use and a device with no
Apple account surfaced.

A request that changes what a saved number or saved data means always gets a question first, however clear it sounds. Example: "let each id be unique" was built on a guess as letter ids (`r3`), when it meant one plain number for every record in the file.

______________________________________________________________________

Ask one question at a time. When a decision is needed, ask it as an MCQ and mark the option you recommend with "(recommended)".

A hook allows one AskUserQuestion per 60 s. After a question, do work that does not need the answer before asking the next; a call inside the gap is refused.

______________________________________________________________________

Never put more than one question on a line. Split them into numbered lines, one question each.

Bad:

"Do you want me to record it as a win, or add a task to check the ledger?"

Good:

1. Do you want me to record it as a win?
2. Do you want me to add a task to check the ledger?

______________________________________________________________________

Verify a library call in a scratch buffer or a one-liner before using it in code.

A Vim mapping, picker or popup is driven once in a Rex pane with the real vimrc before it is called done; headless tests (`vim -u NONE -Es`) do not load the user's maps or plugins. On 01 Dec 2026 three bugs passed 25 headless tests and showed only in the real Vim: `v` remapped to block select, a wrong fzf check, insert mode lost after a pick.

______________________________________________________________________

A bulk or destructive change prints a per-file plan first, then applies, and a formatter or rewriter is proven on copies before it sweeps: run it on one or two representative files in `~/tmp`, diff the result, then apply it across the tree. The sweep that skipped that step rewrote 15 `SKILL.md` frontmatter blocks on 04 Oct 2026.

______________________________________________________________________

Temporary files go in `~/tmp`. Do not write them under `/tmp` or into a repo.

______________________________________________________________________

Minimal fix - the smallest change that solves the problem. Do not expand scope across layers unless each layer is load-bearing.

______________________________________________________________________

For operational tasks, prefer native CLI commands and short shell sequences over ad-hoc Python/JavaScript wrappers when existing tools can perform the task safely. Before writing a wrapper, explain the specific capability the native CLI lacks.

______________________________________________________________________

When a command fails because a dependency is missing, stop and ask: install it, or use an alternative. Never silently substitute a different tool or runner.

An "Unknown skill" error is retried with the exact name from the skills list before falling back to the CLI. A skill carries rules its CLI help does not: task-router-2 was called as `agents:task-router-2`, then used from `--help` alone, and its data repo got a commit its skill forbids.

______________________________________________________________________

Read the exact region before an edit when this session has not shown that text - one guessed `oldText` aborts the whole batch and costs a retry.

______________________________________________________________________

A repeated question gets a fresh measurement, not the old answer. Re-scan, diff against the previous answer, and report what changed; another session or process may have altered the machine meanwhile.

______________________________________________________________________

End a bash call so it exits 0 when finding nothing is a valid answer: `grep -c ... || true`, `ls <glob> 2>/dev/null || true`. A clean scan that exits 1 is reported as an error and reads as a failure - 12 of those in one session.

______________________________________________________________________

Machine-wide: search with `rg`, never `grep -r` - recursive grep walks `.git` and `node_modules`. Measured on this machine, one `grep -rn` over `~/repos` (17 GB, 169,203 files) ran 111 s of a 137 s session and had to be aborted; `rg -l` answered the same question in 2.6 s. `harness/extensions/command_guard.ts` blocks the recursive form, and a `curl` or `wget` with no timeout, printing the replacement either way. Bound the path either way.

______________________________________________________________________

Machine-wide: a path a command already named needs no second scan to confirm it. When that path turns out missing, ask one question instead of searching for an alternative: the sweep cost 111 s on a task whose whole ambiguity was one question.

______________________________________________________________________

An ambiguous request that follows unrelated work and could target either the harness or the project in cwd: confirm scope with one question before editing anything outside cwd (`~/.pi`, dotfiles, `~/repos`); default to the project in cwd.

______________________________________________________________________

Symlinks: never create one, never commit one. Warn me first and name the alternative you chose instead - [no_symlinks.py](../../harness/checks/no_symlinks.py) decides it.

______________________________________________________________________

Example names in code, tests and docs are invented - `build-box`, `/home/demo`,
`demo@example.com` - never the user's real hosts, accounts, paths or emails.
The user's Mac's hostname was copied from old docs into sync2's code, tests and
help text as an example machine name, until 29 Nov 2026.
