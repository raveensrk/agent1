#!/usr/bin/env python3
# harness-check: {"id": "rule_history", "applies": ["docs/rules/*.md", "docs/triggered_rules/*.md"], "quadrant": "feedback/computational"}
"""A rule file holds rules, not the story of the mistake behind them.

A dated note such as "On 02 Dec 2026 a branch ... was dropped" costs context
in every session that loads the file, and git already keeps that history. This
check flags "on DD Mon YYYY" and "on YYYY-MM-DD", also when the date wraps
onto the next line. Frontmatter (last_reviewed) and fenced code are skipped,
and a date that is part of a rule ("from 2026-12-01 on") does not match.

Remedy, printed with each finding: drop the story sentence and keep the rule.

    rule_history.py FILE...      (or paths on stdin)
"""
from __future__ import annotations

import re
import sys

DATED = re.compile(
    r"\b[Oo]n\s+(?:\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}"
    r"|\d{4}-\d{2}-\d{2})\b"
)
FIX = "a dated history note - fix: drop the story sentence and keep the rule; git keeps the history"


def findings(text: str) -> list[int]:
    """Line numbers where a dated history note starts."""
    lines = text.split("\n")
    keep: list[tuple[int, str]] = []
    i, fence = 0, False
    if lines and lines[0].strip() == "---":
        i = 1
        while i < len(lines) and lines[i].strip() != "---":
            i += 1
        i += 1
    for n in range(i, len(lines)):
        if lines[n].lstrip().startswith("```"):
            fence = not fence
            continue
        if not fence:
            keep.append((n + 1, lines[n]))
    # Join kept lines with spaces so a date split over two lines still matches,
    # and map each match back to the line it starts on.
    starts, joined, pos = [], [], 0
    for num, line in keep:
        starts.append((pos, num))
        joined.append(line)
        pos += len(line) + 1
    flat = " ".join(joined)
    out = []
    for m in DATED.finditer(flat):
        num = max((s for s in starts if s[0] <= m.start()), default=(0, 1))[1]
        out.append(num)
    return out


def main() -> int:
    files = sys.argv[1:]
    if not files and not sys.stdin.isatty():
        files = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]
    for path in files:
        try:
            with open(path, encoding="utf-8") as reader:
                text = reader.read()
        except (OSError, UnicodeDecodeError) as err:
            print(f"{path}:1: cannot read: {err}", file=sys.stderr)
            return 2
        for num in findings(text):
            print(f"{path}:{num}: {FIX}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
