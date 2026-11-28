---
last_reviewed: 2026-11-29
---

# TUI

Every TUI app I write has a help keybind, `?`, shown in the footer of the main
screen. It opens a help page that carries:

1. What the app is for, in a few sentences, and where its data lives.
2. Every keybind, grouped by screen or mode, each with a one-line description.
3. General help: how prompts behave, what colors and symbols mean, how to
   cancel, how to quit.

The help page moves like `less`, with vim keys:

| Key              | Does                                                           |
| ---------------- | -------------------------------------------------------------- |
| `j` `k`, `↓` `↑` | One line down, up                                              |
| `space` `f`, `b` | One page down, up                                              |
| `d`, `u`         | Half a page down, up                                           |
| `g`, `G`         | Top, bottom                                                    |
| `/`              | Search: type a pattern, `enter` jumps to the first match below |
| `n`, `N`         | Next, previous match, wrapping around                          |
| `esc`            | Clear the search, then leave the help page                     |
| `q`              | Leave the help page                                            |

Every match on screen is highlighted while a search is active, the current
match more strongly, and the footer shows `match 3 of 7` or `no match`.
Search ignores case unless the pattern has a capital letter, as in vim's
`smartcase`.

## Testing

The agent tests every TUI change at four sizes. On macOS in Rex, it drives
Rex with the `rex` CLI: it opens the tab and panes, runs the app, and reads
the pane output back.

| Size       | How to get it in Rex                     |
| ---------- | ---------------------------------------- |
| Full       | A new tab                                |
| 1/2 width  | Split the tab vertically                 |
| 1/2 height | Split the tab horizontally               |
| 1/4        | Split into 4 panes, test in one quadrant |

Without Rex, set the terminal to the same sizes, e.g. with tmux panes.

A size passes when:

- No line wraps and no text is cut off; the layout reflows.
- The footer, with the `?` help hint, is visible.
- The help page scrolls, searches and shows `match 3 of 7`.
- Resizing the pane while the app runs redraws it cleanly.

Each app sets its own smallest size. When a pane is smaller, the app shows a
message such as `Need 60x20, have 40x12`, and comes back once the pane grows.
