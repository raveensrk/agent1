#!/usr/bin/env python3
"""Unregister this repo from pi, Claude Code and Codex. Dry-run by default.

Copied instruction files and plugin manifests go to the Trash when they
still match their source; an edited copy stays. Merged settings keys and
built binaries stay.

Usage:
  ./uninstall.py            show the plan
  ./uninstall.py --apply    write it
  ./uninstall.py -h, --help all flags

The reverse of install.py; see harness/install_lib.py.
"""
import os
import sys

REPO = os.path.dirname(os.path.realpath(__file__))
sys.path.insert(0, os.path.join(REPO, "harness"))
import install_lib  # noqa: E402

sys.path.insert(0, REPO)
import install  # noqa: E402  the lists of copies and plugins

# Skills copied from other GitHub repos, each pinned to one commit.
SKILLS = os.path.join(REPO, "config", "external_skills.json")

if __name__ == "__main__":
    sys.exit(install_lib.main(REPO, ["--uninstall"] + sys.argv[1:], skills=install_lib.load(SKILLS)["skills"],
                              copies=install.COPIES, plugins=["~/.agents"]))
