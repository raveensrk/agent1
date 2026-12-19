#!/usr/bin/env python3
"""File Ishikari's merged skill notes as task-router ideas.

usage: file_skill_notes.py [--repo DIR] [--run NAME] [--db NAME] [--dry-run] [FILE]

Reads the retrospective result's skillNotes JSON from FILE, or stdin when
FILE is missing or `-`: either the list itself ([{note, from}]) or an object
that holds it under "skillNotes". For each note, runs
`task-router-2 --db NAME search <skill name> --tag
ai_agent_self_improvement_idea` and compares the note with each title found:
the same words, or text at least 80% alike (difflib), means it is already
filed and is skipped, so a reworded repeat is caught too. Otherwise it
runs `task-router-2 --db NAME add <note> --list ideas --path DIR --tag
ai_agent_self_improvement_idea --tag skill --note-file F`, the note file naming the run, who it came from and the note.

Prints one line per note: `filed <id>: <note>`, `skipped: <note>`, or with
--dry-run `would file: <note>`. An empty list prints nothing.

options:
  --repo DIR     the task's path (default: the current folder)
  --run NAME     the Ishikari run, written in the note file
  --db NAME      task-router database (default: shared)
  --dry-run      search only; add nothing
  -h, --help     short help; `help` prints this whole text

env: TASK_ROUTER_CONFIG and TASK_ROUTER_SANDBOX pass through to task-router-2.
exit: 0 when every note is filed or skipped, 1 on bad input or a failed call.

example:
  file_skill_notes.py --repo ~/repos/demo --run run-7 retro.json
"""
import argparse
import difflib
import json
import os
import re
import subprocess
import sys
import tempfile

PROG = "file_skill_notes.py"
TAG = "ai_agent_self_improvement_idea"
ALIKE = 0.8


def fail(msg):
    print(f"{PROG}: {msg}", file=sys.stderr)
    sys.exit(1)


def tr(db, *args):
    r = subprocess.run(["task-router-2", "--db", db, *args], capture_output=True, text=True)
    if r.returncode:
        fail(f"task-router-2 {args[0]} failed: {r.stderr.strip()}")
    return r.stdout


def norm(text):
    return " ".join(re.findall(r"\w+", text.lower()))


def filed(db, note):
    """The title of an idea already filed for this note, or None."""
    skill = note.split(" - ")[0].strip() or note
    out = tr(db, "search", *re.findall(r"\w+", skill), "--tag", TAG)
    n = norm(note)
    for title in re.findall(r"^Title: (.*)$", out, re.M):
        t = norm(title)
        if t == n or set(t.split()) == set(n.split()) or difflib.SequenceMatcher(None, t, n).ratio() >= ALIKE:
            return title
    return None


def load(path):
    try:
        data = json.load(sys.stdin if path in (None, "-") else open(path))
    except (OSError, ValueError) as e:
        fail(f"cannot read skill notes: {e}")
    if isinstance(data, dict):
        data = data.get("skillNotes", [])
    if not isinstance(data, list) or not all(isinstance(n, dict) and n.get("note") for n in data):
        fail("skillNotes must be a list of {note, from}")
    return data


def main():
    if sys.argv[1:2] == ["help"]:
        print(__doc__.strip())
        return
    p = argparse.ArgumentParser(prog=PROG, description="File Ishikari's merged skill notes as task-router ideas.",
                                epilog="example: file_skill_notes.py --repo ~/repos/demo --run run-7 retro.json")
    p.add_argument("file", nargs="?", help="skillNotes JSON (default: stdin)")
    p.add_argument("--repo", default=os.getcwd())
    p.add_argument("--run", default="unnamed run")
    p.add_argument("--db", default="shared")
    p.add_argument("--dry-run", action="store_true")
    a = p.parse_args()
    for n in load(a.file):
        note = n["note"].strip()
        if filed(a.db, note):
            print(f"skipped: {note}")
            continue
        if a.dry_run:
            print(f"would file: {note}")
            continue
        src = n.get("from", "")
        src = ", ".join(src) if isinstance(src, list) else str(src)
        with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False) as f:
            f.write(f"Ishikari run: {a.run}\nFrom: {src}\n\n{note}\n")
        try:
            out = tr(a.db, "add", note, "--list", "ideas", "--new-list", "--path", a.repo,
                     "--tag", TAG, "--tag", "skill", "--note-file", f.name)
        finally:
            os.unlink(f.name)
        m = re.search(r"^Id: (\S+)", out, re.M)
        print(f"filed {m.group(1) if m else '?'}: {note}")


if __name__ == "__main__":
    main()
