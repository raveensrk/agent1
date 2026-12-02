---
last_reviewed: 2026-11-02
---

# Removal and uninstall

- Check `~/dot/script` for an existing tool before writing a scanner. The AI data scrub prompt in [prompts.md](../prompts/prompts.md) lists each AI harness's folders, what to keep, and the uninstall tiers.
- Print the numbered per-file plan first, then apply. Removals are destructive.
- Removals go to Trash by default. The plan names anything that deletes permanently (`brew uninstall`, `npm uninstall -g`, keychain deletes, TCC paths that need `sudo rm`) and gets explicit confirmation for it. Empty the Trash only on explicit request; report what it holds and print the one-line purge command.
- Before deleting a branch, list it fresh with `git log main..BRANCH --format='%h %ad %s' --date=format:'%d %b %H:%M'` and put every line in the plan. Compare the count, each subject and each time with what this session made: author does not tell sessions apart, since all commit under one name. A commit this session did not make is named `not mine` and moved to safety (cherry-picked or given its own branch) before the delete. Never describe a branch by a remembered count. On 02 Dec 2026 a branch listed as "2 commits" held a third from another session, and `git branch -D` dropped it.
- Verify a removal by re-running the same scan that found the items and diffing the result. If the scan was ad hoc, save it before removing anything.
- Remove browser extensions through the browser UI (`chrome://extensions`), not by deleting profile directories; a direct delete is not recorded in sync and the extension can return at the next sign-in. Verify again after signing in.
- After removing a harness, grep update, install and doctor scripts for its commands and drop the dead entries.
- Uninstall casks one at a time: a multi-cask `brew uninstall --cask` stops at the first failure. Use `--force` per cask, then check `brew list --cask`.
- `--zap` removes a directory only when it is empty. Re-list each top-level harness directory after the cask uninstall.
- Expect TCC-protected leftovers (Containers, sharedfilelist, root-owned symlinks). Collect them into one sudo list and hand it to the user at the end.
- A step that needs `sudo` cannot run through the `!` prefix: it has no terminal, so the password prompt fails. Hand it over as a command to run in a normal terminal pane.
