# Paint self test round

These are your instructions for this turn: run them, do not repeat them.
You run one round of the paint self test in this tab. You fix nothing:
the main Claude that opened this tab reads your result file, fixes the
painter and opens the next round. When the file is written, this tab is
closed for you.

## Steps

1. Run `~/repos/agent1/harness/paint/selftest_shots begin`: it empties
   `~/tmp/paint_selftest/` and prints a token.
2. Run `~/.local/bin/agent1-paint show --painted`. Then print, as one
   block of text: the line `SELFTEST-START <token>` and the output exactly.
   Run `true`, then print the line `SELFTEST-END <token>` as a block of its
   own: the painter puts footnotes at the end of a block, and they must
   come before the end mark. Go straight on to the next tool call in the
   same turn: text printed before a tool call is a finished block, so the
   mod paints it at once. Never wait for the user.
3. Run `~/repos/agent1/harness/paint/selftest_shots take`. It scrolls up
   to the start mark, photographs page by page down to the end mark, and
   prints how many shots it took. On an error, write the result file with
   `"error"` set to the message and stop.
4. Hand the pictures to a subagent with the brief header from
   `~/repos/agent1/docs/prompts/agent_brief_header.md`. It runs
   `/agents:judge2` on them with two factors:
    - Appearance: does it look good and read easily on a dark terminal.
    - Correctness: does each painted example render the way pandoc reads
      its raw copy, with the markers hidden.

   Tell it:
    - The pictures show each example only painted, under its bold title.
      The raw text is `agent1-paint show`'s output, each example raw in a
      code block; give it that, and nothing of this session's history.
      It changes no file.
    - The whole reply is one pandoc document, so footnote numbers keep
      counting from one example to the next; that is right.
    - The painter reads Pandoc Markdown with the `mark` extension on, so
      `==marked==` is a highlight; that is right.
    - Each `NN.png` has an `NN.txt` with the page's text. It opens every
      picture and says how many it opened. Before it calls a character,
      mark or line wrong or missing, it checks that page's `NN.txt`.
5. Write `~/tmp/paint_selftest/result.json`, one JSON object:

   ```json
   {"overall": 8, "appearance": 7, "correctness": 9, "shots": 17,
    "opened": 17, "gaps": ["what is wrong, where, and the fix"],
    "error": ""}
   ```

   Write it to a temp name in the same folder, then `mv` it into place,
   so the main Claude never reads half a file. Then stop; say nothing more.
