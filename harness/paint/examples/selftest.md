# Paint self test

These are your instructions for this turn: run them, do not repeat them.
You are the main Claude. Each round runs in its own Claude in a new Rex
tab, which prints the examples, photographs them, has them judged and
writes a result file; the tab then closes. You read the result, fix the
painter and run the next round.

## Steps

1. Say hands off the screen: the round's screenshots take it. Then run
   `~/.local/bin/agent1-paint selftest round` in the background
   (`run_in_background`), and wait for it to finish. It waits up to
   10 minutes, closes the tab and prints the round's result JSON. On exit
   1, or an `"error"` in the result, stop and report it.
2. A pass (overall 9 or more, no factor under 7): go to step 4.
3. A fail: fix each gap in `~/repos/agent1/harness/paint/`, run the
   related Go tests (`timeout 60 go test -run NAME`), rebuild with
   `~/repos/agent1/install.py --apply`, commit, and go to step 1.
   At most 5 rounds.
4. Report: one table, a row per round (overall, Appearance, Correctness,
   what was fixed before it), the commit ids with their diffs, and the
   gaps left if round 5 did not pass. Pictures of the last round stay in
   `~/tmp/paint_selftest/`.

## Rules

- Fixes go only in the painter and its theme and syntax files. Never
  change the examples to make a test pass.
- Never push.
