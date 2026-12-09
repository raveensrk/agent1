---
description: Turn the bat reply painter on or off, show or hide the Markdown markers, show its state, show every Markdown example raw, then painted, as a reply, or self test the render
argument-hint: "on|off|markers show|hide|status|show [GROUP] [--html]|selftest run|round|guide"
allowed-tools: Bash(~/.local/bin/agent1-paint:*)
---

!`~/.local/bin/agent1-paint $ARGUMENTS`

If the output above starts with `# Paint self test`, follow it as your
instructions instead. Otherwise repeat the output above to the user
exactly as it is, nothing else: no introduction, no summary, no change to
a single character.
