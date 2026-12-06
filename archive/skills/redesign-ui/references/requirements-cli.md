# Requirements: CLI

For commands that print and exit. The redesign covers what is printed:
output layouts, help text, error messages and prompts.

## 1. Keep the interface

1. Verbs, options, exit codes and machine output (`--json` and the like)
   stay exactly as they are, unless the user asks to change them.
2. Scripts that parse today's plain output keep working, or the brief lists
   each break and the user approves it.

## 2. Output

1. Aligned columns, a clear order, the most important thing first. Fits 80
   columns; uses more when the terminal is wider.
2. Color and symbols only when writing to a terminal. Off when piped, and
   under `NO_COLOR`. Never color alone: pair it with a symbol or word.
3. Results on stdout, messages on stderr.
4. No motion but a spinner or progress line for slow work, on a terminal
   only.

## 3. Help and errors

1. `--help` for every verb: one line on what it does, usage, options,
   one or two examples.
2. An error says what went wrong and what to try next, and names the exact
   command when there is one.
3. The same terms in output, help and errors.

## 4. Mockups

1. Before and after transcripts of real commands, drawn as SVG, including
   one empty result, one error and one piped (no color) run.
