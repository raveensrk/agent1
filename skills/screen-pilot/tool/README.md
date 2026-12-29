# pilot

Drives the Mac's screen from the terminal: windows, menus, clicks, drags,
scrolling, keys, elements and their values, screenshots, pixel colours; the
iPhone Simulator and the Android emulator too. It shows every action in
yellow, and Esc twice stops it. The tool of the
[screen-pilot skill](../SKILL.md).

## Install

`~/repos/agent1/install.py --apply` builds it into `~/.local/bin/pilot`.
By hand: `swift build -c release` here, then run `.build/release/pilot`.

It needs macOS 15.2 or later, and the terminal app that runs it needs
the Accessibility and Screen Recording permissions (System Settings >
Privacy & Security). Android needs `adb`; iOS needs Xcode's `simctl`.

## Use

Run `pilot --help`, and `pilot help` for the long form.

## Repeat an approved form step

Put these commands in `~/tmp/title.steps`. Adjust the field label for the
app. This example assumes the form is open and the title is empty.

```text
place Firefox --screen main
wait --app Firefox --el "AXTextField:Title field"
click --app Firefox --el "AXTextField:Title field"
type-param 1
```

Run `pilot run ~/tmp/title.steps -- "ALU Design"`. The number after
`type-param` selects a text argument, starting at 1. Missing parameters
stop the run before any action. Do not pass secrets on the command line.
Check the title before submitting. Record the saved ID before starting
the next item. There is no automatic replay or resume.

## Capture the visible page

With Firefox in front, use
`pilot shot Firefox --el AXWebArea: --out ~/tmp/page.png`.
This captures the visible page, not browser chrome or offscreen content.
The printed rectangle uses screen coordinates. Subtract its origin once
to position annotations. Check for overlays and redact before publishing.
