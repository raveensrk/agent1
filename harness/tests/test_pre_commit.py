"""Tests for harness/githooks/pre-commit, through real `git commit` runs.

Run: timeout 120 pytest -q harness/tests/test_pre_commit.py
"""
import os
import stat
import subprocess
import tempfile

HOOKS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "githooks")
LONG = "word " * 30


def repo(tmp):
    subprocess.run(["git", "init", "-q", tmp], check=True)
    for key, value in (("user.name", "Test"), ("user.email", "t@example.com"), ("core.hooksPath", HOOKS)):
        subprocess.run(["git", "-C", tmp, "config", key, value], check=True)
    return tmp


def commit(tmp, name, text):
    with open(os.path.join(tmp, name), "w") as fh:
        fh.write(text)
    subprocess.run(["git", "-C", tmp, "add", name], check=True)
    return subprocess.run(["git", "-C", tmp, "commit", "-q", "-m", "feat: x"], capture_output=True, text=True)


def test_a_clean_file_commits():
    with tempfile.TemporaryDirectory() as tmp:
        repo(tmp)
        run = commit(tmp, "a.md", "# Title\n\nShort line.\n")
        assert run.returncode == 0, run.stderr


def test_a_finding_in_a_staged_file_refuses_with_the_fix():
    with tempfile.TemporaryDirectory() as tmp:
        repo(tmp)
        run = commit(tmp, "a.md", f"# Title\n\n{LONG}\n")
        assert run.returncode != 0
        assert "a.md:3: markdown_line_length" in run.stderr and "fix:" in run.stderr, run.stderr
        assert "repo_purpose" not in run.stderr, "a repo-wide finding is not this commit's"


def test_a_repos_own_hook_still_runs():
    with tempfile.TemporaryDirectory() as tmp:
        repo(tmp)
        local = os.path.join(tmp, ".git", "hooks", "pre-commit")
        with open(local, "w") as fh:
            fh.write("#!/bin/sh\necho own >&2\nexit 1\n")
        os.chmod(local, os.stat(local).st_mode | stat.S_IXUSR)
        run = commit(tmp, "a.md", "# Title\n\nShort line.\n")
        assert run.returncode != 0 and "own" in run.stderr, run.stderr


def test_help_exits_zero():
    hook = os.path.join(HOOKS, "pre-commit")
    for flag in ("-h", "--help", "help"):
        assert subprocess.run([hook, flag], capture_output=True).returncode == 0, flag
