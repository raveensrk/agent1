## Git squash suggestions

Squash commits that belong together. Squash only commits that are not
pushed. Switch: `/git-squash-suggest off|ask|auto`; the mode heads this
section.

- `ask`: ask once, squash only after a yes.
- `off` (the default): no squash suggestions.
- `auto`: squash without asking, backup ref first, then report
  it. Wherever this rule says "ask", auto squashes instead.

### A fixup

Right after each commit you make, before you reply, check whether it is a
fixup: it comes right after an unpushed commit, changes the same files, and
its message reads like a fix (`fix typo`, `fix test`). If so, end the reply by
asking once whether to squash the two. With no user to ask, say the squash was
skipped and why.

### A finished job

When a feature, bug fix or maintenance job is done, read the diffs of the
unpushed commits and group the ones that belong to that job. If a group holds
two or more commits, ask once whether to squash it into one commit.

### How to ask and squash

1. List the commits with
   `git log --format='%h %ad %s' --date=format:'%d %b %H:%M' <base>..HEAD`.
   Mark one this session did not make as `not mine`.
2. On a yes, save a backup ref first:
   `git update-ref refs/backup/squash-<short-id> HEAD`.
3. A fixup on top of its target:
   `git reset --soft HEAD~1 && git commit --amend --no-edit`.
4. A job: when its commits are the last ones, `git reset --soft <base>`, then
   commit once. Commits of other work in between need a non-interactive
   rebase; never use `-i` with an editor.
5. The message of a squashed job is written new, from the combined diff
   (`git diff <base> HEAD`): a Conventional Commits summary line, why the
   change was made, then what changed, grouped by area. Never a list of the
   old messages; the backup ref keeps those.
6. Report it in two lines, with no diff:

   ```text
   Squashed 3 commits (8f1fed3, a2c4e19, 7ccd701) into f702ec9.
   Undo: git reset --hard refs/backup/squash-7ccd701
   ```

### Auto mode: failures and lessons

1. A squash that fails partway (a rebase conflict, a hook refusal): run
   `git rebase --abort` if a rebase is open, then
   `git reset --hard refs/backup/squash-<short-id>`, say so in one line,
   and file a task.
2. File a task too, without asking, on any of these signals:
    - the fixup test missed a fixup, or flagged a commit that was not one;
    - a squash needed a manual step a script could do;
    - the grouping of a job was unclear and had to be guessed;
    - the user undid an auto squash.
3. File it the way the Self improvement rule does, with
   `task-router-2 add ... --tag ai_agent_self_improvement_idea --tag
   git_squash`, after `task-router-2 search "<words>" --tag git_squash`
   finds no same idea (search takes no `--file`). The note
   holds the error, the commands run and the commit list.
4. Only file. Never edit this rule or its hook for a lesson without a yes.

Never squash a pushed commit. Landing a branch still never squashes
([git.md](../../docs/rules/git.md)). If a session misses a squash twice, add a
post-commit hook that spots it.
