#!/usr/bin/env python3
# harness-check: {"id": "memory_rec", "applies": ["memory.rec"], "quadrant": "feedback/computational"}
"""A repo's memory.rec must pass recfix, and each Path in it must still exist.

An agent trusts what a memory says. A record with a missing field or a bad tag
is not found by a search, and one whose file is gone is probably out of date.

recfix checks the fields against the descriptor at the top of the file. This
check adds what recfix cannot: a Path that is gone, or ends in "/", which the
path search never matches. A record whose Machine names only other machines is
not tested for a gone Path, since its files are not here.

    memory_rec.py FILE...      (or paths on stdin)
"""
import os
import re
import shutil
import socket
import subprocess
import sys

# recfix prints "FILE:LINE: error: MESSAGE" on stderr.
RECFIX_LINE = re.compile(r"^.+?:(?P<line>\d+): (?:error: )?(?P<msg>.+)$")


def recfix(path: str) -> list[str]:
    """What recfix reports, as findings."""
    result = subprocess.run(["recfix", "--check", path], capture_output=True, text=True, timeout=30)
    if result.returncode == 0:
        return []
    out = []
    for line in result.stderr.splitlines():
        match = RECFIX_LINE.match(line)
        if match:
            out.append(f"{path}:{match['line']}: {match['msg'].strip()} fix: repair the record, "
                       f"then run recfix --check {path}")
    return out or [f"{path}:1: not a valid recfile; fix: run recfix --check {path}"]


def records(path: str):
    """Each record as a list of (line number, field, value). Continuation
    lines start with "+", so a "Path:" inside a Memory is never read as one."""
    record = []
    with open(path, encoding="utf-8") as fh:
        for number, line in enumerate(fh, 1):
            if not line.strip():
                yield record
                record = []
            elif line[0] not in "+#%":
                field, _, value = line.partition(":")
                record.append((number, field, value.strip()))
    yield record


def paths(path: str) -> list[str]:
    """Findings on the Path fields."""
    here = socket.gethostname().split(".")[0].lower()
    out = []
    for record in records(path):
        machines = [value.lower() for _, field, value in record if field == "Machine"]
        local = not machines or here in machines
        for number, field, value in record:
            if field != "Path":
                continue
            if len(value) > 1 and value.endswith("/"):
                out.append(f"{path}:{number}: Path ends in /, so the path search misses it; "
                           f"fix: write Path: {value.rstrip('/')}")
            elif local and not os.path.exists(os.path.expanduser(value)):
                out.append(f"{path}:{number}: Path is gone: {value}; fix: correct the Path, or "
                           f"delete the memory if it is no longer true")
    return out


def main() -> None:
    # Paths arrive on stdin from the dispatcher, or as arguments by hand.
    files = sys.argv[1:]
    if not files and not sys.stdin.isatty():
        files = [line.strip() for line in sys.stdin if line.strip()]
    if files and not shutil.which("recfix"):
        sys.exit("memory_rec: recfix not found; fix: brew install recutils")
    for path in files:
        for finding in recfix(path) + paths(path):
            print(finding)


if __name__ == "__main__":
    main()
