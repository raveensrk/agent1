---
last_reviewed: 2026-12-24
---

# Git

Commits and pull requests.

## Commits and PR Titles

Never add an AI co-author trailer. [commit-msg](../../harness/githooks/commit-msg) refuses one in every repo, through the global `core.hooksPath`.

A repo holding private data opts in with `git config repo.private true` and one `git config --add repo.allowRemote <url>` per allowed remote. [pre-push](../../harness/githooks/pre-push) then refuses any other remote, and a GitHub remote that `gh` cannot confirm is private.

### Commit Conventions

Use Conventional Commits for messages and PR titles: `type(scope): summary`. Omit scope when spanning multiple scopes.

See: https://www.conventionalcommits.org/en/v1.0.0/

Types are feat, fix, docs, style, refactor, perf, test, build, ci, chore, and revert.

Scopes are optional; use the affected package or area when helpful, e.g. core, web, tui, app, design, verif, desktop, etc.

### Example

- fix(tui): simplify thinking toggle styling
- docs: update contributing guide
- chore(verif): rename variables

## Small Programs on Main

A small program - one new script or a small change to one, finished in one
session - is written and committed straight on main, with no branch. This
overrides any default to branch before committing on main. Larger work, and
any second session on the repo ([Parallel sessions](parallel_sessions.md)),
still takes a branch.

## Squash and Fix Up

Keep history clean: squash and fix up unpushed commits as needed, without
asking. A fix to your own last commit (a typo, a failing test) is folded into
it; small commits of one job become one commit. Never rewrite pushed commits
or commits this session did not make. Save a backup ref first
(`git update-ref refs/backup/squash-<short-id> HEAD`), never use `rebase -i`,
and say in the reply what was squashed. The step-by-step method is in
[git_squash.md](../../harness/extensions/git_squash.md).

## Landing a Branch

Never suggest opening a PR. In every repo, once work is committed on a branch other than main, suggest landing it locally as one step and wait for a yes:

1. Check the main checkout is on main, with nothing staged, and that no
   uncommitted file there is one the branch changes (`git diff --name-only
   main...<branch>`). If not, stop and say what is in the way; never stash,
   switch branches or touch that work. Any other uncommitted file is no reason
   to wait: name it, and it stays as it is.
2. If main has moved, rebase the branch onto main.
3. Fast-forward main to the branch from the main checkout: `git merge --ff-only <branch>`. No merge commits, no squash.
4. Remove the worktree if there is one: `git worktree remove <path>`.
5. Delete the branch: `git branch -d <branch>`.

Run steps 3 to 5 from the main checkout, not from inside the worktree being removed. Do not push; pushing is a separate request.

## Pull Requests

Open a PR only when asked. PR descriptions should explain what changed, why the change is needed, and the intent or constraints a reviewer cannot infer from the diff alone. Keep simple PRs brief, but give non-trivial changes enough context to stand on their own. Skip file-by-file inventories, test result summaries, and anything obvious from the code itself.

## Command gotchas

- For Git operations, use Git CLI and preserve unrelated staged and unstaged changes.
- `git mv` needs its destination directory to exist. `mkdir -p` the parent first, or the move fails and a `set -e` batch stops there. [command_guard.ts](../../harness/extensions/command_guard.ts) blocks a `git mv` whose parent is missing.

## Git hooks lint only

A git hook, any kind (pre-commit, commit-msg, post-commit, pre-push and the
rest), may lint and guard: format and lint checks, the AI-trailer check, the
private-remote check. It never runs tests, never builds and never installs an
app.

- The agent runs the tests by hand: the ones related to the change, as
  [experimental.md](experimental.md) says.
- Apps are built and installed by hand: each app repo's `./install.sh` builds
  and installs it, with no tests, and
  `~/dot/script/install_apps` runs every changed one.
