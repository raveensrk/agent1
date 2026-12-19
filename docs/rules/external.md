---
last_reviewed: 2026-12-19
---

# External systems and accounts

Split from [common.md](README.md); routed by [rules_context.ts](../../harness/extensions/rules_context.ts).

- A probe of an external system is one script taking the query as an argument; a
  second near-identical script is a rewrite, not a probe.

- A live external account is real data. Before the first write to one - a playlist, a mailbox, a third-party API - ask once and name what changes, then prototype on a scratch resource you create rather than the user's own. The real account is only touched by a command the user asked for by name.

- Before driving a website or sending the user to an office to change an
  account (cancel a mandate, close a card, ask for a refund), check the mail,
  SMS and closed tasks this machine has: it may be done already. A saved list
  can be stale, so it is not proof.

- The user's own repos, config files and machines are real data too. Run or
  drive an app under test - its CLI, TUI or GUI, and any script it calls - only
  on invented data: a sandbox home with fake repos, a temp config, fake remotes,
  and fakes for anything that calls out (AI, ssh, mail). Not even read-only: a
  "check" still fetches, and a helper may send content away. Real data only
  when the user asks for it in those words.

- When an app has a mode that changes nothing, start it in that mode, and ask
  before any action that pushes, commits, sends or deletes. sync2 syncs at
  launch; `sync2 tui -n` only checks.

- A credential materialized to disk - a browser cookie jar, a copied cookie
  database, a browser profile holding a live session - is deleted in the same tool
  call that stops needing it, never left across tool calls.
