#!/usr/bin/env python3
# harness-check: {"id": "rules_loaded", "applies": ["docs/rules/*", "docs/rules/**", "config/agents/*"], "quadrant": "feedback/computational"}
"""Every Markdown and text file in docs/rules loads at startup.

The rule: a file in docs/rules is a rule, so Claude Code must load it in every
session. This check asks `find-link REPO --claude` which files Claude Code
loads at startup (the user CLAUDE.md and its @ imports, at most four hops
deep, as Claude Code follows them) and reports each `.md` or `.txt` file under
docs/rules that is not among them. The startup hook checks the same folder in
each real session: harness/extensions/startup_read.ts, REQUIRED_DIRS.

Remedy, printed with each finding: @ import the file from docs/rules/README.md
or a file it imports, within four hops of ~/.claude/CLAUDE.md; or move it out
of docs/rules if it is not a rule.

    rules_loaded.py FILE...      (or paths on stdin; the paths only trigger it)
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys

RULES = os.path.join("docs", "rules")


def loaded(root: str) -> set[str] | None:
    """Real paths of the files Claude Code loads at startup in ROOT."""
    run = subprocess.run(
        ["find-link", root, "--claude", "-f", "-j"], capture_output=True, text=True, timeout=60
    )
    if run.returncode != 0:
        return None
    out: set[str] = set()

    def walk(node: dict) -> None:
        if node.get("type") == "file":
            out.add(os.path.realpath(node["name"]))
        for child in node.get("contents", []):
            walk(child)

    for node in json.loads(run.stdout):
        walk(node)
    return out


def main() -> int:
    root = os.getcwd()
    rules = os.path.join(root, RULES)
    if not os.path.isdir(rules):
        return 0
    if shutil.which("find-link") is None:
        print(f"{RULES}/README.md:1: find-link not installed - fix: cd ~/repos/find_link && ./install.sh")
        return 0
    have = loaded(root)
    if have is None:
        print(f"{RULES}/README.md:1: find-link {root} --claude failed - fix: run it by hand and read its error")
        return 0
    for folder, dirs, files in os.walk(rules):
        dirs.sort()
        for name in sorted(files):
            if not name.endswith((".md", ".txt")):
                continue
            path = os.path.join(folder, name)
            if os.path.realpath(path) not in have:
                rel = os.path.relpath(path, root)
                print(
                    f"{rel}:1: not loaded at startup - fix: @ import it from "
                    f"{RULES}/README.md or a file it imports, within 4 hops of "
                    "~/.claude/CLAUDE.md (check: find-link . --claude), or move it out of "
                    f"{RULES} if it is not a rule"
                )
    return 0


if __name__ == "__main__":
    sys.exit(main())
