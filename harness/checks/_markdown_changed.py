"""Shared by the Markdown checks: which lines of a file changed, and its layout.

A rule about how a line is written applies to lines written or edited now:
docs/triggered_rules/markdown.md says not to rewrap lines you did not change.
So a check that judges single lines asks changed_lines() first.

changed_lines(PATH) is the set of line numbers that differ from HEAD, from
`git diff -U0 HEAD`. A file outside git, untracked, or new counts as all
changed; None means "every line".
"""
from __future__ import annotations

import os
import re
import subprocess
import unicodedata

HUNK = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@")
FENCE = re.compile(r"^ *(```|~~~)")


def changed_lines(path: str) -> set[int] | None:
    """Line numbers of PATH that differ from HEAD; None when every line counts."""
    folder = os.path.dirname(os.path.abspath(path))
    name = os.path.basename(path)
    def run(*args: str) -> subprocess.CompletedProcess:
        return subprocess.run(["git", "-C", folder, *args], capture_output=True, text=True, timeout=20)
    try:
        tracked = run("ls-files", "--error-unmatch", "--", name)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if tracked.returncode:
        return None
    diff = run("diff", "-U0", "HEAD", "--", name)
    if diff.returncode:
        return None
    lines: set[int] = set()
    for line in diff.stdout.splitlines():
        hunk = HUNK.match(line)
        if hunk:
            start, count = int(hunk.group(1)), int(hunk.group(2) or "1")
            lines.update(range(start, start + count))
    return lines


def width(text: str) -> int:
    """Columns TEXT takes in a terminal: wide characters count 2."""
    return sum(2 if unicodedata.east_asian_width(ch) in "WF" else 1 for ch in text)


def frontmatter_end(lines: list[str]) -> int:
    """The last line number of YAML frontmatter, or 0 when there is none."""
    if not lines or lines[0].strip() != "---":
        return 0
    for number, line in enumerate(lines[1:], 2):
        if line.strip() in ("---", "..."):
            return number
    return len(lines)


def fenced(lines: list[str]) -> set[int]:
    """Line numbers inside fenced code blocks, fences included."""
    inside: set[int] = set()
    fence = None
    for number, line in enumerate(lines, 1):
        opened = FENCE.match(line)
        if opened:
            inside.add(number)
            mark = opened.group(1)
            fence = None if fence == mark else (fence or mark)
            continue
        if fence:
            inside.add(number)
    return inside


def read_lines(path: str) -> list[str] | None:
    try:
        return open(path, encoding="utf-8").read().splitlines()
    except (OSError, UnicodeDecodeError):
        return None
