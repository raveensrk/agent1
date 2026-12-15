---
description: Turn the telegraph voice on or off, or show its state; off by default
argument-hint: "on|off|status"
allowed-tools: Bash(~/repos/agent1/harness/hook.ts:*)
---

!`~/repos/agent1/harness/hook.ts telegraph $ARGUMENTS`

If the line above says `on`, read the rule file it names and write in that
voice from this reply on. If it says `off`, drop that voice from this reply on.
Then repeat the line to the user, nothing else.
