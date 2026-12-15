"""Find and read a session transcript, whichever harness wrote it.

A library for the scripts beside it, not a command. `entries()` turns the JSONL
of Claude Code, pi and Codex into one shape, pi's, so nothing else here knows
which harness ran:

    {"id": batch id, "timestamp": ISO, "message": {"role": ..., "content": ...}}

    user, assistant   content holds {"type": "text", "text"} and, for the
                      assistant, {"type": "toolCall", "id", "name", "arguments"}
    toolResult        "toolCallId", "isError", content of text blocks

A shell call is always named `bash` with its line in arguments["command"].
Calls that share a batch id ran in parallel.

A new harness needs one converter in `entries()` and one line in `current()`.

Env read: PI_SESSION_FILE, CLAUDE_CODE_SESSION_ID, CODEX_THREAD_ID, and the
config folders PI_CODING_AGENT_DIR, CLAUDE_CONFIG_DIR, CODEX_HOME.
"""
from __future__ import annotations

import glob
import json
import os
import re
import shlex
import sys

SHELLS = {"bash", "shell", "exec_command", "shell_command", "local_shell"}
# what Codex puts in a user message that the user never typed
INJECTED = ("<environment_context>", "<user_instructions>", "# AGENTS.md instructions")
CODEX_EXIT = re.compile(r"^(?:Process exited with code|Exit code:) (-?\d+)", re.M)


def root(variable: str, default: str) -> str:
    return os.path.expanduser(os.environ.get(variable) or default)


def newest(paths: list[str]) -> str | None:
    paths = [p for p in paths if os.path.isfile(p)]
    return max(paths, key=os.path.getmtime) if paths else None


def codex_cwd(path: str) -> str:
    with open(path, encoding="utf-8", errors="replace") as handle:
        try:
            return (json.loads(handle.readline()).get("payload") or {}).get("cwd", "")
        except (ValueError, AttributeError):
            return ""


def current() -> str | None:
    """This session's transcript, or None.

    Each harness names the session in the environment of the commands it runs.
    One harness started inside another leaves both names set: the file written
    last is the live one. With no name set, the newest transcript for this
    folder is a guess, and stderr says so.
    """
    pi = root("PI_CODING_AGENT_DIR", "~/.pi/agent") + "/sessions"
    claude = root("CLAUDE_CONFIG_DIR", "~/.claude") + "/projects"
    codex = root("CODEX_HOME", "~/.codex") + "/sessions"

    named = []
    if os.environ.get("PI_SESSION_FILE"):
        named.append(os.environ["PI_SESSION_FILE"])
    if os.environ.get("CLAUDE_CODE_SESSION_ID"):
        named += glob.glob(f"{claude}/*/{os.environ['CLAUDE_CODE_SESSION_ID']}.jsonl")
    if os.environ.get("CODEX_THREAD_ID"):
        named += glob.glob(f"{codex}/**/rollout-*{os.environ['CODEX_THREAD_ID']}*.jsonl", recursive=True)
    found = newest(named)
    if found:
        return found

    cwd = os.getcwd()
    here = glob.glob(f"{pi}/--{cwd.strip('/').replace('/', '-')}--/*.jsonl")
    here += glob.glob(f"{claude}/{re.sub(r'[^A-Za-z0-9]', '-', cwd)}/*.jsonl")
    recent = sorted(glob.glob(f"{codex}/**/rollout-*.jsonl", recursive=True), key=os.path.getmtime)[-50:]
    here += [p for p in recent if codex_cwd(p) == cwd]
    found = newest(here)
    if found:
        print(f"no session named in the environment; guessing the newest for {cwd}: {found}", file=sys.stderr)
    return found


def texts(content) -> list[dict]:
    """Text blocks from a string or from any harness's content list."""
    if isinstance(content, str):
        return [{"type": "text", "text": content}] if content.strip() else []
    return [
        {"type": "text", "text": block["text"]}
        for block in content or []
        if isinstance(block, dict) and isinstance(block.get("text"), str)
        and block.get("type") in ("text", "input_text", "output_text")
    ]


def call(call_id, name, arguments) -> dict:
    if not isinstance(arguments, dict):
        arguments = {"input": str(arguments)}
    if str(name).lower() in SHELLS:
        command = arguments.get("command", arguments.get("cmd", arguments.get("input", "")))
        if isinstance(command, list):
            # ["bash", "-lc", "the line"] is the line; anything else is quoted
            command = command[2] if len(command) == 3 and command[1] in ("-c", "-lc") else shlex.join(map(str, command))
        name, arguments = "bash", {**arguments, "command": command}
    return {"type": "toolCall", "id": call_id, "name": name, "arguments": arguments}


def result(call_id, content, error: bool) -> dict:
    return {"role": "toolResult", "toolCallId": call_id, "isError": error, "content": texts(content)}


def from_claude(entry: dict) -> list[dict]:
    if entry.get("isSidechain"):
        return []
    message, role = entry["message"], entry["type"]
    content = message.get("content")
    blocks = [b for b in content if isinstance(b, dict)] if isinstance(content, list) else []
    out = [
        result(b.get("tool_use_id"), b.get("content"), bool(b.get("is_error")))
        for b in blocks if b.get("type") == "tool_result"
    ]
    said = [] if entry.get("isMeta") else texts(content)
    said += [call(b.get("id"), b.get("name"), b.get("input")) for b in blocks if b.get("type") == "tool_use"]
    if said:
        out.append({"role": role, "content": said})
    return out


def from_codex(item: dict) -> list[dict]:
    kind = item.get("type")
    if kind == "message" and item.get("role") in ("user", "assistant"):
        said = [b for b in texts(item.get("content")) if not b["text"].lstrip().startswith(INJECTED)]
        return [{"role": item["role"], "content": said}] if said else []
    if kind == "local_shell_call":
        return [{"role": "assistant", "content": [call(item.get("call_id"), "local_shell", item.get("action"))]}]
    if kind in ("function_call", "custom_tool_call"):
        arguments = item.get("arguments", item.get("input"))
        try:
            arguments = json.loads(arguments)
        except (TypeError, ValueError):
            pass
        return [{"role": "assistant", "content": [call(item.get("call_id"), item.get("name"), arguments)]}]
    if kind in ("function_call_output", "custom_tool_call_output"):
        output, code = item.get("output"), None
        try:  # older Codex: a JSON string with the exit code beside the text
            old = json.loads(output)
            code, output = old["metadata"]["exit_code"], old["output"]
        except (TypeError, ValueError, KeyError):
            # only the header: the command's own output may print the same words
            head = " ".join(b["text"] for b in texts(output))[:300]
            match = CODEX_EXIT.search(head)
            code = int(match.group(1)) if match else int("aborted by user" in head)
        return [result(item.get("call_id"), output, code != 0)]
    return []


def entries(path: str):
    """Every user, assistant and tool result message, oldest first."""
    batch, answered = 0, False
    with open(path, encoding="utf-8", errors="replace") as handle:
        for line in handle:
            try:
                entry = json.loads(line)
            except ValueError:
                continue
            if not isinstance(entry, dict):
                continue
            kind, message = entry.get("type"), entry.get("message")
            batch_id = entry.get("id")
            if kind == "message" and isinstance(message, dict):  # pi
                messages = [message]
            elif kind in ("user", "assistant") and isinstance(message, dict):  # Claude Code
                # one line per block; the API message id joins a parallel batch
                messages, batch_id = from_claude(entry), message.get("id")
            elif kind == "response_item" and isinstance(entry.get("payload"), dict):  # Codex
                messages = from_codex(entry["payload"])
                # no batch id here: calls with no result between them are one
                for m in messages:
                    if m["role"] == "toolResult":
                        answered = True
                    elif answered:
                        batch, answered = batch + 1, False
                batch_id = f"batch{batch}"
            else:
                continue
            for m in messages:
                yield {"id": batch_id, "timestamp": entry.get("timestamp"), "message": m}
