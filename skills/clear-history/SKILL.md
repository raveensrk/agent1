---
name: clear-history
metadata:
  scope: global
description: "Clear visible history on this Mac - Safari, Chrome and Firefox history, Finder's Go to Folder and Recent Folders, Recent Items in the Apple menu and every app's Open Recent list. Logins, cookies and bookmarks stay. Shows a dry-run plan first and clears only after a yes. Use when the user says clear my history, wipe browser history, clear recents, or runs /clear-history."
---

# Clear history

Clears what someone looking at the screen would see. Not a privacy wipe:
cookies, caches, logins and bookmarks stay.

The work is in [clear_history](scripts/clear_history); run it with `help`
for what it touches and where.

## Steps

1. Run `scripts/clear_history` with no options. It is a dry run: it prints
   the plan and changes nothing.
2. Show the plan. Say that Safari's clear syncs to every iCloud device, and
   that open browsers will quit and reopen.
3. Ask "Are you sure?" and wait for a yes.
4. On a yes, run `scripts/clear_history --yes`.
5. Chrome opens its Delete browsing data page at the end: tell the user to
   click Delete data, so the history synced to Google goes too.
6. Report each step's result. A failed step is named, never called done.

## Known limits

1. Safari is cleared through its menu, so the terminal needs Accessibility
   permission. The script reads no English labels: it takes the 6th menu
   (History), its last item ending in "…", the last pop-up choice, then
   Return. A Safari update that reorders that menu breaks the step.
2. Firefox Sync is not told; history synced from other devices may come
   back.
3. Finder's recent searches are not cleared: no reliable, documented key
   or file for them was found.
4. A browser that will not quit is skipped, and the run exits 1.
5. After a clear, `/search-all` finds no Safari history.

## Improve this skill

When: after the clear. Signals, from this run only. No signal: say nothing.

1. A step failed: a menu, file or key moved in a macOS or browser update.
2. History the user expected gone was still visible.
3. Something the user wanted kept was cleared.
4. The user named a history list this skill does not cover.

Every suggestion follows
[skill_improvement.md](../../docs/rules/skill_improvement.md).

Where it goes: this file, or the script for a changed path or menu.
