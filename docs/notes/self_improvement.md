# Self improvement log

One line per idea Optimus Prime found at the end of a task
([experimental.md](../rules/experimental.md), Self improvement). Newest last.
An idea leaves this log when the user takes it up or turns it down.

- 2026-11-30: agent1.md section CLI lacks a rule that a read-only verb with one kind runs bare; would change docs/rules/agent1.md.
- 2026-11-30 Optimus Prime: an "unused apps" scan must check running processes and login items before listing an app as unused (Stats was listed as idle while running); add to docs/rules/removal.md.
- 2026-11-30 Optimus Prime: GNU `stat` is first on PATH here, so BSD `stat -f %z` fails; add to docs/rules/macos.md: use `wc -c < file` or `/usr/bin/stat -f`.
- 2026-11-30 Optimus Prime: `! <command>` has no TTY, so never suggest it for a `sudo` command; add to docs/rules/removal.md: hand sudo steps over as a command to run in a real terminal pane.
