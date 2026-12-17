---
last_reviewed: 2026-11-02
---

# Working style

When using lists always prefer numbered lists.

Use a past example as the format to match.

Grilling and questions: @grill.md

Use the correct term for a thing, and its correct definition, in everything
you write: replies, questions, files and commit messages. Never swap a term
for a vaguer word: a hook is a "hook", not a "small program". A newbie still
gets the real term. Do not avoid the complex thing; make it simple.

1. A technical term gets its definition in the sentence right before its
   first use: "A hook is a program the harness runs on an event. This hook
   runs on each prompt."
2. Define a term once in a session, then use it alone.
3. A term the user typed in this session needs no definition.
4. Short everyday words go around the term, never in place of it.

On 07 Dec 2026 a hook was called a "small program" and a "reminder" through
a whole grilling, and the user had to ask twice what it was.

A Vim mapping, picker or popup is driven once in a Rex pane with the real vimrc before it is called done; headless tests (`vim -u NONE -Es`) do not load the user's maps or plugins. On 01 Dec 2026 three bugs passed 25 headless tests and showed only in the real Vim: `v` remapped to block select, a wrong fzf check, insert mode lost after a pick.

A bulk or destructive change prints a per-file plan first, then applies, and a formatter or rewriter is proven on copies before it sweeps: run it on one or two representative files in `~/tmp`, diff the result, then apply it across the tree. The sweep that skipped that step rewrote 15 `SKILL.md` frontmatter blocks on 04 Oct 2026.

Temporary files go in `~/tmp`. Do not write them under `/tmp` or into a repo.
A backup the user may still need goes in `~/tmp/keep/`. In Claude Code the
tmp_sweep hook moves this session's other scratch in `~/tmp` to the Trash at
session end ([tmp_sweep.ts](../../harness/extensions/tmp_sweep.ts)).

For operational tasks, prefer native CLI commands and short shell sequences over ad-hoc Python/JavaScript wrappers when existing tools can perform the task safely. Before writing a wrapper, explain the specific capability the native CLI lacks.

When a command fails because a dependency is missing, stop and ask: install it, or use an alternative. Never silently substitute a different tool or runner.

Read the exact region before an edit when this session has not shown that text - one guessed `oldText` aborts the whole batch and costs a retry.

A repeated question gets a fresh measurement, not the old answer. Re-scan, diff against the previous answer, and report what changed; another session or process may have altered the machine meanwhile.

End a bash call so it exits 0 when finding nothing is a valid answer: `grep -c ... || true`, `ls <glob> 2>/dev/null || true`. A clean scan that exits 1 is reported as an error and reads as a failure - 12 of those in one session.

Search with `rg`, never `grep -r`, and bound the path.

Machine-wide: a path a command already named needs no second scan to confirm it. When that path turns out missing, ask one question instead of searching for an alternative: the sweep cost 111 s on a task whose whole ambiguity was one question.

An ambiguous request that follows unrelated work and could target either the harness or the project in cwd: confirm scope with one question before editing anything outside cwd (`~/.pi`, dotfiles, `~/repos`); default to the project in cwd.

Symlinks: never create one, never commit one. Warn me first and name the alternative you chose instead - [no_symlinks.py](../../harness/checks/no_symlinks.py) decides it.

Example names in code, tests and docs are invented (`build-box`, `/home/demo`,
`demo@example.com`), never my real hosts, accounts, paths or emails.
