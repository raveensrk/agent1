---
name: clear-history
metadata:
  scope: global
description: "Clear everything except bookmarks on this Mac - Safari, Chrome and Firefox history, cookies, site data, caches, autofill and saved browser logins, plus Finder's Go to Folder and Recent Folders, Recent Items and every app's Open Recent list. Bookmarks, extensions, browser settings and iCloud Keychain stay. Shows a dry-run plan first and clears only after a yes. Use when the user says clear my history, clear everything except bookmarks, wipe browser data, clear recents, or runs /clear-history."
---

# Clear history

Clears everything in the browsers except bookmarks, and the recent lists
in Finder and the Apple menu. Site settings (per-site permissions) go too.
Chrome saved tab groups go too.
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
## Eyes: look and settled

Every screen step is checked by [look](scripts/look), which asks Jev
(TypeSafe) typed questions about a cropped `pilot shot`, and
[settled](scripts/settled), which scrolls a list until two shots match.
The question wording is in [checks.json](scripts/checks.json); `look
help` says how to call it. Crop to the dialog (280 to 1568 pixels a
side): the picture goes to api.typesafe.ai, so keep other windows out.

Before each click, run `look SHOT --at X,Y password_page password_prompt
cannot_undo` plus the check for what the step expects. Then decide by
this table, in order; the first row that matches wins:

| Answer                                  | Do                                 |
| --------------------------------------- | -----------------------------------|
| `look` exits 1 (call failed)            | Stop and ask; never read it as no  |
| password_prompt yes or unsure           | Stop: the user types it            |
| password_page yes or unsure             | Count, tell the user, stop         |
| cannot_undo yes, step is Delete tab     | Go on: the user asked for it       |
| group                                   |                                    |
| cannot_undo yes or unsure, other step   | Show the shot, ask                 |
| expected check (such as                 | Show the shot, ask                 |
| clear_data_dialog) no or unsure         |                                    |
| all clear                               | Go on                              |

Lists: run `settled X Y RECT OUT` before reading any list; a result
above 0 means it was cut off, so check the boxes again in OUT. Boxes:
`look OUT ticked:NAME` for each; `absent` means scroll, never "no".
Buttons: `look SHOT --at X,Y 'find:Delete data button'` prints the
screen point to click, or `absent`. Look at the shot yourself too; when
you and `look` disagree, ask the user.

Steps 5 to 8 run once for every browser profile, not only the one that
is open. `scripts/clear_history --profiles` prints one line per profile:
browser, profile folder, and the command that opens that profile's window
on the right page. For each line: run the command, do the steps for that
browser in the new window, close that window (`pilot key cmd+shift+w`),
then go to the next line. Two Chrome profiles can share a name: tell them
apart by the folder, never by the window title. A Firefox profile that
is already open refuses `--new-instance`: use its open window instead.
A Firefox profile opened with `--new-instance` is a second Firefox
process: `pilot shot Firefox` and `pilot click` may hit the other window,
and a cmd+Q there asks "Close window and quit Firefox?". Check such a
profile on disk first: no `logins.json` in its folder means 0 saved
logins, and a profile not signed in to sync cannot get them back, so
skip its window. Close an instance you started with `kill -TERM PID`
(`pgrep -f FOLDER`), never by clicking Quit.
Chrome opens a new profile on a new tab and ignores a `chrome://` address
given on the command line: press cmd+L, type the address, press Return.
Report each step per profile.

5. Chrome opens its Delete browsing data page. Do it yourself with
   look-and-click: Chrome hides its pages from accessibility, so `pilot
   tree` sees only the toolbar. Take `pilot shot "Google Chrome" --out
   ~/tmp/FILE.png`, read it, `pilot click X Y` (screen y = picture y + the
   window's top, 31 on the main display), then shoot again to check.
   Every screenshot: look for a scroll bar or a list cut off at an edge.
   If there is one, scroll it vertically and horizontally to the end and
   shoot each part, so nothing is missed: the Delete browsing data list
   scrolls, and its last box (Skills) is below the fold. Scroll with
   [wheel](scripts/wheel) `X Y N` over the list (pilot cannot scroll),
   never with extra clicks, which tick or untick a box. A box is checked
   only once seen in a picture.
    1. Time range: More, then All time.
    2. Show more, then tick every box, Site settings and Skills included.
       Scroll the list to its end ("Manage other Google data" shows
       below it) and tick any box that was hidden. A second Show more
       can appear only after scrolling: open it and scroll again.
    3. Shoot the dialog, check every box is ticked and All time is picked,
       then click Delete data. Check that Chrome shows "Deleted".
6. Chrome saved tab groups: delete every one. They sit at the left of the
   bookmarks bar; `pilot tree "Google Chrome"` lists each as an AXButton
   "NAME group – Closed". For each: right-click it, Delete group (4th menu
   item), then Delete group in the "Delete tab group?" dialog, which
   deletes it on every signed-in device. Leave "Don't ask again"
   unticked. Re-read the tree after each one. Last, open the "Tab groups"
   button: it must show only "Create new tab group".
7. Saved passwords are the user's job, never the agent's. Open
   `chrome://password-manager/passwords`, count the entries, tell the
   user, and stop there. Never click Remove or Delete on a password page.
8. Firefox opens about:logins. Count the logins shown, tell the user,
   and stop there too: the user removes them (⋯ > Remove All Passwords…,
   tick "Yes, remove passwords", Remove All; it removes them on every
   synced device). Sync may have brought logins back after the script
   removed them, so always open the page.
9. Ask the user whenever a screen does not look like these steps say:
   show the screenshot path and what differs. Never guess a click.
10. Report each step's result. A failed step is named, never called done.

## Known limits

1. Safari is cleared through its menu, so the terminal needs Accessibility
   permission. The script reads no English labels: it takes the 6th menu
   (History), the first "…" item of its last group, the last pop-up
   choice, then button 2. A Safari update that reorders them breaks it.
2. Firefox Sync is told nothing about history, cookies or form history;
   synced history from other devices may come back.
3. Firefox's session store and Chrome's Sessions folder stay, so open tabs
   come back. Those tabs are a trace of history.
4. Finder keeps no search history to clear. Tested on macOS 26 (Darwin
   25): after a Finder search for an invented word, the word was in no
   setting (`defaults`) and in no file under ~/Library/Preferences, Group
   Containers, Application Support or Saved Searches. A saved search
   (Save in the search bar) is a file the user made, so it stays.
   Finder's Recents cannot be cleared either. It is a live Spotlight
   query on each file's last-opened date. Removing the
   `com.apple.lastuseddate#PS` attribute, then `sudo mdutil -E /`, left
   Recents unchanged after 70 minutes, and Finder has no "Remove from
   Recents". The workaround: Finder Settings, Sidebar, untick Recents. Do
   not try these again.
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
