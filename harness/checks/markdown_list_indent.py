#!/usr/bin/env python3
# harness-check: {"id": "markdown_list_indent", "applies": ["*.md", "!**/archive/**"], "quadrant": "feedback/computational"}
"""Markdown list items nest in steps of 4 spaces, one space after the marker.

docs/triggered_rules/markdown.md: a list item's indent is a multiple of 4, and a bullet
(`-`, `*`, `+`) or number (`1.`, `1)`) is followed by exactly one space. So:

    - Shell
        - Bash
            1. shellcheck

Fenced code blocks and YAML frontmatter are skipped. A line inside a list that
is not a marker line is continuation text and is left alone.

    markdown_list_indent.py FILE...      (or paths on stdin)
"""
from __future__ import annotations

import re
import sys

ITEM = re.compile(r"^( *)([-*+]|\d{1,9}[.)])( +)\S")
FENCE = re.compile(r"^ *(```|~~~)")
RULE = re.compile(r"^ *([-*_])( *\1){2,} *$")  # a thematic break, not a list


def frontmatter_end(lines: list[str]) -> int:
    if not lines or lines[0].strip() != "---":
        return 0
    for number, line in enumerate(lines[1:], 2):
        if line.strip() in ("---", "..."):
            return number
    return len(lines)


def check(path: str) -> None:
    try:
        lines = open(path, encoding="utf-8").read().splitlines()
    except (OSError, UnicodeDecodeError):
        return
    skip = frontmatter_end(lines)
    fence = None
    for number, line in enumerate(lines, 1):
        if number <= skip:
            continue
        opened = FENCE.match(line)
        if opened:
            mark = opened.group(1)
            fence = None if fence == mark else (fence or mark)
            continue
        if fence or RULE.match(line):
            continue
        item = ITEM.match(line)
        if not item:
            continue
        indent, marker, gap = (len(item.group(1)), item.group(2), len(item.group(3)))
        if indent % 4:
            want = 4 * round(indent / 4) or 4
            print(f"{path}:{number}: list indent {indent} is not a multiple of 4 - "
                  f"fix: indent nested items 4 spaces per level (here {want})")
        elif gap != 1:
            print(f"{path}:{number}: {gap} spaces after '{marker}' - fix: one space")


def main() -> int:
    files = sys.argv[1:]
    if not files and not sys.stdin.isatty():
        files = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]
    for path in files:
        check(path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
