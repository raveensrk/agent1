#!/usr/bin/env python3
"""Say whether this session changed a file, from its transcript.

An interrupted turn can drop out of an agent's view while its edits stay on
disk. The agent then calls its own work someone else's. This looks it up.

A file's modification time is compared with the time each shell and edit call
of the session ran. Three answers:

  mine     changed while a call that names the file was running
  maybe    changed during a call that does not name it, or only named by one:
           read that call before you decide
  no       no call of this session fits: another session, or the user

With no FILE it checks every uncommitted file of the repo.

Usage:
  session_wrote.py [--repo DIR] [--session TRANSCRIPT] [FILE ...]
  session_wrote.py --selftest

Example: session_wrote.py scripts/bank.py

Files read: the transcript of Claude Code, pi or Codex (transcript.py finds
it), and the files named. Files written: none.
Exit codes: 0 every file is mine, 1 some are not or it cannot tell.
"""
from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
from datetime import datetime

import transcript

WRITERS = {"bash", "edit", "write", "multiedit", "notebookedit", "apply_patch"}
SLACK = 1.0  # seconds: transcript and file clocks round differently


def seconds(stamp) -> float | None:
    if isinstance(stamp, (int, float)):
        return stamp / 1000 if stamp > 1e11 else float(stamp)
    try:
        return datetime.fromisoformat(str(stamp).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def calls(path: str) -> list[dict]:
    """Shell and edit calls: when each ran and what it was given."""
    out, last = {}, None
    for entry in transcript.entries(path):
        now = seconds(entry["timestamp"])
        if now is None:
            continue
        last, message = now, entry["message"]
        if message["role"] == "toolResult":
            if message.get("toolCallId") in out:
                out[message["toolCallId"]]["end"] = now
            continue
        for block in message["content"] if isinstance(message.get("content"), list) else []:
            if block.get("type") == "toolCall" and str(block.get("name")).lower() in WRITERS:
                text = "\n".join(str(v) for v in (block.get("arguments") or {}).values())
                out[block.get("id")] = {"tool": block["name"], "start": now, "end": None, "text": text}
    for c in out.values():
        c["end"] = c["end"] or last  # stopped before it answered
    return list(out.values())


def verdict(file: str, ran: list[dict]) -> tuple[str, str]:
    name = re.compile(rf"(?<![\w.-]){re.escape(os.path.basename(file))}(?![\w-])")
    named = [c for c in ran if name.search(c["text"])]
    try:
        changed = os.stat(file).st_mtime
    except OSError:
        changed = None  # deleted: only its name is left to go by
    during = [c for c in ran if changed and c["start"] - SLACK <= changed <= c["end"] + SLACK]
    both = [c for c in during if c in named]

    def at(c: dict) -> str:
        return f"the {c['tool']} call at {datetime.fromtimestamp(c['start']):%H:%M:%S}"

    if both:
        return "mine", f"changed during {at(both[-1])}, which names it"
    if during:
        return "maybe", f"changed during {at(during[-1])}, which does not name it"
    if named:
        return "maybe", f"{'deleted' if changed is None else 'not changed'} while a call ran, last named by {at(named[-1])}"
    return "no", "no call of this session fits"


def uncommitted(repo: str) -> list[str]:
    out = subprocess.run(["git", "-C", repo, "status", "--porcelain=v1", "-z", "-uall", "--no-renames"],
                         capture_output=True, text=True, check=True).stdout
    top = subprocess.run(["git", "-C", repo, "rev-parse", "--show-toplevel"],
                         capture_output=True, text=True, check=True).stdout.strip()
    return [os.path.join(top, entry[3:]) for entry in out.split("\0") if entry]


def selftest() -> None:
    import json
    import tempfile

    def line(second: int, role: str, content) -> str:
        return json.dumps({"type": "message", "id": f"m{second}", "timestamp": f"2026-01-01T10:00:{second:02}Z",
                           "message": {"role": role, "content": content}})

    def bash(call_id: str, command: str) -> list[dict]:
        return [{"type": "toolCall", "id": call_id, "name": "bash", "arguments": {"command": command}}]

    with tempfile.TemporaryDirectory() as tmp:
        log = os.path.join(tmp, "log.jsonl")
        with open(log, "w", encoding="utf-8") as handle:
            handle.write("\n".join([
                line(10, "assistant", bash("a", "echo x > mine.py; make")),
                json.dumps({"type": "message", "id": "r", "timestamp": "2026-01-01T10:00:14Z",
                            "message": {"role": "toolResult", "toolCallId": "a", "content": []}}),
                line(30, "assistant", bash("b", "cat read.py gone.py; echo > stopped.py")),
                line(34, "user", [{"type": "text", "text": "stop"}]),
            ]) + "\n")
        base = seconds("2026-01-01T10:00:00Z")
        for name, second in (("mine.py", 12), ("built.txt", 13), ("read.py", 50), ("stopped.py", 32),
                             ("other.py", 50), ("not_mine.py", 50)):
            path = os.path.join(tmp, name)
            open(path, "w", encoding="utf-8").close()
            os.utime(path, (base + second, base + second))
        ran = calls(log)
        got = {n: verdict(os.path.join(tmp, n), ran)[0] for n in
               ("mine.py", "built.txt", "read.py", "stopped.py", "other.py", "not_mine.py", "gone.py")}
    want = {"mine.py": "mine", "built.txt": "maybe", "read.py": "maybe", "stopped.py": "mine",
            "other.py": "no", "not_mine.py": "no", "gone.py": "maybe"}
    assert got == want, got
    print("selftest ok")


def main() -> int:
    if sys.argv[1:] == ["help"]:
        print(__doc__.strip())
        return 0
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0],
                                     epilog="example: session_wrote.py scripts/bank.py   (long help: session_wrote.py help)")
    parser.add_argument("file", nargs="*", help="files to look up (default: every uncommitted file of the repo)")
    parser.add_argument("--repo", default=".", help="repo to check when no file is named (default: this folder)")
    parser.add_argument("--session", metavar="TRANSCRIPT", help="transcript to read (default: this session's)")
    parser.add_argument("--selftest", action="store_true", help="run the built-in test")
    args = parser.parse_args()
    if args.selftest:
        selftest()
        return 0

    path = args.session or transcript.current()
    if not path or not os.path.isfile(path):
        print("session_wrote.py: no transcript to read, so it cannot tell", file=sys.stderr)
        return 1
    try:
        files = args.file or uncommitted(args.repo)
    except subprocess.CalledProcessError:
        print(f"session_wrote.py: not a git repo: {args.repo}", file=sys.stderr)
        return 1
    if not files:
        print("no uncommitted files")
        return 0

    ran, all_mine = calls(path), True
    for file in files:
        answer, why = verdict(file, ran)
        all_mine = all_mine and answer == "mine"
        print(f"{answer:<6} {file}  ({why})")
    return 0 if all_mine else 1


if __name__ == "__main__":
    sys.exit(main())
