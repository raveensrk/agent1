---
name: clear-history
metadata:
  scope: global
description: "Clear everything except bookmarks on this Mac - Safari, Chrome and Firefox history, cookies, site data, caches, autofill and saved browser logins, plus Finder's Go to Folder and Recent Folders, Recent Items and every app's Open Recent list. Bookmarks, extensions, browser settings and iCloud Keychain stay. Shows a dry-run plan first and clears only after a yes. Use when the user says clear my history, clear everything except bookmarks, wipe browser data, clear recents, or runs /clear-history."
---

# Clear history

Clears everything in the browsers except bookmarks, and the recent lists
in Finder and the Apple menu. Site settings (per-site permissions) go too.
Bookmarks, extensions, other browser settings, open tabs and iCloud
Keychain stay. Saved browser logins go: the user
keeps passwords in Bitwarden.

The work is in [clear_history](scripts/clear_history); run it with `help`
for what it touches and where.

## Steps

1. Run `scripts/clear_history` with no options. It is a dry run: it prints
   the plan, with the saved-login counts, and changes nothing.
2. Show the plan. Say that Safari's clear syncs to every iCloud device,
   that saved browser logins are removed, and that open browsers will quit
   and reopen.
3. Ask "Are you sure?" and wait for a yes.
4. On a yes, run `scripts/clear_history --yes`.
5. Chrome opens its Delete browsing data page. Do it yourself with
   look-and-click: Chrome hides its pages from accessibility, so `pilot
   tree` sees only the toolbar. Take `pilot shot "Google Chrome" --out
   ~/tmp/FILE.png`, read it, `pilot click X Y` (screen y = picture y + the
   window's top, 31 on the main display), then shoot again to check:
    1. Time range: More, then All time.
    2. Show more, then tick every box, Site settings included.
    3. Shoot the dialog, check every box is ticked and All time is picked,
       then click Delete data. Check that Chrome shows "Deleted".
6. Open `chrome://password-manager/passwords`. Count the entries and tell
   the user. Stop there: Chrome asks for the Mac login password to show or
   delete them, and the user types it and deletes them. Never type a
   password.
7. Firefox opens about:logins. Sync may have brought logins back after
   the script removed them, so always do this. Look-and-click as in
   step 5: ⋯ (top right) > Remove All Passwords…; the dialog names the
   count ("Remove all N passwords from all devices?"). Tick "Yes, remove
   passwords", click Remove All, and check it shows 0 passwords. This
   removes them on every synced device. Stop and hand over at any
   password prompt.
8. Ask the user whenever a screen does not look like these steps say:
   show the screenshot path and what differs. Never guess a click.
9. Report each step's result. A failed step is named, never called done.

## Known limits

1. Safari is cleared through its menu, so the terminal needs Accessibility
   permission. The script reads no English labels: it takes the 6th menu
   (History), the first "…" item of its last group, the last pop-up
   choice, then button 2. A Safari update that reorders them breaks it.
2. Firefox Sync is told nothing about history, cookies or form history;
   synced history from other devices may come back.
3. Firefox's session store and Chrome's Sessions folder stay, so open tabs
   come back. Those tabs are a trace of history.
4. Finder's recent searches are not cleared: no reliable, documented key
   or file for them was found.
5. A browser that will not quit is skipped, and the run exits 1.
6. The Web Data autofill rows and the history rows are deleted for good;
   every file goes to the Trash. Empty the Trash to finish the job.

## Improve this skill

Update this file during the run, without asking: when a step works but
the screen differed from what it says, or the user corrects a step, fix
the step at once, commit it in agent1 as
`fix(skills): clear-history WHAT CHANGED`, and say so in one line.

Also after the clear. Signals, from this run only. No signal: say nothing.

1. A step failed: a menu, file or key moved in a macOS or browser update.
2. History the user expected gone was still visible.
3. Something the user wanted kept was cleared, such as a bookmark.
4. The user named a history list this skill does not cover.

Every suggestion follows
[skill_improvement.md](../../docs/rules/skill_improvement.md).

Where it goes: this file, or the script for a changed path or menu.
