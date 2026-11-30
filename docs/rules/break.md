---
last_reviewed: 2026-11-30
---

# Break

After 15 minutes of work I take a 15 minute break, and the harness holds me to
it. [break_reminder.ts](../../harness/extensions/break_reminder.ts) decides it,
in Claude Code and in pi; this file says what it does and what an agent does
around it.

## The clock

- One clock for every session and every harness: the time at the desk, kept in
  `~/.local/state/agent1/break.json`.
- The first prompt after a break starts the work clock. 15 minutes later a
  break is due.
- Once a break is due, a prompt goes through only after 15 minutes with no
  prompt accepted. Time away counts whenever it was taken, so a break that
  began before the reminder is not served twice.
- Only my prompts wait. A running agent finishes its work.
- The reminder is one harness line, printed once per work stretch at the first
  hook event after the time is up. A hook has no timer: with nothing running,
  the held prompt is the reminder.

## The way out

- `break skip` lifts the wait once, starts a new 15 minutes and is logged.
  In Claude Code it is a prompt of exactly those words; in pi it is
  `/break skip`.
- From a shell, with the clock's state:

```bash
node --experimental-strip-types ~/repos/agent1/harness/hook.ts break skip
node --experimental-strip-types ~/repos/agent1/harness/hook.ts break status
```

- The status line counts the skips taken today.

## For the agent

- The skip is mine to take. Never run `break skip`, edit the state file or
  route a prompt around the hook to get past a break.
- The break is no reason to stop: go on with the work in hand, and take the
  recommended option where an answer would have been needed, saying so.
- Do not add a break reminder to a reply. The harness line is the reminder.

## Limits

- Claude Code's prompt hook cannot tell a headless run from a typed prompt, so
  `claude -p` from a script waits during a break as well. pi without a UI holds
  nothing.
- A harness without the hook (a cloud session, Codex) holds nothing and does
  not move the clock.
