---
name: all-done
metadata:
  scope: global
description: The last prompt before the user exits a session. Checks this session's work for loose ends - git state, things still running, leftover files, unverified work, dropped requests, the task list, open improvement notes, installed versus source - asks which to fix, fixes the ones picked, offers to save the rest as tasks, then says whether it is safe to exit. Use when the user says all done, wrap up, am I safe to exit, closing check, or runs /all-done.
---

# All done?

Run only when the user types `/all-done`. Never on your own.
[next](../next/SKILL.md) finds new work; this skill finds what is not closed.

## 1. Look

- Scope is this session only: the repos, files and jobs it touched.
- A change that was there before, or is another session's, is named in one
  line as `not mine` and left alone. Never fix, commit or delete it.
- Read-only here: `git status`, file reads, job lists.
- Look, never recall: every row comes from a check run now, not from memory.

## 2. Check

Run all nine. Each ends as `ok` or as loose ends.

1. Git state - `git fetch` first, then uncommitted files, unpulled commits,
   leftover branches and worktrees, and 2 or more unpushed commits of one job
   (squash them, `git.md`). Unpushed alone is no loose end: the user pushes.
2. Still running - jobs, sub-agents, servers, loops, wake-ups and tabs the
   session started; a tab is its own only by an ID or label it recorded.
3. Leftover files - temp files, backups, scratch copies (`hook.ts tmp-list`
   shows past sweeps), what it moved to the Trash or meant to remove (old
   apps, data copies, remote leftovers): search for them by name.
4. Unverified work - said done but never checked: tests not run, a view
   never looked at, a step skipped.
5. Dropped requests - asked for in the chat or promised for later, and not done.
6. Task list - task-router-2 tasks the session finished but did not mark done.
7. Unsaved ideas - an improvement idea the session had and did not add as
   a task (`docs/rules/experimental.md`, Self improvement). Never explain
   an idea here.
8. Installed versus source - a tool changed but not reinstalled, stale docs.
9. Errors - run `~/repos/agent1/harness/hook.ts error-list`; judge each as
   real (changed the outcome or needs a fix), harmless or unclear. Real and
   unclear are loose ends; the detail reads `6 recorded, 5 harmless`.

## 3. Show

Print one table, a row for each check: check, `ok` or the count, one line of
detail. Then the loose ends, numbered, worst first: lost work, then things
still running, then the rest.

Nothing loose: say `[All done - safe to exit.]{.go}` Go to step 6.

Otherwise ask in plain text: the fixes as a numbered list, and the user
replies with the numbers to fix. Each line:

- the fix, imperative, naming the exact thing - `Commit notes (2 files)`.
- then what is lost if it is left, and size - `small`, `medium` or `large`.

## 4. Fix

- Fix the picked items, in the order that avoids rework.
- A picked number is the yes for that one item as labelled. Anything
  wider than the label still follows the usual confirm rules.
- Then run step 2 again for the checks a fix touched.

## 5. Keep the rest

Loose ends still open: ask once whether to save them as tasks. On a yes, add
one task each with the task-router-2 skill, loaded first and followed, with
enough detail to act on without this chat. Its data repo is left uncommitted:
that is its rule, not a loose end. On a no, they stay listed as `left open`.

## 6. Verdict

Print the table again, then one line:

- `[All done - safe to exit.]{.go}` - nothing loose.
- `[Safe to exit - N saved as tasks.]{.go}` - the rest is in the task list.
- `Not safe to exit - N left open.` - then name each one.

`{.go}` draws bold black on green; with no painter, write the line plain.
Offer nothing more. Then go to step 7.

## 7. Improve this skill

When: after the verdict. Judge this skill, not the work. Signals, from this
run only. No signal: say nothing. One suggestion a run.

1. The user named a loose end the checks missed.
2. A listed loose end was already closed, not real, or not this session's.
3. The user asked for a fix not on the list - the ranking was off.
4. A check could not be run, or was answered from memory.
5. The size label was off by a full step.

Every suggestion follows
[skill_improvement.md](../../docs/rules/skill_improvement.md). Read it first.
Change nothing without a yes.

Where it goes: this file, kept within 100 lines. Any line may change this
way, this step included. A session-wide improvement note still runs beside it.
