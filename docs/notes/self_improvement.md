# Self improvement log

One line per idea Optimus Prime found at the end of a task
([experimental.md](../rules/experimental.md), Self improvement). Newest last.
An idea leaves this log when the user takes it up or turns it down.

Closed on 2026-12-02. An idea is now a task in the task router, tagged
`ai_agent_self_improvement_idea`, in a private task file; the 15 entries
still open that day became tasks there. What follows is history.

- 2026-11-30 Optimus Prime: an "unused apps" scan must check running processes and login items before listing an app as unused (Stats was listed as idle while running); add to docs/rules/removal.md.
- 2026-11-30 Optimus Prime: GNU `stat` is first on PATH here, so BSD `stat -f %z` fails; add to docs/rules/macos.md: use `wc -c < file` or `/usr/bin/stat -f`.
- 2026-11-30 Optimus Prime: `! <command>` has no TTY, so never suggest it for a `sudo` command; add to docs/rules/removal.md: hand sudo steps over as a command to run in a real terminal pane.
- 2026-11-30 Optimus Prime: measure a cold Go build with a throwaway `GOCACHE` under `~/tmp`, never `go clean -cache`, which wipes the shared build cache; would change docs/rules/working_style.md.
- 2026-11-30 Optimus Prime: a program that can hang writes its output to a file, not through `tail`, so a hang shows its output at once; added to docs/rules/jobs.md.
- 2026-11-30 Optimus Prime: a check that scans a new GUI or web UI app's build files for known UI libraries, with apps started before 2026-11-30 exempt, would decide the "UI libraries" rule in docs/rules/experimental.md; would add a script under harness/checks.
- 2026-11-30 Optimus Prime: the self-review step is now written three ways in skills/next, skills/docs-to-doorstop and skills/redesign-ui; one shared wording (signals, Apply/Skip, line cap) would change those three SKILL.md files.
- 2026-12-01 Optimus Prime: a request that changes what an id or a stored value means ("make each id unique") is asked about with the question tool before any code, not after a guessed build; added as an example under the ask-first rule in docs/rules/working_style.md.
- 2026-12-01 Optimus Prime: an "Unknown skill" error is retried with the exact name from the skills list before falling back to the CLI, so the skill's rules are read (task-router-2 was called as agents:task-router-2, then used without its rules: its data repo got committed); added to docs/rules/working_style.md.
- 2026-11-30 Optimus Prime: shared_tree_guard warns once per tree per session, so it stayed silent when a second session began editing ~/repos/agent1 an hour after its first notice there; re-arm the warning once the session's own call leaves the tree clean; would change harness/extensions/shared_tree_guard.ts.
- 2026-12-01 Optimus Prime: `~/.claude/CLAUDE.md` and `~/AGENTS.md` point to `~/repos/agent1/common.md`, which does not exist; repoint both to `~/repos/agent1/docs/rules/README.md`.
- 2026-12-01 Optimus Prime: port-app skill allows four questions a call, working_style.md allows one a call per 60 s; make the skill say one (agent1/skills/port-app/SKILL.md).
- 2026-12-01 Optimus Prime: `mgprobe` rejects a host's own `Handle` commands such as `ios`, so the spike used `nc -U`; pass unknown commands through in `cmd/mgprobe/main.go` of my_gui_framework.
- 2026-12-01 Optimus Prime: a check that asks the app also wakes it, hiding a dead wake path; add "verify wakes without asking" to the terminal rule in my_gui_framework `AGENTS.md`.
- 2026-12-01 Optimus Prime: I committed before reading a run's result and shipped a failing out_pass.txt in my_gui_framework; chain the commit on the script's exit status, a habit for docs/rules/git.md.
- 2026-12-01 Optimus Prime: I asked the user whether the phone was ready though devicectl could tell me; poll the device state with Monitor, a habit for docs/rules/working_style.md.
- 2026-12-01 Optimus Prime: the 103-character socket limit bit twice in one session; make probe.Listen fail with 'path too long, set MYGUI_PROBE_DIR' in my_gui_framework probe/probe.go.
- 2026-12-01 Optimus Prime: a long grilling ends with decisions only in chat; a grill now ends by offering to save them; added to docs/rules/working_style.md.
- 2026-12-01 Optimus Prime: the transclude syntax lived in two places (Pandoc filter in ~/tmp, Vim plugin); moved the filter to ~/dot/config/pandoc/filters/transclude.lua. Done.
- 2026-12-01 Optimus Prime: ~/dot/install.sh had no step linking Pandoc filters into the user data directory; added ~/dot/lib/pandoc.sh. Done.
- 2026-12-01 Optimus Prime: Vim plugin and Pandoc filter had no shared test and drifted in one session; added ~/dot/tests/test_md_transclude.py. Done.
- 2026-12-01 Optimus Prime: ~/dot/AGENTS.md says tests run with `python3 -m pytest tests/`, but Homebrew python3 (3.15) has no pytest; fix the line in ~/dot/AGENTS.md or add pytest to ~/dot/packages/macos.sh. Open.
- 2026-12-01 Optimus Prime: the Vim plugin parsed Markdown by regex and trailed Pandoc; ~/dot/config/vim/plugin/md_transclude.vim now calls the filter on yank, one parser for both. Done.
- 2026-12-01 Optimus Prime: headless tests passed while three bugs showed only in a real Vim (`v` remap, fzf check, insert mode); a Vim mapping or picker is driven once in a Rex pane with the real vimrc; added to docs/rules/working_style.md.
- 2026-12-01 Optimus Prime: phone.sh in recsync copies 60 lines of signing code from my_gui_framework examples/ios/run.sh; move them to one shared script such as ~/dot/script/ios_sign.
- 2026-12-02 Optimus Prime: a design grilling asked for choices before hard requirements, so sync was re-decided 4 times as media, offline and no-Apple-account surfaced; add to docs/rules/working_style.md: a design grilling first collects requirements (devices, accounts, data kinds, offline), then asks for choices. Done.
- 2026-12-02 Optimus Prime: the parallel-session PreToolUse hook blocked a read-only `cat` under ~/repos/agent1 once and cost a turn; let read-only commands (cat, wc, ls, sed -n, rg) pass without the block, in the guard of the agents plugin. Open.
- 2026-12-02 Optimus Prime: a new private repo got its first commit before its hooks and guard settings were set, so a name on the private-strings list was committed and the history had to be rewritten; add to docs/rules/git.md: in a new private repo set core.hooksPath, repo.private and repo.guardDir before the first commit. Open.
- 2026-12-02 Optimus Prime: browser checks assume Google Chrome, absent on this Mac; docs/rules/browser.md names headless Firefox as the fallback. Done.
- 2026-12-02 Optimus Prime: a headless `vim -Es` check skipped the vimrc (no `~/.vimrc`; it loads through `VIMINIT`) and cost 2 turns; add to docs/rules/working_style.md: headless Vim checks pass `-u ~/dot/config/vimrc`. Open.
- 2026-12-02 Optimus Prime: docs/rules/README.md line 80 links the Task router 2 manual under /Users/raveen_kumar_personal/, a home that does not exist on this Mac, so the manual is never read here; change the link to ~/repos/task-router-2/docs/manual/README.md. Done.
- 2026-12-02 Optimus Prime: three agents changed saved data in parallel; what caught the gaps was a checker the parent wrote alone and ran on copies of the real files (old file against new, record by record); add to docs/rules/parallel_sessions.md under Briefing an agent: work that changes saved data is judged by a check the builder did not write, run on a copy of real data. Done: docs/rules/independent_check.md.
- 2026-12-02 Optimus Prime: a branch delete removed another session's commit because the plan listed the branch by a remembered count of 2, not by a fresh `git log main..BRANCH` with times and subjects; added to docs/rules/removal.md. Done.
- 2026-12-03 Optimus Prime: `toc: true` in a YAML title block gave an empty `<nav id="TOC">` in Pandoc 3.13, and a grep for the nav passed as proof, so a page shipped with no contents list; add to docs/rules/markdown.md: a contents list needs the `--toc` flag, and a published page is checked by screenshot, not grep. Done.
- 2026-12-03 Optimus Prime: no dark HTML stylesheet for Pandoc exists in ~/dot, so a one-off dark.css was hand-written in ~/tmp; add ~/dot/config/pandoc/dark.css and name it in docs/rules/theme.md. Open.
