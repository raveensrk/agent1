# Requirements: TUI

For a full-screen terminal app. The terminal owns the window, the font and
the font size; the app owns the cells.

## 1. Grid and size

1. Design on the cell grid: one spacing scale in cells (1, 2, 4), shared
   columns across every screen.
2. Usable at 80x24. Panels hide or stack as the terminal narrows; nothing
   clips or wraps badly. Resizing never loses the selection.
3. Surfaces, spacing and type weight (bold, dim) separate areas. Avoid a
   box border around every pane.

## 2. Color: one dark look

1. One built-in dark look, in 24-bit color. No themes, no theme picker, no
   light version, unless the user asks for one.
2. Color carries meaning: one accent, and one fixed color per meaning (such
   as overdue, due, done). Never color alone: pair it with a symbol or word.
3. Fall back cleanly on terminals without 24-bit color (256, then 16
   colors). `NO_COLOR` turns color off and the app stays usable.
4. WCAG 2.2 AA contrast for text and the focus mark.

## 3. Views, not windows

1. One screen. Views are tabs in a top bar, switched by `Tab` and number
   keys. No in-app windows.
2. Several instances may run at once on the same data: writes are safe, and
   the others reload.
3. Overlays (add, pick, search, help) open over the view and close with
   `Esc`, returning to the same row.

## 4. Keyboard

1. A hint bar always shows the keys for the current view.
2. Vim-style movement plus arrow keys. The same key means the same action
   in every view.
3. The focused row or pane is always clearly marked.
4. `?` opens a searchable key sheet inside the app. The mouse is optional.

## 5. Motion

1. Characters only: fades, slides and reveals by cell. 100-250 ms. Each has
   a purpose; none blocks a key press.
2. One setting turns motion off or down. Off replaces motion with instant
   changes.

## 6. Symbols

1. Only glyphs that common monospace fonts have. No Nerd Font needed unless
   the user asks.
2. Every symbol and mark is explained in the help, and in a legend on the
   mockups.
