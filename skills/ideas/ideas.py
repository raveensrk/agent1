#!/usr/bin/env python3
"""ideas - count, list and open Optimus Prime's improvement ideas.

Usage: ideas.py COMMAND [options]
       ideas.py -h | --help | help

Commands:
  count           print how many ideas wait for a review
  list            list the waiting ideas, oldest first
  new             print the path for a new idea file, and its template
  set             change one idea's state
  open            open the review chat in a new Rex tab named ideas
  dir             print the ideas folder

Options:
  list --all      also list done and declined ideas
  list --json     print the list as JSON
  new --title T   the idea's title (required)
  new --project P the project it came from (default: the current folder)
  set FILE STATE  STATE is waiting, later, declined or done
  open --dry-run  print the command and open nothing

An idea is one Markdown file in the ideas folder, with front matter:
title, date (YYYY-MM-DD), project and state. Waiting and later both count
as waiting; a later was looked at and put off.

The ideas folder is $AGENT_IDEAS_DIR, else ~/repos/agent2/ideas. It holds
session details, so it stays out of public repos.

Exit: 0 done, 1 a refusal or failure, with `ideas: message` on stderr.
A bare call prints the short help and exits 1.

Example:
  ideas.py list
"""
from __future__ import annotations

import datetime
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys

STATES = ("waiting", "later", "declined", "done")
OPEN = ("waiting", "later")
FRONT = re.compile(r"\A---\n(.*?)\n---\n", re.S)

TEMPLATE = """---
title: {title}
date: {date}
project: {project}
state: waiting
---

## What happened

What took place in the session, in everyday words.

## The problem

Why that is a risk or a cost.

## Example

One picture from everyday life.

## My idea

The change, in one or two sentences.

## Evidence

What a reader who was not in the session needs to judge it: the commands,
the output, the numbers, the dates.

## Proposed change

The file to change, and the exact text to add or replace.
"""


def folder() -> pathlib.Path:
    return pathlib.Path(os.environ.get("AGENT_IDEAS_DIR") or "~/repos/agent2/ideas").expanduser()


def fail(message: str) -> int:
    print(f"ideas: {message}", file=sys.stderr)
    return 1


def read(path: pathlib.Path) -> dict[str, str]:
    """The front matter of one idea file; state `waiting` when it has none."""
    fields = {"title": path.stem, "date": "", "project": "", "state": "waiting"}
    found = FRONT.match(path.read_text(encoding="utf-8", errors="replace"))
    if found:
        for line in found.group(1).splitlines():
            key, sep, value = line.partition(":")
            if sep and key.strip() in fields:
                fields[key.strip()] = value.strip()
    fields["file"] = path.name
    return fields


def ideas(everything: bool = False) -> list[dict[str, str]]:
    """Idea files, oldest first; README.md and plan.md are not ideas."""
    if not folder().is_dir():
        return []
    files = [p for p in sorted(folder().glob("*.md")) if p.name.lower() not in ("readme.md", "plan.md")]
    found = [read(p) for p in files]
    found = [i for i in found if everything or i["state"] in OPEN]
    return sorted(found, key=lambda i: (i["date"], i["file"]))


def slug(title: str) -> str:
    out = re.sub(r"[^a-z0-9]+", "_", title.lower()).strip("_")
    return out[:50].rstrip("_") or "idea"


def cmd_count(args: list[str]) -> int:
    if args:
        return fail("count takes no arguments")
    print(len(ideas()))
    return 0


def cmd_list(args: list[str]) -> int:
    unknown = [a for a in args if a not in ("--all", "--json")]
    if unknown:
        return fail(f"'{unknown[0]}' is not an option of list, see 'ideas.py --help'")
    found = ideas("--all" in args)
    if "--json" in args:
        print(json.dumps(found, indent=2))
        return 0
    if not found:
        print("No ideas waiting.")
        return 0
    print(f"Ideas {'in all' if '--all' in args else 'waiting'}: {len(found)}\n")
    for n, idea in enumerate(found, 1):
        note = "" if idea["state"] == "waiting" else f", {idea['state']}"
        where = ", ".join(x for x in (idea["date"], idea["project"]) if x)
        print(f"{n}. {idea['title']}\n   ({where}{note})  {idea['file']}")
    return 0


def cmd_new(args: list[str]) -> int:
    title, project = "", pathlib.Path.cwd().name
    i = 0
    while i < len(args):
        if args[i] in ("--title", "--project") and i + 1 < len(args):
            if args[i] == "--title":
                title = args[i + 1]
            else:
                project = args[i + 1]
            i += 2
        else:
            return fail(f"'{args[i]}' is not an option of new, see 'ideas.py --help'")
    if not title.strip():
        return fail("missing --title")
    today = datetime.date.today().isoformat()
    folder().mkdir(parents=True, exist_ok=True)
    path = folder() / f"{today}_{slug(title)}.md"
    n = 2
    while path.exists():
        path = folder() / f"{today}_{slug(title)}_{n}.md"
        n += 1
    path.write_text(TEMPLATE.format(title=title.strip(), date=today, project=project), encoding="utf-8")
    print(path)
    return 0


def cmd_set(args: list[str]) -> int:
    if len(args) != 2:
        return fail("set takes FILE and STATE")
    name, state = args
    if state not in STATES:
        return fail(f"'{state}' is not a state: {', '.join(STATES)}")
    path = folder() / pathlib.Path(name).name
    if not path.is_file():
        return fail(f"no idea file {path.name} in {folder()}")
    text = path.read_text(encoding="utf-8")
    found = FRONT.match(text)
    if not found:
        return fail(f"{path.name} has no front matter")
    block = found.group(1)
    if re.search(r"^state:.*$", block, re.M):
        block = re.sub(r"^state:.*$", f"state: {state}", block, count=1, flags=re.M)
    else:
        block += f"\nstate: {state}"
    path.write_text(f"---\n{block}\n---\n{text[found.end():]}", encoding="utf-8")
    print(f"{path.name}: {state}")
    return 0


def cmd_open(args: list[str]) -> int:
    if [a for a in args if a != "--dry-run"]:
        return fail("open takes only --dry-run")
    command = ["rex", "window", "new", "ideas", "--", "claude", "/agents:ideas review"]
    if "--dry-run" in args:
        print(" ".join(f'"{c}"' if " " in c else c for c in command))
        return 0
    if not os.environ.get("REX_BLOCK") or not shutil.which("rex"):
        return fail("not in a Rex terminal; start a new chat and run the ideas skill there")
    if not shutil.which("claude"):
        return fail("the claude command is not on PATH")
    done = subprocess.run(command, capture_output=True, text=True)
    if done.returncode != 0:
        return fail(f"rex could not open the tab: {done.stderr.strip() or done.stdout.strip()}")
    print("opened a Rex tab named ideas")
    return 0


def cmd_dir(args: list[str]) -> int:
    if args:
        return fail("dir takes no arguments")
    print(folder())
    return 0


COMMANDS = {"count": cmd_count, "list": cmd_list, "new": cmd_new, "set": cmd_set, "open": cmd_open, "dir": cmd_dir}


def short_help() -> str:
    return (__doc__ or "").split("\nAn idea is")[0].rstrip()


def main(argv: list[str]) -> int:
    if not argv:
        print(short_help(), file=sys.stderr)
        return 1
    if argv[0] in ("-h", "--help"):
        print(short_help())
        return 0
    if argv[0] == "help":
        print((__doc__ or "").strip())
        return 0
    if argv[0] not in COMMANDS:
        return fail(f"'{argv[0]}' is not a command, see 'ideas.py --help'")
    if any(a in ("-h", "--help") for a in argv[1:]):
        print(short_help())
        return 0
    return COMMANDS[argv[0]](argv[1:])


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
