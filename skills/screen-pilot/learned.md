# Learned

What runs of screen-pilot found out, one dated line per fact, by app.
Read before every run. Rules for writing here are in
[SKILL.md](SKILL.md), section 6.

## Any Mac app

- 2026-12-05: a drag needs real dragged events between down and up;
  `pilot drag` sends them. A jump from start to end is ignored by canvas
  apps.
- 2026-12-05: a popover is a window of its own in `pilot windows`, and
  its buttons show up in `pilot tree` only while it is open.
- 2026-12-05: ids from `pilot tree` shift when anything appears; address
  elements by role and label instead.
- 2026-12-05: an open popover swallows the next click; close it with
  `pilot key esc` before the next step.
- 2026-12-06: a SwiftUI lazy list keeps only rows near the viewport in
  `pilot tree`; a row scrolled away is gone, so check a scroll by the
  frame of a row that should now be on screen.
- 2026-12-06: a tree read during a page transition shows frames
  mid-slide; wait about 600 ms before reading positions.
- 2026-12-17: a text colour judged from a whole-window shot was wrong
  (black read as white). Read it with `pilot pixel X Y --expect RRGGBB`
  on a glyph, or crop and enlarge first (`sips -c H W --cropOffset Y X`,
  then `sips -Z 1000`).
- 2026-12-17: `pilot shot APP --rect X,Y,W,H` takes screen points, not
  window points: add the window's x and y from `pilot place`. A window on
  the other display has a negative or large x.
- 2026-12-21: `grid` fills every cell exactly in TextEdit and Script
  Editor. A window cell is a test only with an app that resizes freely.
- 2026-12-21: fixed or minimum sizes make a cell miss: Calculator keeps
  its size, Chess keeps its shape, Clock stays at least 600x640 and Font
  Book at least 532 tall.
- 2026-12-21: macOS gives no minimum size; asking a window for 1x1 and
  reading it back does. `grid` then refuses a layout an app cannot fit,
  puts every window back and prints `try:` presets that fit.
- 2026-12-21: a tall window moved into a bottom cell was cut at the
  screen's bottom edge and kept that height. Setting the size before the
  move as well fixed it.
- 2026-12-27: `grid` filled all five presets exactly on both of two displays,
  with TextEdit, Script Editor, Dictionary and Preview.
- 2026-12-27: opening apps adds Dock icons, which can shrink the Dock and move
  the usable edge (7 points here). Run `pilot screens` again after the
  apps are open, before judging a frame.

## Terminal (Rex, Claude Code)

- 2026-12-17: the output of a `!` command in Claude Code shows colour
  codes as raw text. Show coloured output in a Rex pane instead:
  `rex split -b "$REX_BLOCK" --split=right -- CMD`.
- 2026-12-17: Rex's Improve Text Contrast setting changes a text colour
  that is close to its background; turn it off to judge colours exactly.

## Freeform

- 2026-12-24: `File>Delete` is off while a board is open. Go back to the
  list of boards, click yours, check it in a `shot`, then delete.
- 2026-12-22: this Freeform no longer puts canvas shapes in the tree:
  `pilot tree` shows no `AXLayoutItem`, so every 2026-12-05 line below
  that reads, sets or acts on a shape fails. Insert still works
  (`menu Freeform "Insert>Shape>NAME"`; no Square, use Rectangle) but
  only while Freeform is in front: `pilot activate Freeform` first. Find
  shapes by their colour in a `pilot shot` (one pixel per point); a new
  shape is blue `5ac4f6`, selected, about 150x150 near mid-window. Move
  it with `drag` from its centre, size it with `drag` from its lower-right
  corner while selected.
- 2026-12-22: fill colour: select the shape, `menu Freeform
  "Format>Show Colours"`, pick RGB Sliders in the panel's pop-up, click
  the Hex Colour field, `key cmd+a`, `type RRGGBB`, `key return`; check
  with `pixel`. After the panel had focus, the next `drag` only brings
  the board back, even after `pilot activate Freeform`: size and move a
  shape first, colour it last, then `click` empty canvas and wait 700 ms.
  The pencils are about 10 pt wide; aiming at one by eye or by a vision
  model misses.
- 2026-12-22: a board scrolls between runs, so a shape's old position is
  wrong later: find it in a new `pilot shot --rect` before `pixel`.
- 2026-12-22: the Colours panel hides while Freeform is not in front, and
  while it has focus `pilot shot Freeform` captures the panel, not the
  board: shoot the board with `--rect`. Its slider pop-up opens with the
  current item under the mouse, so pick an item by typing its name
  (`type RGB`, `key return`), not by position. The panel's background
  is `1b1b21`, about 252x422.

- 2026-12-05: shapes are `AXLayoutItem` under one `AXLayoutArea`, named
  by shape (Rectangle, Square, Triangle), with exact frames. A new shape
  is last (`AXLayoutItem:#last`), selected, 150x150, mid-window.
- 2026-12-05: insert with `menu Freeform "Insert>Shape>NAME"`: Rectangle,
  Rounded Rectangle, Oval, Triangle, Right Triangle, Arrow, Double Arrow,
  Diamond, Quote Bubble, Callout, Polygon, Star.
- 2026-12-05: `pilot set --frame` places a shape exactly. Position sets
  only while the shape is selected, and size only through the
  lower-right `AXHandle`; `set` does both by itself.
- 2026-12-05: fill colour without the mouse: `act --action "Show format
  options"` on the shape, `act --el "AXButton:Fill Inspector"`, `act --el
  AXButton:COLOUR`, `key esc`. Colours: white, grey, black, cyan,
  magenta pink, dark indigo, red, orange, light amber, green, teal, blue.
- 2026-12-05: fills read back with `pilot pixel` as: blue 295ff4, red
  ea4d3d, light amber f6ce46, orange ef8d00, teal 5ac4f6, green 64c466,
  grey bfbfbf, cyan 6ce4cf. Allow `--tol 40`.
- 2026-12-05: deselect with `menu Freeform "Edit>Deselect All"`; setting
  `--selected no` is ignored.
- 2026-12-05: a new board is ready when `wait --el AXLayoutItem: --gone`
  passes, about 1 s after `File>New Board`.
- 2026-12-05: shift-click adds to the selection; dragging one selected
  shape moves them all; `key cmd+z` undoes the move.
- 2026-12-05: a house of 5 shapes, placed and coloured, takes 39 steps
  and 7.5 s at the default `--settle 80`.
- 2026-12-05: a new shape draws over the older ones, so insert back to
  front. Labels follow the shape's form: Oval or Circle, Rectangle or
  Square, Rounded rectangle; both triangle kinds are Triangle.
- 2026-12-05: rotate with `act --action clockwise` or `anticlockwise`, 90
  degrees each. Order matters: `set --size` first (width and height as
  they are before the turn), then rotate, then `set --pos`. Sizing after
  a turn goes wrong; the read-back catches it.
- 2026-12-05: a right triangle has its upright side on the left; one
  anticlockwise turn mirrors it. Two turns point a triangle down.
- 2026-12-05: clear a board with `key cmd+a`, `key delete`, then `wait
  --el AXLayoutItem: --gone`.
- 2026-12-05: boards in the browser (`act --el "AXButton:Go Back"`) are
  `AXButton` labelled "Board: TITLE, DAY, TIME". Click one to select,
  `click --mod cmd` to add more; their selection cannot be read back, so
  take a `shot` before deleting. `menu Freeform "File>Delete"` asks
  nothing and moves them to Recently Deleted; the counts in the sidebar
  confirm it.
- 2026-12-05: a rocket of 6 shapes with 3 rotations takes 53 steps and
  9.8 s.

## Gramps

- 2026-12-28: a GTK app: `pilot tree` shows only the title bar, so click
  by points from a `pilot shot`. The macOS menu bar works with `pilot
  menu`, such as `menu Gramps "Add>Family"`.
- 2026-12-28: a dialog can open 32 points higher the second time; read its
  frame with `pilot windows Gramps` before clicking in it.
- 2026-12-28: the people picker sorts unlike the main list; select by the
  ID column and check it in a `shot` before OK. Each picked child then
  opens a Child Reference Editor that needs its own OK.
- 2026-12-28: read a save back from `sqlite.db` in the tree's folder with
  `sqlite3 -readonly`, column `json_data`.

- 2026-12-28: many people at once: write a CSV and use `Family
  Trees>Import...` (it clears the undo history, so back up first). IDs in
  brackets, such as `[I0002]`, attach to people already in the tree.
- 2026-12-28: in its file chooser, click a row, then `key control+l` opens
  the path field; typing `/` starts a search instead.
- 2026-12-28: on the command line, `-O TREE -i FILE` alone imports but did
  not exit; add `-a tool -p name=check` and it checks the tree and exits.
  `GRAMPSHOME` points it at a sandbox.

## iPhone Simulator

- 2026-12-05: the window shows the phone's screen as its one large
  `AXGroup`, at one Mac point per device point when the window is at its
  normal size. `pilot ios` maps device points onto it.
- 2026-12-05: the app inside is not in the accessibility tree; read it
  with `pilot ios shot`.
- 2026-12-05: a click is a tap, a drag is a swipe. Holding Option mirrors
  the pointer through the screen's middle as a second finger: that is the
  pinch `pilot ios zoom` makes.
- 2026-12-05: Photos: in Select mode a swipe along a row selects the row;
  the count at the bottom confirms it.
- 2026-12-05: two-finger pan (Option+Shift) is not tried yet.

## Android emulator

- 2026-12-05: `pilot android tree` lists the screen with labels and
  frames in device pixels; `android tap --el LABEL` taps by label.
- 2026-12-05: the launcher's app drawer opens with a swipe up from the
  lower third of the screen, about 300 ms.
- 2026-12-05: pinch has no adb command; not tried yet.

## Firefox

- 2026-12-17: after `pilot place Firefox`, check `pilot tree Firefox` for
  `AXWebArea` and page controls. If only window buttons appear, retry
  after loading before falling back to a screenshot.
- 2026-12-17: tabs appear as `AXRadioButton`. After switching tabs or
  resuming, verify the address and `AXWebArea` before acting. A tab title
  alone can match the wrong project.
- 2026-12-17: `pilot shot Firefox` starts at the window corner. Subtract
  the window origin and any crop offset from screen coordinates when
  positioning redactions. Check the result before publishing.
- 2026-12-15: `firefox -new-tab URL` opens a page in the running window
  with no clicks.
- 2026-12-15: a site menu that opens on hover can close on the first
  click; a second click on it opens it.

## OBS

- 2026-12-23: two `AXButton` elements are named "Remove": the upper one
  is for Scenes, the lower one for Sources. Pick by frame.
- 2026-12-23: Remove opens a dialog that names the source. Read it with
  `pilot tree OBS`, then `pilot act --el AXButton:Yes --app OBS`.
- 2026-12-23: a macOS Screen Capture source also records system audio; a
  macOS Audio Capture source beside it records the same sound twice.
- 2026-12-23: a minimized window still answers `pilot tree`, and `pilot
  place OBS` prints a frame for it. Check `pilot windows OBS` first; if it
  is not listed, set `AXMinimized` to false through System Events.
- 2026-12-23: the add-filter menu does not show in `pilot tree`; read it
  from a cropped `pilot shot`. The filter's value field takes a click,
  cmd+a, the number, then tab, and reads back in the tree.
- 2026-12-23: after the Mac sleeps (lid closed), Screen Capture stays
  frozen, with no system audio, while the timer counts. Reopen OBS, and
  check that the clock in a recorded frame is the current time.

## Microsoft Teams

- 2026-12-23: Settings does not show in `pilot tree`. Open it with `pilot
  menu`, then click by a `pilot shot` and read the result from another.
