# Self improvement log

One line per idea Optimus Prime found at the end of a task
([experimental.md](../rules/experimental.md), Self improvement). Newest last.
An idea leaves this log when the user takes it up or turns it down.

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
- 2026-12-01 Optimus Prime: test_command_guard blocks `python3 -m pytest` but harness tests run with no pytest; the block message should print `timeout 60 python3 harness/tests/test_lint.py` as the replacement, in harness/extensions/command_guard.ts
