# pilot

Drives the Mac's screen from the terminal: windows, menus, clicks, drags,
keys, elements and their values, screenshots, pixel colours; the iPhone
Simulator and the Android emulator too. The tool of the
[screen-pilot skill](../SKILL.md).

## Install

`~/repos/agent1/install.py --apply` builds it into `~/.local/bin/pilot`.
By hand: `swift build -c release` here, then run `.build/release/pilot`.

It needs macOS 15.2 or later, and the terminal app that runs it needs
the Accessibility and Screen Recording permissions (System Settings >
Privacy & Security). Android needs `adb`; iOS needs Xcode's `simctl`.

## Use

Run `pilot --help`, and `pilot help` for the long form.
