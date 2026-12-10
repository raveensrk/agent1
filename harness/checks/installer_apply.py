#!/usr/bin/env python3
# harness-check: {"id": "installer_apply", "applies": ["install.sh", "install.py"], "quadrant": "feedback/computational"}
"""A repo's installer does a dry run unless it is given --apply.

docs/rules/macos.md, Apps from ~/repos: the installer is install.sh or
install.py at the repo's top folder; without --apply it prints what it would
install and writes nothing. install_all_my_apps_from_repos.sh in ~/dot runs
every installer with --apply, so an installer that never reads the flag
installs on a bare call, and one that only knows another flag does nothing.

    installer_apply.py FILE...      (or paths on stdin)

Only a file in a repo's top folder counts (the folder holds .git, a folder
or a worktree's file). The check reads the text for the literal --apply; it
cannot prove the dry run is the default, which stays prose.
"""
from __future__ import annotations

import os
import sys

FILES = sys.argv[1:]
if not FILES and not sys.stdin.isatty():
    FILES = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]

FIX = {
    "install.sh": (
        'add at the top: apply=0 args=(); for a in "$@"; do if [ "$a" = --apply ]; '
        'then apply=1; else args+=("$a"); fi; done; set -- ${args[@]+"${args[@]}"} '
        '- then before the first write: if [ "$apply" = 0 ]; then echo "dry run: would '
        'install ..."; exit 0; fi'
    ),
    "install.py": (
        'parse --apply (argparse: p.add_argument("--apply", action="store_true")) '
        "and print the plan, writing nothing, unless it is given"
    ),
}


def main() -> int:
    for path in FILES:
        name = os.path.basename(path)
        if name not in FIX or not os.path.isfile(path):
            continue
        if not os.path.exists(os.path.join(os.path.dirname(os.path.abspath(path)), ".git")):
            continue
        with open(path, encoding="utf-8", errors="replace") as fh:
            if "--apply" in fh.read():
                continue
        print(f"{path}:1: installer has no --apply; it must dry run unless given --apply - fix: {FIX[name]}")
    # Findings go to stdout; the dispatcher owns the exit code.
    return 0


if __name__ == "__main__":
    sys.exit(main())
