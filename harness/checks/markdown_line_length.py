#!/usr/bin/env python3
# harness-check: {"id": "markdown_line_length", "applies": ["*.md", "!**/archive/**"], "quadrant": "feedback/computational"}
"""Markdown lines written or edited now are 80 columns or fewer.

docs/triggered_rules/markdown.md: keep every line you write or edit to 80
columns or fewer, tables included. Exempt: YAML frontmatter, and a line whose
only overflow is one unbreakable token, such as a URL or a link - the token
that crosses column 80 is the line's last. Lines that did not change against
HEAD are left alone: the rule says not to rewrap them. Report only; nothing is
rewritten.

    markdown_line_length.py FILE...      (or paths on stdin)
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _markdown_changed import changed_lines, frontmatter_end, read_lines, width  # noqa: E402

LIMIT = 80


def one_token_overflow(line: str) -> bool:
    """The only text past column LIMIT is the line's last token, and it cannot
    be wrapped: a URL, a link, or one word longer than half the limit. An
    ordinary word that crosses the limit can move to the next line."""
    stripped = line.rstrip()
    last_space = stripped.rfind(" ")
    head = stripped[: last_space + 1] if last_space >= 0 else ""
    token = stripped[last_space + 1:]
    unbreakable = "://" in token or "](" in token or width(token) > LIMIT // 2
    return width(head) <= LIMIT and unbreakable


def check(path: str) -> None:
    lines = read_lines(path)
    if lines is None:
        return
    changed = changed_lines(path)
    skip = frontmatter_end(lines)
    for number, line in enumerate(lines, 1):
        if number <= skip or (changed is not None and number not in changed):
            continue
        columns = width(line.rstrip())
        if columns <= LIMIT or one_token_overflow(line):
            continue
        print(f"{path}:{number}: line is {columns} columns, limit {LIMIT} - "
              f"fix: wrap it at a space before column {LIMIT + 1}")


def main() -> int:
    files = sys.argv[1:]
    if not files and not sys.stdin.isatty():
        files = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]
    for path in files:
        check(path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
