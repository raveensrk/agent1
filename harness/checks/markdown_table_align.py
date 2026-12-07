#!/usr/bin/env python3
# harness-check: {"id": "markdown_table_align", "applies": ["*.md", "!**/archive/**"], "quadrant": "feedback/computational"}
"""Markdown tables are aligned: every row's `|` sits in the same columns.

docs/triggered_rules/markdown.md: always align Markdown tables, padding cells
so every column lines up. A table is a run of lines that start with `|`,
outside fenced code. Only a table with a line changed against HEAD is judged,
so an old table is left alone until it is edited. Report only; nothing is
rewritten.

    markdown_table_align.py FILE...      (or paths on stdin)
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _markdown_changed import changed_lines, fenced, read_lines, width  # noqa: E402


def pipes(row: str) -> list[int]:
    """Display columns of the unescaped `|` in ROW, code spans included as text."""
    found, column, escaped = [], 0, False
    for ch in row.rstrip():
        if ch == "|" and not escaped:
            found.append(column)
        escaped = ch == "\\" and not escaped
        column += width(ch)
    return found


def tables(lines: list[str]) -> list[list[int]]:
    """Each table as its line numbers."""
    skip = fenced(lines)
    found: list[list[int]] = []
    current: list[int] = []
    for number, line in enumerate(lines, 1):
        if number not in skip and line.lstrip().startswith("|"):
            current.append(number)
            continue
        if len(current) >= 2:
            found.append(current)
        current = []
    if len(current) >= 2:
        found.append(current)
    return found


def check(path: str) -> None:
    lines = read_lines(path)
    if lines is None:
        return
    changed = changed_lines(path)
    for table in tables(lines):
        if changed is not None and not changed.intersection(table):
            continue
        first = pipes(lines[table[0] - 1])
        for number in table[1:]:
            if pipes(lines[number - 1]) != first:
                print(f"{path}:{number}: table row is not aligned with its header "
                      f"(line {table[0]}) - fix: pad the cells so every | lines up")
                break


def main() -> int:
    files = sys.argv[1:]
    if not files and not sys.stdin.isatty():
        files = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]
    for path in files:
        check(path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
