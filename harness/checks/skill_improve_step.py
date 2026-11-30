#!/usr/bin/env python3
# harness-check: {"id": "skill_improve_step", "applies": ["**/SKILL.md", "!**/archive/**"], "quadrant": "feedback/computational"}
"""Every skill in agent1 and agent2, and every new skill anywhere, carries an
`Improve this skill` step.

A skill improves itself only when its own SKILL.md says when it reviews a run
and what counts as a signal. On 01 Dec 2026 four of 21 skills had the step and
17 did not, and nothing said so: a skill without it is still a valid skill.
This check is the list. It wants, in each SKILL.md:

- a heading `Improve this skill` (level 2 or 3, a step number allowed), and
- a link to skill_improvement.md, the one rule every suggestion follows.

It also keeps the step out of the frontmatter description: descriptions load
into every session, the step is read only when the skill runs.

Scope: every SKILL.md in a repo whose root folder is named in REPOS. In any
other repo, only a skill created on or after SINCE: one git first added on
that day or later, or one git does not track yet. Older skills there, archived
skills, and files outside a git repo are left alone.

    skill_improve_step.py FILE...      (or paths on stdin)
"""
from __future__ import annotations

import os
import re
import subprocess
import sys

REPOS = {"agent1", "agent2"}
SINCE = "2026-12-01"
HEADING = re.compile(r"^#{2,3} (?:\d+\. )?Improve this skill\s*$", re.M)
LINK = re.compile(r"\]\([^)\s]*skill_improvement\.md\)")
BLOCK = re.compile(r"\A---\s*\n(.*?)\n---\s*(?:\n|$)", re.S)
IN_BLURB = re.compile(r"reviews (?:itself|the run)|improves? (?:itself|this skill)|improvements to itself", re.I)


def repo_root(path: str) -> str:
    """The git root above path, or '' when there is none."""
    here = os.path.dirname(os.path.abspath(path))
    while True:
        if os.path.exists(os.path.join(here, ".git")):
            return here
        parent = os.path.dirname(here)
        if parent == here:
            return ""
        here = parent


def is_new(root: str, path: str) -> bool:
    """True when git first added path on SINCE or later, or does not track it.
    False when git cannot say."""
    try:
        proc = subprocess.run(
            ["git", "-C", root, "log", "--diff-filter=A", "--follow", "--format=%ad", "--date=short", "--", os.path.abspath(path)],
            capture_output=True, text=True, timeout=20,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    if proc.returncode != 0:
        return False
    dates = proc.stdout.split()
    return not dates or dates[-1] >= SINCE


def in_scope(path: str) -> bool:
    root = repo_root(path)
    if not root:
        return False
    return os.path.basename(root) in REPOS or is_new(root, path)


def main() -> int:
    files = sys.argv[1:]
    if not files and not sys.stdin.isatty():
        files = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]

    for path in files:
        if os.path.basename(path) != "SKILL.md" or not in_scope(path):
            continue
        try:
            text = open(path, encoding="utf-8").read()
        except (OSError, UnicodeDecodeError) as err:
            print(f"{path}:1: cannot read: {err}", file=sys.stderr)
            return 2

        if not HEADING.search(text):
            print(
                f"{path}:1: no 'Improve this skill' step - the skill cannot learn from a run "
                "- fix: add '## Improve this skill' with When, Signals and Where, as in "
                "~/repos/agent1/docs/rules/skill_improvement.md"
            )
        elif not LINK.search(text):
            line = text[: HEADING.search(text).start()].count("\n") + 1
            print(
                f"{path}:{line}: the 'Improve this skill' step does not link skill_improvement.md "
                "- fix: add 'Every suggestion follows [skill_improvement.md](<path>)' to the step"
            )

        block = BLOCK.match(text)
        if block and IN_BLURB.search(block.group(1)):
            print(
                f"{path}:1: the description says the skill improves itself - every skill does, and "
                "descriptions load into every session - fix: delete that sentence from description"
            )
    return 0


if __name__ == "__main__":
    sys.exit(main())
