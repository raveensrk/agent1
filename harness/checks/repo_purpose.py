#!/usr/bin/env python3
# harness-check: {"id": "repo_purpose", "applies": ["*"], "quadrant": "feedback/computational"}
"""Every repo has a purpose.txt, and every AGENTS.md a CLAUDE.md that imports it.

scripts/ignite.sh --map is the machine map the SessionStart hook injects:
every git repo under ~/repos and ~/dot, each with the lines of its
purpose.txt. The map header tells a session to read a folder's AGENTS.md (or
CLAUDE.md in Claude Code) to know more. Claude Code loads a folder's
CLAUDE.md lazily, so the detail behind each map line comes in only when the
session works there, as long as CLAUDE.md holds `@AGENTS.md`.

Findings, each with its fix:

1. The repo root has no purpose.txt.
2. purpose.txt is empty, over 5 lines, or has a line over 80 columns.
3. A CLAUDE.md beside an AGENTS.md is missing or does not import it.

    repo_purpose.py FILE...      (or paths on stdin; run from the repo root)
"""
from __future__ import annotations

import os
import re
import sys

MAX_LINES = 5
MAX_COLS = 80

FILES = sys.argv[1:]
if not FILES and not sys.stdin.isatty():
    FILES = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]


def check_purpose(root: str) -> None:
    path = os.path.join(root, "purpose.txt")
    if not os.path.isfile(path):
        print(
            f"{path}:1: repo has no purpose.txt - fix: write up to {MAX_LINES} lines of "
            f"{MAX_COLS} columns or fewer saying what this repo is for; "
            "scripts/ignite.sh --map shows it in every session's machine map"
        )
        return
    lines = open(path, encoding="utf-8", errors="replace").read().rstrip("\n").split("\n")
    if not any(l.strip() for l in lines):
        print(f"{path}:1: purpose.txt is empty - fix: say what this repo is for")
    if len(lines) > MAX_LINES:
        print(f"{path}:{MAX_LINES + 1}: purpose.txt has {len(lines)} lines - fix: cut to {MAX_LINES}")
    for n, line in enumerate(lines, 1):
        if len(line) > MAX_COLS:
            print(f"{path}:{n}: line is {len(line)} columns - fix: wrap or cut to {MAX_COLS}")


def check_claude(folder: str) -> None:
    if not os.path.isfile(os.path.join(folder, "AGENTS.md")):
        return
    claude = os.path.join(folder, "CLAUDE.md")
    if not os.path.isfile(claude):
        print(f"{claude}:1: CLAUDE.md missing beside AGENTS.md - fix: printf '@AGENTS.md\\n' > {claude}")
    elif not re.search(r"^@AGENTS\.md\s*$", open(claude, encoding="utf-8", errors="replace").read(), re.M):
        print(f"{claude}:1: CLAUDE.md does not import AGENTS.md - fix: add the line `@AGENTS.md`")


def main() -> int:
    root = os.getcwd()
    if os.path.exists(os.path.join(root, ".git")):
        check_purpose(root)
    seen: set[str] = set()
    for path in FILES:
        if os.path.basename(path) not in ("AGENTS.md", "CLAUDE.md"):
            continue
        folder = os.path.dirname(os.path.abspath(path))
        if folder not in seen and "/config/agents" not in folder:
            seen.add(folder)
            check_claude(folder)
    return 0


if __name__ == "__main__":
    sys.exit(main())
