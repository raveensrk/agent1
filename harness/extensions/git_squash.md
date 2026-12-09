## Git squash suggestions

Offer to squash commits that belong together. Squash only commits that are
not pushed, and only after a yes. Switch: `/git-squash-suggest on|off`.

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
5. The message of a squashed job: a new Conventional Commits summary line,
   then a body listing each old message, one per line.
6. Show the new diff as the commit rule says.

Never squash a pushed commit. Landing a branch still never squashes
([git.md](../../docs/rules/git.md)). If a session misses a squash twice, add a
post-commit hook that spots it.
