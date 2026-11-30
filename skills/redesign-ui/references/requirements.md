# Requirements

Every requirement applies to the mockups and to the code alike. Read this
file, then the one for the app's kind:

| Kind | File                                       |
| ---- | ------------------------------------------ |
| GUI  | [requirements-gui.md](requirements-gui.md) |
| TUI  | [requirements-tui.md](requirements-tui.md) |
| CLI  | [requirements-cli.md](requirements-cli.md) |

## Shared by every kind

1. Polish: empty states, loading states and error messages say what
   happened and what to do next, in plain language. No flicker, layout
   jumps or clipped text.
2. Comfort over density: show only what the current task needs; the rest
   goes one step away.
3. Consistency and alignment come first: one spacing scale, one layout
   grid, one design per component, the same action with the same label and
   key everywhere, the same terms in the UI and the help.
4. Spacing, sizes, colors and motion come only from tokens.
5. Every feature works with the keyboard alone. No keyboard traps.
6. Works fully on macOS and Linux.
7. Help is built in and works offline.
8. Existing settings, data and scripts keep working.
