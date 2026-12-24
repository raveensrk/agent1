#!/usr/bin/env python3
"""Find the slow, hanging and repeated commands behind a session, and in history.

Two sources, the session transcript and the shell history, both on disk:

    analyze_commands.py --session [FILE]   pairs each tool call with its result
                                           in the transcript and times it; the
                                           current session by default, from
                                           Claude Code, pi or Codex
    analyze_commands.py --failures [FILE]  only the failed and stopped calls of that
                                           session, each with its error text
    analyze_commands.py --timeline [FILE]  every step of that session in order: the
                                           time to think and write it, and the
                                           time its tools ran; a slow step also
                                           shows the last line it printed
    analyze_commands.py --activities GROUPS [FILE]
                                           adds the steps up into activities,
                                           slowest first. GROUPS is a file with
                                           one activity a line: `1-4,9: name`
    analyze_commands.py --history [FILE]   mines ~/.bash_history for repeats,
                                           hang-prone shapes and prompt candidates
    analyze_commands.py --selftest         fixtures for the parsing and patterns

The point is a number, not an impression: "the review felt slow" is a finding
nobody can act on, "one call was 111s of a 137s session" is one you can.

A batch of calls issued in one assistant message ran concurrently, so it is one
group with one span: summing six per-call durations counted one 9.9s parallel
batch as 59.2s (measured 2026-10-05).

Why the transcript and not the shell: bash on this machine records no duration
and no exit code. `grep -c '^#[0-9]\\{10\\}' ~/.bash_history` returns 0, so
history lines carry neither. Two ways to add them were probed and rejected -
PS0 runs its command substitution in a subshell, so the start time never
reaches the parent, and a DEBUG trap that sets it stops the prompt from being
printed. Timing user-typed commands needs its own verified change. A multi-line
paste still counts one line per command, and `set -o` state dumps are dropped
by name.
"""
from __future__ import annotations

import json
import os
import re
import sys
from datetime import datetime

import transcript

SLOW_SECONDS = 5.0
LONG_COMMAND = 140
FAILURE_CHARS = 600
# tools that spend their time on the user, not on the machine
WAIT_TOOLS = {"ask_user", "AskUserQuestion", "ExitPlanMode", "request_user_input"}
# a message the harness sends when a background job ends; the user did not type it
NOTICE = "<task-notification"

# (id, regex, fix). Hang-prone shapes, not style preferences: each one has cost
# real minutes on this machine or blocks forever with no output. The guard in
# harness/extensions/command_guard.ts refuses the same two shapes the session
# hits most (recursive grep, a fetch with no timeout) before they run; keep the
# two lists in step when a shape moves from prose to a guard.
PATTERNS = [
    (
        "recursive-grep",
        re.compile(r"(?<![\w-])(grep|egrep|fgrep)\s+(-\w*[rR]|--recursive)"),
        'rg -n "pattern" path  # rg skips .git and node_modules by default',
    ),
    (
        "unbounded-find",
        re.compile(r"(?<![\w-])find\s+(/\S*|~|\$HOME)(?=[\s]|$)(?![^\n]*(-maxdepth|-prune))"),
        "find PATH -maxdepth 3 ...  # or rg --files PATH",
    ),
    (
        "find-exec",
        re.compile(r"(?<![\w-])find\b[^\n]*-exec\b"),
        "rg --files -0 | xargs -0 ...  # find -exec walks everything you never wanted",
    ),
    (
        "curl-no-timeout",
        re.compile(r"(?<![\w-])(curl|wget)\b(?![^\n]*(--max-time|--connect-timeout|-m\s))"),
        "curl --max-time 20 URL  # without it, a dead host blocks forever",
    ),
    (
        "tail-f",
        re.compile(r"(?<![\w-])tail\s+-\w*f"),
        "timeout 20 tail -f FILE  # never returns on its own",
    ),
    (
        "ssh-no-timeout",
        re.compile(r"(?<![\w-])ssh\b(?![^\n]*(ConnectTimeout|BatchMode))"),
        "ssh -o ConnectTimeout=5 -o BatchMode=yes HOST  # otherwise it waits on a prompt or a dead host",
    ),
    (
        "interactive-pager",
        # as a command of its own, not after `timeout N`, and not in a batch mode
        re.compile(r"(?:^|[;&|(\n]\s*|\b(?:do|then|else)\s+)(less|more|vim|nano)\s+"
                   r"(?![^\n;|]*(?<!\S)(-[eE]s?|--version|--help|-h)(?!\S))[\w./~$+-]"),
        "rg -n pattern FILE  # in a session, an editor waits for a human key",
    ),
    (
        "interactive-shell",
        re.compile(r"(?<![\w-])(bash|zsh)\s+-(?=\w*i)(?=\w*c)\w+"),
        "bash -c 'cmd'  # -i takes the terminal, and timeout may not stop what runs in it",
    ),
    (
        "server-in-foreground",
        re.compile(r"(?<![\w-])(http\.server|runserver|flask run|rails (s|server))\b"),
        "cmd > ~/tmp/out.log 2>&1 & sleep 2  # a foreground server never returns",
    ),
]

TRIVIAL = {
    "cd", "ls", "q", "exit", "clear", "pwd", "ll", "la", "l", "history",
    "cdi", "cls", "c", "h",
}
HARNESSES = {"pi", "claude", "codex"}
# their own command lines, so `pi update` is never read as a typed prompt
SUBCOMMANDS = {
    "update", "install", "uninstall", "list", "help", "config", "login",
    "logout", "models", "sessions", "doctor", "extensions", "mcp", "plugin",
    "agents", "auth", "exec", "resume", "fork", "apply", "cloud", "review",
    "sandbox", "completion", "features", "setup-token",
}


def parse_ts(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def seconds(start: datetime | None, end: datetime | None) -> float | None:
    if not start or not end:
        return None
    return (end - start).total_seconds()


def read_transcript(path: str) -> tuple[list[dict], dict[str, dict], list[datetime]]:
    """Return (calls, results by toolCallId, every timestamp seen)."""
    calls: list[dict] = []
    results: dict[str, dict] = {}
    stamps: list[datetime] = []
    for entry in transcript.entries(path):
        stamp = parse_ts(entry.get("timestamp"))
        if stamp:
            stamps.append(stamp)
        message = entry["message"]
        content = message.get("content")
        if not isinstance(content, list):
            continue
        # a result is a message whose role says so; its content blocks are plain text
        if message.get("role") == "toolResult":
            text = " ".join(b.get("text", "") for b in content if isinstance(b, dict))
            results[message.get("toolCallId")] = {
                "ts": stamp,
                "text": text,
                "error": bool(message.get("isError")),
            }
            continue
        for block in content:
            if isinstance(block, dict) and block.get("type") == "toolCall":
                calls.append(
                    {
                        "id": block.get("id"),
                        "name": block.get("name"),
                        "args": block.get("arguments") or {},
                        "ts": stamp,
                        "msg": entry.get("id"),
                    }
                )
    return calls, results, stamps


def command_of(call: dict) -> str:
    args = call.get("args") or {}
    if call.get("name") == "bash":
        return str(args.get("command", ""))
    for key in ("path", "command", "query", "file_path", "pattern"):
        if key in args:
            return f"{key}={args[key]}"
    return json.dumps(args)[:120]


def status_of(result: dict | None, name: str = "") -> str:
    if result is None:
        return "unfinished"
    text, error = result.get("text", ""), result.get("error")
    if error and re.search(r"Command aborted|operation was aborted|doesn't want to proceed|interrupted by user|aborted by user", text):
        return "aborted"
    # an errored wait is a failure, not think time: the question never reached
    # the user, so the error is the finding. The order is what got this wrong.
    if error:
        return "error"
    if name in WAIT_TOOLS:
        # a question waits for a human: think time, not tool slowness
        return "waiting"
    return "ok"


HEREDOC = re.compile(r"<<-?\s*['\"]?(\w+)['\"]?")


def shell_of(command: str) -> str:
    """The command with quoted spans and heredoc bodies dropped.

    Writing a script that mentions `grep -r` is not running one, and a heredoc
    body is data. Both produced noise the first time this ran over its own
    session.
    """
    kept, heredoc = [], None
    for line in command.splitlines():
        if heredoc:
            if line.strip() == heredoc:
                heredoc = None
            continue
        match = HEREDOC.search(line)
        if match:
            heredoc = match.group(1)
            kept.append(line)
            continue
        kept.append(re.sub(r"'[^']*'|\"[^\"]*\"", "''", line))
    return "\n".join(kept)


def scan_patterns(text: str) -> list[tuple[str, str]]:
    command = shell_of(text)
    hits = []
    for name, pattern, fix in PATTERNS:
        if pattern.search(command):
            hits.append((name, fix))
    return hits


def group_rows(rows: list[dict]) -> list[dict]:
    """Rows grouped by the assistant message that issued them, one span each.

    Calls batched into one message run in parallel, so their per-call durations
    overlap. Summing them told the review that six tools cost 59.2s when the
    batch took 9.9s (2026-10-05 session). The group's span - first call to last
    result - is the honest cost, and the slow list names the batch, not each
    call inside it.
    """
    groups: list[dict] = []
    for row in rows:
        if groups and row.get("msg") and row["msg"] == groups[-1]["rows"][0].get("msg"):
            groups[-1]["rows"].append(row)
        else:
            groups.append({"rows": [row]})
    for group in groups:
        starts = [r["ts"] for r in group["rows"] if r.get("ts")]
        ends = [r["end"] for r in group["rows"] if r.get("end")]
        statuses = {r["status"] for r in group["rows"]}
        group["span"] = seconds(min(starts), max(ends)) if starts and ends else None
        group["status"] = statuses.pop() if len(statuses) == 1 else "mixed"
        group["command"] = (
            group["rows"][0]["command"]
            if len(group["rows"]) == 1
            else f"{len(group['rows'])} parallel calls: "
            + ", ".join(str(r["name"]) for r in group["rows"])
        )
    return groups


def report_session(path: str) -> int:
    calls, results, stamps = read_transcript(path)
    if not stamps:
        print(f"{path}: no timestamps found")
        return 2

    rows = []
    for call in calls:
        result = results.get(call.get("id"))
        rows.append(
            {
                "name": call.get("name"),
                "command": command_of(call),
                "msg": call.get("msg"),
                "ts": call.get("ts"),
                "end": (result or {}).get("ts"),
                "seconds": seconds(call.get("ts"), (result or {}).get("ts")),
                "status": status_of(result, str(call.get("name"))),
            }
        )

    groups = group_rows(rows)
    wall = seconds(min(stamps), max(stamps)) or 0.0
    # waiting groups are user think time, not machine cost: excluded from the
    # tool time and from the slowest line, reported on their own
    busy = [g for g in groups if g["status"] != "waiting"]
    tool_time = sum(g["span"] or 0.0 for g in busy)
    waiting = [g for g in groups if g["status"] == "waiting"]
    slow = sorted(
        (g for g in busy if (g["span"] or 0.0) >= SLOW_SECONDS),
        key=lambda g: g["span"] or 0.0,
        reverse=True,
    )
    aborted = [r for r in rows if r["status"] == "aborted"]
    failed = [r for r in rows if r["status"] == "error"]

    print(f"=== session: {os.path.basename(path)}")
    print(
        f"wall clock {wall:.1f}s, {len(rows)} tool calls, tool time {tool_time:.1f}s "
        f"({100 * tool_time / wall:.0f}% of the session)"
        if wall
        else f"{len(rows)} tool calls, tool time {tool_time:.1f}s"
    )
    top = busy and max(busy, key=lambda g: g["span"] or 0.0)
    if top and top["span"]:
        print(
            f"slowest call {top['span']:.1f}s = {100 * top['span'] / wall:.0f}% of wall clock: "
            f"{top['command'][:100]}"
        )

    if waiting:
        waited = sum(g["span"] or 0.0 for g in waiting)
        longest = max(g["span"] or 0.0 for g in waiting)
        print(
            f"\n=== waiting on the user: {len(waiting)} questions, {waited:.1f}s total, "
            f"longest {longest:.1f}s (think time, excluded from the slow list)"
        )

    print(f"\n=== over {SLOW_SECONDS:.0f}s ({len(slow)})")
    for group in slow:
        print(f"{group['span']:7.1f}s  {group['status']:10} {group['command'][:110]}")
    if not slow:
        print("none")

    if aborted or failed:
        print(f"\n=== aborted ({len(aborted)}) or failed ({len(failed)})")
        for row in aborted + failed:
            print(f"{row['status']:10} {row['command'][:110]}")

    seen: dict[str, int] = {}
    for row in rows:
        if row["name"] != "bash":
            continue
        seen[row["command"]] = seen.get(row["command"], 0) + 1
    repeats = {c: n for c, n in seen.items() if n > 1}
    print(f"\n=== repeated calls in one session ({len(repeats)})")
    for command, count in sorted(repeats.items(), key=lambda kv: -kv[1])[:5]:
        print(f"{count}x  {command[:110]}")
    if not repeats:
        print("none")

    hits = []
    for row in rows:
        for name, fix in scan_patterns(row["command"]):
            hits.append((name, row["command"], fix))
    print(f"\n=== hang-prone shapes ({len(hits)})")
    for name, command, fix in hits:
        print(f"{name}: {command[:90]}\n    fix: {fix}")
    if not hits:
        print("none")
    return 0


def read_steps(path: str) -> tuple[list[dict], dict[str, float]]:
    """Return (steps and user messages in order, seconds not spent working).

    A step is one assistant message with the calls it issued. Each stretch
    between two transcript entries goes to exactly one place, so the parts add
    up to the wall clock: a call is running, the tools of its step; the agent
    owes the next message, that step's thinking and writing; the agent had
    finished, the user, or the background job whose notice came next.
    """
    items: list[dict] = []
    idle = {"user": 0.0, "background": 0.0}
    pending: dict[str, str] = {}  # call id -> tool name
    owner: dict[str, dict] = {}  # call id -> its step
    cursor = step = None
    finished = True  # the agent owes nothing
    same_turn = False  # Codex names no message, so a user message ends its step
    entries = list(transcript.entries(path))
    # a call that never got a result (a crash, a kill) must not run on for days
    ended = {e["message"].get("toolCallId") for e in entries if e["message"].get("role") == "toolResult"}
    for entry in entries:
        stamp, message = parse_ts(entry.get("timestamp")), entry["message"]
        if not stamp:
            continue
        spent = max(0.0, seconds(cursor, stamp) or 0.0)
        cursor = max(cursor, stamp) if cursor else stamp
        role, content = message.get("role"), message.get("content")
        blocks = [b for b in content or [] if isinstance(b, dict)] if isinstance(content, list) else transcript.texts(content)
        said = " ".join(b.get("text", "") for b in blocks if b.get("type") == "text").strip()

        if role == "assistant" and not (step and same_turn and step["id"] == entry.get("id")):
            step = {"id": entry.get("id"), "ts": stamp, "think": 0.0, "tools": 0.0,
                    "calls": [], "said": "", "failed": 0, "printed": ""}
            items.append(step)

        if pending:
            if all(name in WAIT_TOOLS for name in pending.values()):
                idle["user"] += spent
            else:
                owner[next(reversed(pending))]["tools"] += spent
        elif role == "assistant":
            step["think"] += spent
        elif finished or not step:
            idle["background" if said.startswith(NOTICE) else "user"] += spent
        else:  # the user cut in while the agent was working
            step["think"] += spent

        if role == "assistant":
            same_turn = True
            step["said"] = step["said"] or said
            for block in blocks:
                if block.get("type") == "toolCall":
                    call = {"name": block.get("name"), "args": block.get("arguments") or {}}
                    step["calls"].append(call)
                    if block.get("id") in ended:
                        pending[block.get("id")] = str(call["name"])
                    owner[block.get("id")] = step
            finished = not pending
        elif role == "toolResult":
            call_id = message.get("toolCallId")
            pending.pop(call_id, None)
            if call_id in owner:
                owner[call_id]["failed"] += bool(message.get("isError"))
                # of parallel calls, the last to end is the one that was waited for
                owner[call_id]["printed"] = said.splitlines()[-1] if said else ""
            finished = False
        elif role == "user":
            same_turn = bool(pending)  # typed while a tool runs: the step goes on
            # an interrupt leaves the agent idle; any other message starts a turn
            finished = said.startswith("[Request interrupted")
            items.append({"user": said})
    for number, item in enumerate((i for i in items if "user" not in i), 1):
        item["number"] = number
    return items, idle


def one_line(text: str, width: int = 110) -> str:
    return " ".join(text.split())[:width]


def spoken(value: float) -> str:
    return f"{value:.0f} s" if value < 59.5 else f"{value / 60:.1f} min"


def report_idle(idle: dict[str, float]) -> None:
    print(f"not ranked: {spoken(idle['user'])} between a reply and the user's next message")
    if idle["background"]:
        print(f"not ranked: {spoken(idle['background'])} idle until a background job ended")


def report_timeline(path: str) -> int:
    items, idle = read_steps(path)
    steps = [i for i in items if "user" not in i]
    if not steps:
        print(f"{path}: no steps with a timestamp found")
        return 2
    think, tools = sum(s["think"] for s in steps), sum(s["tools"] for s in steps)
    print(f"=== timeline: {os.path.basename(path)}")
    print(f"{len(steps)} steps, {spoken(think + tools)} of work: "
          f"thinking and writing {spoken(think)}, tools {spoken(tools)}")
    report_idle(idle)
    print("\n step  think  tools  what (seconds)")
    for item in items:
        if "user" in item:
            print(f"[user] {one_line(item['user'])}")
            continue
        calls = "; ".join(f"{c['name']}: {one_line(command_of(c), 80)}" for c in item["calls"])
        failed = f"[{item['failed']} failed] " if item["failed"] else ""
        what = " | ".join(part for part in (one_line(item["said"], 80), calls) if part)
        print(f"{item['number']:5} {item['think']:6.1f} {item['tools']:6.1f}  {failed}{what[:260]}")
        if item["tools"] >= SLOW_SECONDS and item["printed"]:
            print(f"{'':22}printed: {one_line(item['printed'])}")
    return 0


def read_groups(path: str, count: int) -> tuple[list[tuple[str, list[int]]], list[str]]:
    """Return (activities, what is wrong): every step in exactly one activity."""
    groups, wrong, seen = [], [], {}
    with open(path, encoding="utf-8-sig") as handle:
        for line in filter(None, map(str.strip, handle)):
            match = re.fullmatch(r"([\d\s,-]+):\s*(\S.*)", line)
            numbers = []
            for part in match.group(1).split(",") if match else []:
                span = re.fullmatch(r"\s*(\d+)\s*(?:-\s*(\d+)\s*)?", part)
                if not span or int(span[2] or span[1]) > count or int(span[1]) < 1:
                    numbers = []
                    break
                numbers += range(int(span[1]), int(span[2] or span[1]) + 1)
            if not numbers:
                wrong.append(f"cannot read (steps are 1-{count}): {line}")
                continue
            for number in numbers:
                seen[number] = seen.get(number, 0) + 1
            groups.append((match.group(2), numbers))
    twice = sorted(n for n, times in seen.items() if times > 1)
    missing = [n for n in range(1, count + 1) if n not in seen]
    if twice:
        wrong.append(f"steps in more than one activity: {', '.join(map(str, twice))}")
    if missing:
        wrong.append(f"steps in no activity: {', '.join(map(str, missing))}")
    return groups, wrong


def report_activities(groups_path: str, path: str) -> int:
    items, idle = read_steps(path)
    # the session goes on while it is reviewed: steps after the last one named
    # are the review itself, so they are left out and counted in the output
    steps = {i["number"]: i for i in items if "user" not in i}
    if not steps:
        print(f"{path}: no steps with a timestamp found")
        return 2
    named = [int(n) for line in open(groups_path, encoding="utf-8-sig")
             for n in re.findall(r"\d+", line.split(":")[0])]
    last = min(max(named, default=0), len(steps)) or len(steps)
    groups, wrong = read_groups(groups_path, last)
    if wrong:
        print("\n".join(f"analyze_commands: {w}" for w in wrong), file=sys.stderr)
        return 1
    rows = []
    for name, numbers in groups:
        mine = [steps[n] for n in numbers]
        think, tools = sum(s["think"] for s in mine), sum(s["tools"] for s in mine)
        rows.append({"name": name, "think": think, "tools": tools, "total": think + tools, "steps": len(mine),
                     "calls": sum(len(s["calls"]) for s in mine), "failed": sum(s["failed"] for s in mine)})
    rows.sort(key=lambda r: -r["total"])
    work = sum(r["total"] for r in rows)
    print(f"=== activities: {os.path.basename(path)}, {spoken(work)} of work")
    for rank, row in enumerate((r for r in rows if r["total"] >= SLOW_SECONDS), 1):
        share = 100 * row["total"] / work
        print(f"{rank}. {spoken(row['total'])} ({share:.0f}%)  {row['name']}\n"
              f"   thinking and writing {spoken(row['think'])}, tools {spoken(row['tools'])}, "
              f"{row['steps']} steps, {row['calls']} calls, {row['failed']} failed")
    small = [r for r in rows if r["total"] < SLOW_SECONDS]
    if small:
        print(f"the rest, under {SLOW_SECONDS:.0f} s each: {len(small)} activities, "
              f"{spoken(sum(r['total'] for r in small))}")
    report_idle(idle)
    if last < len(steps):
        print(f"left out: {len(steps) - last} steps after step {last}")
    return 0


def clip(text: str) -> str:
    """TEXT with its middle cut when long: an error sits at the start or the end."""
    text = text.strip()
    if len(text) <= FAILURE_CHARS:
        return text
    half = FAILURE_CHARS // 2
    return f"{text[:half].rstrip()}\n[... {len(text) - 2 * half} characters cut]\n{text[-half:].lstrip()}"


def report_failures(path: str) -> int:
    """Every call the harness marked as failed, or the user stopped, in order."""
    calls, results, _ = read_transcript(path)
    failures = []
    for number, call in enumerate(calls, 1):
        result = results.get(call.get("id"))
        status = status_of(result, str(call.get("name")))
        if status in ("error", "aborted"):
            failures.append((number, call, status, result["text"]))
    print(f"{len(failures)} failed or stopped, of {len(calls)} calls: {os.path.basename(path)}")
    for index, (number, call, status, text) in enumerate(failures, 1):
        label = "stopped" if status == "aborted" else "failed"
        print(f"\n{index}. {label}: {call['name']}, call {number}")
        for title, body in (("call", command_of(call)), ("error", text or "(no text)")):
            print(f"   {title}:")
            print("\n".join(f"      {line}" for line in clip(body).splitlines()))
    return 0


def read_history(path: str) -> list[str]:
    lines = []
    with open(path, encoding="utf-8", errors="replace") as handle:
        for line in handle:
            line = line.strip()
            if not line or re.fullmatch(r"#\d{9,}", line):
                continue
            # `set -o` state dumps paste as dozens of lines; they are one act,
            # not 32 commands (observed: 32 of them in ~/.bash_history)
            if re.match(r"^set [+-]o\s", line):
                continue
            lines.append(line)
    return lines


def report_history(path: str) -> int:
    lines = read_history(path)
    if not lines:
        print(f"{path}: nothing to read")
        return 2
    print(f"=== history: {path} ({len(lines)} commands)")

    counts: dict[str, int] = {}
    prefixes: dict[str, int] = {}
    prompts: dict[str, int] = {}
    for line in lines:
        counts[line] = counts.get(line, 0) + 1
        words = line.split()
        if words and words[0] not in TRIVIAL:
            prefixes[" ".join(words[:2])] = prefixes.get(" ".join(words[:2]), 0) + 1
        if words and words[0] in HARNESSES:
            rest = line[len(words[0]):].strip()
            # `pi -r`, `pi update` and the rest of the CLI are subcommands, not prompts
            if rest.lstrip("'\"").startswith("-") or not rest[:1].isalpha():
                continue
            if rest.split()[0] in SUBCOMMANDS:
                continue
            prompt = re.sub(r"\s+", " ", rest).strip().strip("'\"")[:100]
            if prompt:
                prompts[prompt] = prompts.get(prompt, 0) + 1

    print("\n=== repeated prefixes (3+), alias or script candidates")
    for prefix, count in sorted(prefixes.items(), key=lambda kv: -kv[1])[:12]:
        if count >= 3:
            print(f"{count:4}x  {prefix}")

    print("\n=== exact repeats (3+), a script, an alias, or a broken first attempt")
    for command, count in sorted(counts.items(), key=lambda kv: -kv[1])[:12]:
        if count >= 3 and command.split()[0] not in TRIVIAL:
            print(f"{count:4}x  {command[:110]}")

    long_ones = sorted((c for c in counts if len(c) >= LONG_COMMAND), key=lambda c: -counts[c])
    print(f"\n=== long one-liners ({len(long_ones)}), script candidates")
    for command in long_ones[:8]:
        print(f"{counts[command]:4}x  {command[:110]}")

    print(f"\n=== agent prompts typed more than once ({len(prompts)}), prompt-template candidates")
    for prompt, count in sorted(prompts.items(), key=lambda kv: -kv[1])[:8]:
        if count > 1:
            print(f"{count:4}x  {prompt[:100]}")
    if not any(n > 1 for n in prompts.values()):
        print("none")

    hits: dict[str, tuple[str, int, str]] = {}
    for line in lines:
        for name, fix in scan_patterns(line):
            _, count, _ = hits.get(name, (fix, 0, ""))
            hits[name] = (fix, count + 1, hits.get(name, (fix, 0, line))[2])
    print(f"\n=== hang-prone shapes ({len(hits)})")
    for name, (fix, count, example) in sorted(hits.items(), key=lambda kv: -kv[1][1]):
        print(f"{count:4}x  {name}")
        print(f"      eg: {example[:100]}")
        print(f"      fix: {fix}")
    if not hits:
        print("none")

    print(
        "\nno durations or exit codes in this file"
        f" (`grep -c '^#[0-9]\\{{10\\}}' {path}` = "
        f"{sum(1 for line in open(path, encoding='utf-8', errors='replace') if re.match(r'^#\\d{9,}', line))}),"
        "\nso this ranks by frequency, not by time. Durations come from --session."
    )
    return 0


def selftest() -> int:
    import tempfile

    call = {
        "type": "message",
        "timestamp": "2026-10-02T18:24:57.980Z",
        "message": {
            "role": "assistant",
            "content": [{"type": "toolCall", "id": "c1", "name": "bash",
                         "arguments": {"command": 'grep -rn "x" ~/repos'}}],
        },
    }
    result = {
        "type": "message",
        "timestamp": "2026-10-02T18:26:49.611Z",
        "message": {"role": "toolResult", "toolCallId": "c1", "isError": True,
                    "content": [{"type": "text", "text": "Command aborted"}]},
    }
    with tempfile.NamedTemporaryFile("w", suffix=".jsonl", delete=False) as handle:
        handle.write(json.dumps(call) + "\n" + json.dumps(result) + "\n")
        path = handle.name
    calls, results, stamps = read_transcript(path)
    os.unlink(path)

    assert len(calls) == 1 and calls[0]["id"] == "c1", calls
    assert round(seconds(calls[0]["ts"], results["c1"]["ts"])) == 112, results
    assert status_of(results["c1"]) == "aborted", status_of(results["c1"])
    assert status_of(None) == "unfinished"
    assert next(s for s in scan_patterns(calls[0]["args"]["command"]))[0] == "recursive-grep"

    # a batched message: two calls, one span, counted once
    batch = {
        "type": "message",
        "id": "m2",
        "timestamp": "2026-10-05T15:57:11.000Z",
        "message": {"role": "assistant", "content": [
            {"type": "toolCall", "id": "c2", "name": "read", "arguments": {"path": "a"}},
            {"type": "toolCall", "id": "c3", "name": "read", "arguments": {"path": "b"}},
        ]},
    }
    endings = [
        {"type": "message", "timestamp": "2026-10-05T15:57:21.000Z",
         "message": {"role": "toolResult", "toolCallId": call_id,
                     "content": [{"type": "text", "text": "ok"}]}}
        for call_id in ("c2", "c3")
    ]
    with tempfile.NamedTemporaryFile("w", suffix=".jsonl", delete=False) as handle:
        handle.write(json.dumps(batch) + "\n")
        for entry in endings:
            handle.write(json.dumps(entry) + "\n")
        batch_path = handle.name
    batch_calls, batch_results, _ = read_transcript(batch_path)
    os.unlink(batch_path)
    batch_rows = [
        {"name": c["name"], "command": command_of(c), "msg": c.get("msg"),
         "ts": c["ts"], "end": (batch_results.get(c["id"]) or {}).get("ts"),
         "status": status_of(batch_results.get(c["id"]), str(c["name"]))}
        for c in batch_calls
    ]
    groups = group_rows(batch_rows)
    assert len(groups) == 1 and len(groups[0]["rows"]) == 2, groups
    assert round(groups[0]["span"]) == 10, groups
    assert sum(g["span"] or 0.0 for g in groups) == 10, "the batch counts once"

    # a failed wait is a failure, not think time
    assert status_of({"ts": None, "text": "bad payload", "error": True}, "ask_user") == "error"
    assert status_of({"ts": None, "text": "", "error": False}, "ask_user") == "waiting"

    blocked = [p[1] for p in PATTERNS if p[0] == "recursive-grep"][0]
    for bad in ["grep -rn x .", "grep -R x .", "grep --recursive x .", "egrep -r x ."]:
        assert blocked.search(bad), bad
    for good in ["rg -n x .", "grep -n x f", "xnargs -r grep", "git grep -n x"]:
        assert not blocked.search(good), good

    find_bad = [p[1] for p in PATTERNS if p[0] == "unbounded-find"][0]
    assert find_bad.search("find / -name x")
    assert find_bad.search("find ~ -iname '*bookmark*'")
    assert not find_bad.search("find . -maxdepth 3 -name x")
    assert not find_bad.search("find ~/repos -prune -name x")

    curl = [p[1] for p in PATTERNS if p[0] == "curl-no-timeout"][0]
    assert curl.search("curl https://example.com")
    assert not curl.search("curl --max-time 20 https://example.com")

    assert read_history.__name__ == "read_history"
    with tempfile.NamedTemporaryFile("w", suffix=".hist", delete=False) as handle:
        handle.write("#1790966367\nsleep 1\n\n  ls  \nsleep 1\nset +o keyword\n")
        hist = handle.name
    assert read_history(hist) == ["sleep 1", "ls", "sleep 1"], read_history(hist)
    os.unlink(hist)

    print("selftest ok: 111s call paired, aborted detected, batch span counted once, "
          "failed wait is an error, patterns and history parsing hold")
    return 0


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):  # an emoji must not stop a report in a C locale
        sys.stdout.reconfigure(errors="backslashreplace")
        sys.stderr.reconfigure(errors="backslashreplace")
    args = sys.argv[1:]
    if not args or args[0] in ("-h", "--help", "help"):
        print(__doc__.strip())
        return 0
    mode = args[0]
    target = args[1] if len(args) > 1 else None
    if mode == "--selftest":
        return selftest()
    groups = None
    if mode == "--activities":
        groups, target = target, args[2] if len(args) > 2 else None
        if not groups or not os.path.isfile(groups):
            print(f"analyze_commands: no groups file {groups or ''}".rstrip(), file=sys.stderr)
            return 1
    if mode in ("--session", "--failures", "--timeline", "--activities"):
        path = target or transcript.current()
        if not path or not os.path.isfile(path):
            print(f"no transcript {path or 'for this session'}: pass a file")
            return 2
        if groups:
            return report_activities(groups, path)
        return {"--session": report_session, "--failures": report_failures, "--timeline": report_timeline}[mode](path)
    if mode == "--history":
        path = target or os.path.expanduser("~/.bash_history")
        if not os.path.exists(path):
            print(f"{path}: not found")
            return 2
        return report_history(path)
    print(f"unknown mode {mode}; try --session, --failures, --timeline, --activities, --history or --selftest")
    return 2


if __name__ == "__main__":
    sys.exit(main())
