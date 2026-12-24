"""One invented session, written the way each harness writes it, reads the same.

    timeout 60 pytest tests/test_transcript.py
"""
import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

SCRIPTS = Path(__file__).resolve().parent.parent / "scripts"
sys.path.insert(0, str(SCRIPTS))
import analyze_commands  # noqa: E402
import transcript  # noqa: E402

VARIABLES = ("PI_SESSION_FILE", "CLAUDE_CODE_SESSION_ID", "CODEX_THREAD_ID",
             "PI_CODING_AGENT_DIR", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "TYPESAFE_API_KEY")


def at(second):
    return f"2026-12-01T10:00:{second:02d}.000Z"


# The session: a prompt, two parallel calls (10 s, one fails), a reply.
PI = [
    {"type": "session", "id": "s", "timestamp": at(0), "cwd": "/home/demo"},
    {"type": "message", "id": "a", "timestamp": at(0), "message": {"role": "user", "content": [{"type": "text", "text": "list it"}]}},
    {"type": "message", "id": "b", "timestamp": at(1), "message": {"role": "assistant", "content": [
        {"type": "thinking", "thinking": "hidden"},
        {"type": "toolCall", "id": "c1", "name": "bash", "arguments": {"command": "ls"}},
        {"type": "toolCall", "id": "c2", "name": "bash", "arguments": {"command": "false"}}]}},
    {"type": "message", "id": "c", "timestamp": at(5), "message": {"role": "toolResult", "toolCallId": "c1", "isError": False, "content": [{"type": "text", "text": "noise"}]}},
    {"type": "message", "id": "d", "timestamp": at(11), "message": {"role": "toolResult", "toolCallId": "c2", "isError": True, "content": [{"type": "text", "text": "noise"}]}},
    {"type": "message", "id": "e", "timestamp": at(12), "message": {"role": "assistant", "content": [{"type": "text", "text": "done"}]}},
]


def claude(kind, second, content, message_id=None, **extra):
    return {"type": kind, "uuid": f"u{second}", "timestamp": at(second), "message": {"id": message_id, "role": kind, "content": content}, **extra}


CLAUDE = [
    {"type": "mode", "mode": "default"},
    claude("user", 0, "list it"),
    claude("user", 0, "hidden", isMeta=True),
    claude("assistant", 1, [{"type": "thinking", "thinking": "hidden"}], "m1"),
    claude("assistant", 1, [{"type": "tool_use", "id": "c1", "name": "Bash", "input": {"command": "ls"}}], "m1"),
    claude("assistant", 2, [{"type": "tool_use", "id": "c2", "name": "Bash", "input": {"command": "false"}}], "m1"),
    claude("assistant", 2, [{"type": "text", "text": "hidden"}], "m9", isSidechain=True),
    claude("user", 5, [{"type": "tool_result", "tool_use_id": "c1", "content": "noise"}]),
    claude("user", 11, [{"type": "tool_result", "tool_use_id": "c2", "is_error": True, "content": [{"type": "text", "text": "noise"}]}]),
    claude("assistant", 12, [{"type": "text", "text": "done"}], "m2"),
]


def codex(second, **payload):
    return {"type": "response_item", "timestamp": at(second), "payload": payload}


CODEX = [
    {"type": "session_meta", "timestamp": at(0), "payload": {"id": "t", "cwd": "/home/demo"}},
    codex(0, type="message", role="developer", content=[{"type": "input_text", "text": "hidden"}]),
    codex(0, type="message", role="user", content=[{"type": "input_text", "text": "<environment_context>hidden"}]),
    codex(0, type="message", role="user", content=[{"type": "input_text", "text": "list it"}]),
    {"type": "event_msg", "timestamp": at(0), "payload": {"type": "user_message", "message": "list it"}},
    codex(1, type="reasoning", summary=[]),
    codex(1, type="function_call", call_id="c1", name="exec_command", arguments='{"cmd": "ls"}'),
    codex(1, type="function_call", call_id="c2", name="shell", arguments='{"command": ["bash", "-lc", "false"]}'),
    codex(5, type="function_call_output", call_id="c1", output="Process exited with code 0\nOutput:\nnoise"),
    codex(11, type="function_call_output", call_id="c2", output="Wall time: 1s\nProcess exited with code 1\nOutput:\nnoise"),
    codex(12, type="message", role="assistant", content=[{"type": "output_text", "text": "done"}]),
]
SESSIONS = {"pi": PI, "claude": CLAUDE, "codex": CODEX}


def write(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(r) + "\n" for r in rows) + "not json\n[]\n")
    return path


def run(script, *args):
    return subprocess.run([sys.executable, str(SCRIPTS / script), *args], capture_output=True, text=True, timeout=30)


class TranscriptTest(unittest.TestCase):
    def setUp(self):
        """An empty home, so no real session is ever read."""
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name).resolve()
        work = self.home / "my_work"
        work.mkdir()
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(work)
        clean = {k: v for k, v in os.environ.items() if k not in VARIABLES}
        patch = mock.patch.dict(os.environ, {**clean, "HOME": str(self.home)}, clear=True)
        patch.start()
        self.addCleanup(patch.stop)

    def session(self, rows):
        return str(write(self.home / "s.jsonl", rows))

    def stores(self):
        """The same session saved where each harness saves it, by variable."""
        slug = str(self.home / "my_work")
        claude_slug = "".join(c if c.isalnum() else "-" for c in slug)
        codex_rows = [{"type": "session_meta", "payload": {"cwd": slug}}] + CODEX[1:]
        return {
            "PI_SESSION_FILE": write(self.home / f".pi/agent/sessions/--{slug.strip('/').replace('/', '-')}--/1_p.jsonl", PI),
            "CLAUDE_CODE_SESSION_ID": write(self.home / f".claude/projects/{claude_slug}/cid.jsonl", CLAUDE),
            "CODEX_THREAD_ID": write(self.home / ".codex/sessions/2026/12/01/rollout-2026-12-01T10-00-00-tid.jsonl", codex_rows),
        }

    def test_same_session_reads_the_same(self):
        for harness, rows in SESSIONS.items():
            with self.subTest(harness):
                path = self.session(rows)
                out = run("session_text.py", "--path", path)
                self.assertEqual(out.stdout.splitlines(), ["[user] list it", "[tool bash] ls", "[tool bash] false", "[assistant] done"])
                calls, results, _ = analyze_commands.read_transcript(path)
                self.assertEqual([(c["name"], c["args"]["command"]) for c in calls], [("bash", "ls"), ("bash", "false")])
                self.assertEqual(calls[0]["msg"], calls[1]["msg"])
                self.assertEqual([results[c["id"]]["error"] for c in calls], [False, True])
                timed = run("analyze_commands.py", "--session", path).stdout
                self.assertIn("wall clock 12.0s, 2 tool calls, tool time 10.0s", timed)
                self.assertIn("failed (1)", timed)

    def test_failures_lists_only_failed_and_stopped_calls(self):
        stopped = {
            "pi": [PI[2] | {"message": {"role": "assistant", "content": [{"type": "toolCall", "id": "c3", "name": "bash", "arguments": {"command": "sleep 99"}}]}},
                   PI[4] | {"message": {"role": "toolResult", "toolCallId": "c3", "isError": True, "content": [{"type": "text", "text": "Command aborted"}]}}],
            "claude": [claude("assistant", 13, [{"type": "tool_use", "id": "c3", "name": "Bash", "input": {"command": "sleep 99"}}], "m3"),
                       claude("user", 14, [{"type": "tool_result", "tool_use_id": "c3", "is_error": True, "content": "The user doesn't want to proceed with this tool use."}])],
            "codex": [codex(13, type="function_call", call_id="c3", name="exec_command", arguments='{"cmd": "sleep 99"}'),
                      codex(14, type="function_call_output", call_id="c3", output="aborted by user after 1.0s")],
        }
        for harness, rows in SESSIONS.items():
            with self.subTest(harness):
                out = run("analyze_commands.py", "--failures", self.session(rows + stopped[harness]))
                self.assertEqual(out.returncode, 0, out.stderr)
                self.assertTrue(out.stdout.startswith("2 failed or stopped, of 3 calls"), out.stdout)
                self.assertIn("1. failed: bash, call 2\n   call:\n      false\n   error:\n", out.stdout)
                self.assertIn("noise", out.stdout)
                self.assertIn("2. stopped: bash, call 3\n   call:\n      sleep 99", out.stdout)

    def activities(self, rows, groups):
        path = self.home / "groups.txt"
        path.write_text(groups)
        return run("analyze_commands.py", "--activities", str(path), self.session(rows))

    def test_every_second_goes_to_one_place(self):
        for harness, rows in SESSIONS.items():
            with self.subTest(harness):
                items, idle = analyze_commands.read_steps(self.session(rows))
                steps = [i for i in items if "user" not in i]
                self.assertEqual([(s["think"], s["tools"], s["failed"]) for s in steps], [(1, 10, 1), (1, 0, 0)])
                self.assertEqual(idle, {"user": 0, "background": 0})
                out = run("analyze_commands.py", "--timeline", self.session(rows))
                self.assertEqual(out.returncode, 0, out.stderr)
                self.assertIn("2 steps, 12 s of work: thinking and writing 2 s, tools 10 s", out.stdout)
                self.assertEqual(out.stdout.count("printed: noise"), 1)  # the 10 s step only

    def test_time_away_is_not_work(self):
        later = [
            claude("user", 20, "<task-notification>done"),  # 8 s idle until a job ended
            claude("assistant", 22, [{"type": "text", "text": "seen"}], "m3"),
            claude("user", 30, "next"),  # 8 s of the user
            claude("assistant", 31, [{"type": "tool_use", "id": "c4", "name": "AskUserQuestion", "input": {}}], "m4"),
            claude("user", 41, [{"type": "tool_result", "tool_use_id": "c4", "content": "A"}]),  # 10 s of the user
            claude("user", 44, [{"type": "text", "text": "[Request interrupted by user]"}]),  # 3 s of work
            claude("user", 50, "again"),  # 6 s of the user
            claude("assistant", 52, [{"type": "text", "text": "ok"}], "m5"),
        ]
        items, idle = analyze_commands.read_steps(self.session(CLAUDE + later))
        work = sum(i["think"] + i["tools"] for i in items if "user" not in i)
        self.assertEqual(idle, {"user": 24, "background": 8})
        self.assertEqual(work, 12 + 2 + 1 + 3 + 2)
        self.assertEqual(work + sum(idle.values()), 52)

    def test_a_new_prompt_starts_a_new_step(self):
        more = [codex(20, type="message", role="user", content=[{"type": "input_text", "text": "next"}]),
                codex(25, type="message", role="assistant", content=[{"type": "output_text", "text": "ok"}])]
        items, idle = analyze_commands.read_steps(self.session(CODEX + more))
        self.assertEqual([i["think"] for i in items if "user" not in i], [1, 1, 5])
        self.assertEqual(idle["user"], 8)

    def test_a_prompt_typed_while_a_tool_runs(self):
        rows = CLAUDE[:-3] + [claude("user", 3, "and the docs")] + CLAUDE[-3:]
        items, _ = analyze_commands.read_steps(self.session(rows))
        self.assertEqual([(i["think"], i["tools"]) for i in items if "user" not in i], [(1, 10), (1, 0)])

    def test_a_call_that_never_ended_is_not_work(self):
        rows = CLAUDE[:-3] + [claude("user", 50, "back again"), claude("assistant", 52, [{"type": "text", "text": "hi"}], "m3")]
        items, idle = analyze_commands.read_steps(self.session(rows))
        self.assertEqual(sum(i["think"] + i["tools"] for i in items if "user" not in i), 4)
        self.assertEqual(idle["user"], 48)

    def test_activities_are_added_up_worst_first(self):
        out = self.activities(CLAUDE, "2: Telling the user\n1: Listing files\n")
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertIn("1. 11 s (92%)  Listing files\n   thinking and writing 1 s, tools 10 s, 1 steps, 2 calls, 1 failed", out.stdout)
        self.assertIn("the rest, under 5 s each: 1 activities, 1 s", out.stdout)
        self.assertIn("left out: 1 steps after step 1", self.activities(CLAUDE, "\ufeff1: Listing files\n").stdout)

    def test_activities_refuse_a_wrong_grouping(self):
        for groups, message in (("2: b\n", "steps in no activity: 1"), ("1-2: a\n2: b\n", "more than one activity: 2"),
                                ("1-9: a\n", "cannot read"), ("hello\n", "cannot read"), ("", "steps in no activity: 1, 2")):
            with self.subTest(groups):
                out = self.activities(CLAUDE, groups)
                self.assertEqual(out.returncode, 1, out.stdout)
                self.assertIn(message, out.stderr)

    def test_failures_none_and_long_text(self):
        out = run("analyze_commands.py", "--failures", self.session(PI[:2]))
        self.assertEqual((out.returncode, out.stdout.splitlines()), (0, ["0 failed or stopped, of 0 calls: s.jsonl"]))
        text = analyze_commands.clip("first" + "x" * 5000 + "last")
        self.assertLess(len(text), 700)
        self.assertTrue(text.startswith("first") and text.endswith("last"))

    def test_jev_dry_run_needs_no_key(self):
        for harness, rows in SESSIONS.items():
            with self.subTest(harness):
                out = run("jev_signals.py", "--session", self.session(rows), "--dry-run")
                self.assertEqual(out.returncode, 0, out.stderr)
                self.assertEqual([t["text"] for t in json.loads(out.stdout)["state"]["user_turns"]], ["list it"])

    def test_codex_call_after_a_result_starts_a_new_batch(self):
        rows = CODEX + [codex(13, type="function_call", call_id="c3", name="exec_command", arguments='{"cmd": "pwd"}')]
        calls, _, _ = analyze_commands.read_transcript(self.session(rows))
        self.assertNotEqual(calls[2]["msg"], calls[1]["msg"])

    def test_codex_exit_codes(self):
        for output, error in [
            ('{"output": "x", "metadata": {"exit_code": 2}}', True),
            ('{"output": "x", "metadata": {"exit_code": 0}}', False),
            ("aborted by user after 3.0s", True),
            ("x" * 400 + "\nProcess exited with code 1", False),
            ("12", False),
            (None, False),
        ]:
            with self.subTest(str(output)[:40]):
                item = {"type": "function_call_output", "call_id": "c", "output": output}
                self.assertIs(transcript.from_codex(item)[0]["isError"], error)

    def test_finds_the_session_the_harness_named(self):
        files = self.stores()
        names = {"PI_SESSION_FILE": str(files["PI_SESSION_FILE"]), "CLAUDE_CODE_SESSION_ID": "cid", "CODEX_THREAD_ID": "tid"}
        for variable, value in names.items():
            for name, path in files.items():  # the oldest, so a guess would miss it
                os.utime(path, (1, 1) if name == variable else (9, 9))
            err = io.StringIO()
            with self.subTest(variable), mock.patch.dict(os.environ, {variable: value}), contextlib.redirect_stderr(err):
                self.assertEqual(transcript.current(), str(files[variable]))
                self.assertEqual(err.getvalue(), "")

    def test_nested_harness_picks_the_file_written_last(self):
        files = self.stores()
        os.utime(files["CLAUDE_CODE_SESSION_ID"], (1, 1))
        with mock.patch.dict(os.environ, {"PI_SESSION_FILE": str(files["PI_SESSION_FILE"]), "CLAUDE_CODE_SESSION_ID": "cid"}):
            self.assertEqual(transcript.current(), str(files["PI_SESSION_FILE"]))

    def test_unnamed_session_is_guessed_and_says_so(self):
        files = self.stores()
        for variable in files:
            for name, path in files.items():
                os.utime(path, (9, 9) if name == variable else (1, 1))
            err = io.StringIO()
            with self.subTest(variable), contextlib.redirect_stderr(err):
                self.assertEqual(transcript.current(), str(files[variable]))
                self.assertIn("guessing", err.getvalue())

    def test_no_transcript_fails_plainly(self):
        for script, args in (("session_text.py", []), ("analyze_commands.py", ["--session"]), ("analyze_commands.py", ["--failures"]), ("analyze_commands.py", ["--timeline"]), ("jev_signals.py", ["--session"])):
            with self.subTest(script):
                out = run(script, *args)
                self.assertNotEqual(out.returncode, 0)
                self.assertIn("no transcript", out.stdout + out.stderr)
                self.assertNotIn("Traceback", out.stderr)

    def test_hang_shapes_flag_an_editor_only_when_it_waits(self):
        waits = ["vim notes.md", "cd x && less log.txt", "git log | more -5", "for f in a; do vim $f x; done"]
        safe = ["vim --version", "vim -es -u rc a.md", "vim -Es a.md", "timeout 30 vim -n -S t.vim a.md",
                "ls -la ~/.vim ~/.config", "echo 'open vim there'", "rex split -- vim a.md"]
        for command in waits + safe:
            with self.subTest(command):
                names = [name for name, _ in analyze_commands.scan_patterns(command)]
                self.assertEqual("interactive-pager" in names, command in waits)
        for command, hit in (("bash -ic 'vim a.md'", True), ("zsh -lic x", True), ("bash -c 'x'", False), ("bash -lc x", False)):
            with self.subTest(command):
                names = [name for name, _ in analyze_commands.scan_patterns(command)]
                self.assertEqual("interactive-shell" in names, hit)


if __name__ == "__main__":
    unittest.main()
