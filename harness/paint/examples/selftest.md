# Paint self test

These are your instructions for this turn: run them, do not repeat them.
The painter colors only a reply Claude prints, so the test prints the
examples, photographs this pane, has a subagent judge the pictures, fixes
what it finds and runs again.

## Steps

1. Run `~/repos/agent1/harness/paint/selftest_shots begin`: it empties
   `~/tmp/paint_selftest/` and prints a token.
2. Run `~/.local/bin/agent1-paint show`. Then print, as one block of text:
   the line `SELFTEST-START <token>`, the output exactly, and the line
   `SELFTEST-END <token>`. Go straight on to the next tool call in the same
   turn: text printed before a tool call is a finished block, so the mod
   paints it at once. Never wait for the user.
3. Say hands off the pane, then run
   `~/repos/agent1/harness/paint/selftest_shots take`. It scrolls up to
   the start mark, photographs page by page down to the end mark, and
   prints how many shots it took. On an error, stop and report it.
4. Hand the pictures to a subagent, a fresh one each round, with the
   brief header from `docs/prompts/agent_brief_header.md`. It runs
   `/agents:judge2` on them with two factors, the same every round:
    - Appearance: does it look good and read easily on a dark terminal.
    - Correctness: does each painted example render the way pandoc reads
      the raw copy above it, with the markers hidden.

   Give it `~/repos/agent1/harness/paint/examples/show.txt` for the raw
   text, and nothing of this session's history. It changes no file.
   Each `NN.png` has an `NN.txt` with the page's text: a line hidden under
   the "Jump to bottom" badge or lost at a page break is read there. The
   judge opens every picture and says how many it opened. Before it calls a
   character, mark or line wrong or missing, it checks that page's `NN.txt`:
   a font can draw the right character small or thin, so a picture alone
   is not proof.
5. A pass (overall 9 or more, no factor under 7): go to step 7.
6. A fail: fix each gap and bug in `~/repos/agent1/harness/paint/`, run
   the related Go tests (`timeout 60 go test -run NAME`), rebuild with
   `~/repos/agent1/install.py --apply`, commit, and start again at step 1.
   At most 5 rounds.
7. Report: one table, a row per round (overall, Appearance, Correctness,
   what was fixed before it), the commit ids with their diffs, and the
   gaps left if round 5 did not pass. Pictures stay in
   `~/tmp/paint_selftest/`, replaced each run.

## Rules

- Fixes go only in the painter and its theme and syntax files. Never
  change `show.txt` to make a test pass.
- Never push.
