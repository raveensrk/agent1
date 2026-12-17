---
last_reviewed: 2026-12-13
---

# Color spans

How to color text in a reply. The reply painter (`agent1-paint`) draws true
color (24-bit) in the terminal.

Use color spans and divs only where the painter runs: Claude Code with the
painter on. In pi, Codex, or with `agent1-paint off`, a span shows as raw
`[word]{.red}`, so write plain text and use the status labels instead.

## Status

The painter colors four states, so write them in a form it can see: warning
yellow, error or danger red, success green, note blue. The forms are a div
(`::: {.warning}`, `.error`, `.danger`, `.success`, `.note`) or a label that
starts a line (`Warning:`, `Error:`, `Success:`, `Note:`). An emoji colors
nothing; to color a whole line, wrap it in a color span.

## Spans and divs

Color spans and color divs color any text: `[word]{.red}` or
`[word]{color=#ff8800}` for inline text, down to single characters
(`wo[r]{.red}d`), and `::: {.red}` ... `:::` for a block. Names:
`agent1-paint -h`.

Use any hex with `color=#rrggbb` when a named color does not fit: a shade
that reads well on the dark background, or one color per item when there
are more items than names. Pick hex colors that stand apart from plain text:
bright and saturated, never near grey or white, and spread around the color
wheel so no two look alike.

Color does not show on inline code, which keeps its own look: color a plain
word next to it, as in ``[added]{.green} `x` ``.

A span takes a background with `bg=#rrggbb`, alone or beside a text color:
`[text]{fg=#000 bg=#1e8c3a}`. `fg=` and `color=` are the same. Spans only,
not divs. Pick text and background with strong contrast: a terminal with a
minimum contrast setting swaps a text color that is too close to its
background.

`[text]{.go}` is bold black on a green bar. It is kept for the line that
tells the user to exit: the all-done verdict. Use it nowhere else.

## When to color

1. Use color when it makes a reply faster to read: the key word in a
   paragraph, a value that changed, a pass or fail, which item is which.
2. Color at most a few words per paragraph, keep one meaning per color in a
   reply, and never color for decoration.
3. Status still uses the forms in [Status](#status).
4. Keep the meaning in the words too ("failed", "worst"): color adds to
   them, never replaces them.
5. Never color a span the same as the block around it, such as a red word
   in an `.error` div; it changes nothing.

## Nesting

Spans nest to any depth, spans in spans and spans in divs: the innermost
color wins, and the outer color comes back after it closes. Nest only when
the inner part means something more than the outer, such as one failed step
inside a green summary; two levels is usually enough.

```markdown
::: {.green}
All checks passed except [step 3, which [timed out]{.red}]{.yellow}.
:::
```
