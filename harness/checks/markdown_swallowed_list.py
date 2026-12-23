#!/usr/bin/env python3
# harness-check: {"id": "markdown_swallowed_list", "applies": ["*.md", "!**/archive/**"], "quadrant": "feedback/computational"}
"""A Markdown list has a blank line above it.

docs/triggered_rules/markdown.md: Pandoc Markdown is the default dialect, and
there a list never interrupts a paragraph. With no blank line above it, every
item joins the paragraph and renders as one run of text. GitHub shows the list
anyway, so the mistake is easy to miss.

panache decides it, with its swallowed-list-marker rule: it knows nested lists,
quotes and code blocks. Whole files are judged, not only changed lines, because
the list is broken for every reader. Report only; nothing is rewritten.

panache reports a wrapped list again at each later item. One blank line fixes
them all, so only the first finding of a paragraph is printed.

    markdown_swallowed_list.py FILE...      (or paths on stdin)
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys

FINDING = re.compile(r"^(?P<path>.+?):(?P<line>\d+):\d+: \w+\[swallowed-list-marker\]")
PARAGRAPH_END = re.compile(r"[\s>]*(```|~~~|$)")  # a blank line, also inside a quote, or a code fence
BATCH = 500  # paths per panache call, well under the argument length limit


def first_per_paragraph(path: str, numbers: list[int]) -> list[int]:
    with open(path, encoding="utf-8", errors="replace") as fh:
        lines = fh.read().split("\n")
    numbers = sorted(numbers)
    return [number for before, number in zip([0, *numbers], numbers)
            if not before or any(map(PARAGRAPH_END.match, lines[before:number - 1]))]


def check(paths: list[str]) -> None:
    given = {os.path.realpath(path): path for path in paths}
    result = subprocess.run(["panache", "lint", "--select", "swallowed-list-marker", "--flavor", "pandoc",
                             "--message-format", "short", *paths], capture_output=True, text=True, timeout=120)
    found = [match for match in map(FINDING.match, result.stdout.splitlines()) if match]
    if result.returncode and not found:
        sys.exit(f"markdown_swallowed_list: panache failed: {result.stderr.strip()}")
    by_path: dict[str, list[int]] = {}
    for match in found:
        path = given.get(os.path.realpath(match["path"]), match["path"])
        by_path.setdefault(path, []).append(int(match["line"]))
    for path, numbers in by_path.items():
        for number in first_per_paragraph(path, numbers):
            print(f"{path}:{number}: list joins the paragraph above it - fix: add a blank line above this line")


def main() -> int:
    files = sys.argv[1:]
    if not files and not sys.stdin.isatty():
        files = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]
    files = [path for path in files if os.path.isfile(path)]
    if files and not shutil.which("panache"):
        sys.exit("markdown_swallowed_list: panache not found - fix: brew install panache")
    for start in range(0, len(files), BATCH):
        check(files[start:start + BATCH])
    return 0


if __name__ == "__main__":
    sys.exit(main())
