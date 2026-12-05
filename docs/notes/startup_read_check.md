# Startup read check

A Stop hook that checks Claude Code loaded every startup rule file. Decided
2026-12-05 in a grilling session; built in the same session.

## Decisions

| # | Question                     | Decision                                             |
| - | ---------------------------- | ---------------------------------------------------- |
| 1 | What the check proves        | The files were loaded, read from the transcript      |
| 2 | Who writes the loaded list   | The hook, not the agent; no skill needed             |
| 3 | Harnesses                    | Claude Code first; pi later                          |
| 4 | When it runs                 | Stop, once per session (the first turn)              |
| 5 | Expected list                | `find-link CWD --claude` (since 2026-12-05 evening)  |
| 6 | On a mismatch                | Warn only; never block                               |

## Why the agent does not write the list

An agent that writes its own list can run `find-link` and copy it, so the
check would prove nothing. Claude Code also inlines `@` imports itself,
without Read calls. The transcript shows each inlined file as
`Contents of PATH (... instructions ...):`, so the hook reads that instead.

## How it works

1. The loaded list: every inlined `Contents of` block, plus every `.md` or
   `.txt` file a Read call opened.
2. The expected list: `find-link CWD --claude -f -j`, every rule file
   Claude Code loads at startup in the session's folder, by its own rules
   (checked against real sessions by find_link's `scripts/claude_check.sh`).
3. Missing: expected, not loaded. Extra: inlined by Claude Code, not
   expected. A Markdown file the agent opened with Read is never extra.
4. Paths are compared after resolving links, so `~/icloud/...` and
   `~/Library/Mobile Documents/...` match.
5. Every loaded file is saved, whatever find-link expects, as a flat
   tree -J list in load order to
   `~/tmp/startup_read_files_<session-id>.json`.
6. A missing or extra file is shown to the user as a system message.

Code: [startup_read.ts](../../harness/extensions/startup_read.ts), wired in
[hook.ts](../../harness/hook.ts) and
[claude_hooks.json](../../harness/claude_hooks.json). Test:
[test_startup_read.ts](../../harness/tests/test_startup_read.ts).

## Open

1. pi: it loads rules through its own extension and needs its own record of
   loaded files.
2. A subfolder CLAUDE.md that loads lazily during the first turn shows as
   extra.
