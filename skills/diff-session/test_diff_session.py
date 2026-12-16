"""Tests for diff_session, on invented repos and transcripts under ~/tmp.

Commit times are fixed with GIT_AUTHOR_DATE and GIT_COMMITTER_DATE, so a
commit is placed inside or outside a call's window without sleeping.

Run: timeout 60 python3 -m unittest skills/diff-session/test_diff_session.py
"""
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from datetime import datetime, timezone
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader

HERE = os.path.dirname(os.path.abspath(__file__))
loader = SourceFileLoader("diff_session", os.path.join(HERE, "diff_session"))
ds = module_from_spec(spec_from_loader("diff_session", loader))
loader.exec_module(ds)

T0 = 1_900_000_000  # a fixed epoch second; every time below is T0 + offset


def iso(sec):
    return datetime.fromtimestamp(sec, timezone.utc).isoformat().replace("+00:00", "Z")


class Session:
    """A fake transcript plus the real git commands it claims to have run."""

    def __init__(self, root):
        self.root, self.lines, self.n = root, [], 0

    def sh(self, cmd, cwd, at, ct=None):
        env = dict(os.environ, GIT_AUTHOR_DATE=f"@{at} +0000",
                   GIT_COMMITTER_DATE=f"@{ct or at} +0000")
        return subprocess.run(cmd, shell=True, cwd=cwd, env=env, check=True,
                              capture_output=True, text=True).stdout

    def call(self, cmd, cwd, at, ct=None):
        """Log cmd as a Bash call from at to at+1, and run it at that time."""
        self.n += 1
        i = f"t{self.n}"
        self.lines.append({"type": "assistant", "timestamp": iso(at), "cwd": cwd,
                           "message": {"content": [{"type": "tool_use", "id": i,
                                                    "name": "Bash",
                                                    "input": {"command": cmd}}]}})
        out = self.sh(cmd, cwd, at, ct)
        self.lines.append({"type": "user", "timestamp": iso(at + 1), "cwd": cwd,
                           "message": {"content": [{"type": "tool_result",
                                                    "tool_use_id": i,
                                                    "content": out}]}})

    def subjects(self):
        path = os.path.join(self.root, "s.jsonl")
        with open(path, "w") as f:
            f.writelines(json.dumps(l) + "\n" for l in self.lines)
        calls, touched, worktrees = ds.read_transcript(path)
        found = ds.session_commits(calls, worktrees, touched)
        return {r: [self.sh(f"git log -1 --format=%s {h}", r, T0).strip() for h in ids]
                for r, ids in found.items()}


class DiffSessionTest(unittest.TestCase):
    def setUp(self):
        os.makedirs(os.path.expanduser("~/tmp"), exist_ok=True)
        self.root = os.path.realpath(tempfile.mkdtemp(prefix="diff_session_test_",
                                                      dir=os.path.expanduser("~/tmp")))
        self.addCleanup(shutil.rmtree, self.root)
        self.repo = os.path.join(self.root, "repo")
        os.makedirs(os.path.join(self.root, "other"))
        self.s = Session(self.root)
        self.s.sh(f"git init -q {self.repo} && git -C {self.repo} commit -q "
                  "--allow-empty -m base", self.root, T0)

    def commit(self, msg, quiet=False):
        q = "-q " if quiet else ""
        return f"echo {msg} > {msg}.txt && git add {msg}.txt && git commit {q}-m {msg}"

    def test_second_cd_names_the_repo(self):
        self.s.call(f"cd {self.root}/other && cd {self.repo} && {self.commit('one')}",
                    self.root, T0 + 100)
        self.assertEqual(self.s.subjects(), {self.repo: ["one"]})

    def test_git_options_before_commit(self):
        self.s.call(f"git -c core.quotepath=false -C {self.repo} --no-pager "
                    f"commit -q --allow-empty -m opts", self.root, T0 + 100)
        self.assertEqual(self.s.subjects(), {self.repo: ["opts"]})

    def test_neighbour_commit_in_window_is_not_ours(self):
        self.s.call(f"cd {self.repo} && {self.commit('mine')}", self.root, T0 + 100)
        self.s.sh(self.commit("theirs"), self.repo, T0 + 101)  # same second
        self.assertEqual(self.s.subjects(), {self.repo: ["mine"]})

    def test_quiet_commit_falls_back_to_the_window(self):
        self.s.call(f"cd {self.repo} && {self.commit('quiet', True)}", self.root, T0 + 100)
        self.s.sh(self.commit("later"), self.repo, T0 + 200)
        self.assertEqual(self.s.subjects(), {self.repo: ["quiet"]})

    def test_amend_of_an_old_commit(self):
        self.s.sh(self.commit("old"), self.repo, T0 + 10)
        self.s.call(f"cd {self.repo} && git commit --amend -m amended", self.root,
                    T0 + 100)
        self.assertEqual(self.s.subjects(), {self.repo: ["amended"]})

    def test_rebase_keeps_the_match(self):
        self.s.sh("git checkout -q -b side", self.repo, T0)
        self.s.call(f"cd {self.repo} && {self.commit('feature')}", self.root, T0 + 100)
        self.s.sh(f"git checkout -q main 2>/dev/null || git checkout -q master; "
                  f"{self.commit('upstream')}", self.repo, T0 + 300)
        self.s.sh("git checkout -q side && git rebase -q @{-1}", self.repo, T0 + 400)
        found = self.s.subjects()[self.repo]
        self.assertIn("feature", found)
        self.assertNotIn("upstream", found)

    def test_removed_worktree(self):
        wt = os.path.join(self.root, "wt")
        self.s.call(f"git -C {self.repo} worktree add -q -b wt {wt} HEAD", self.root,
                    T0 + 100)
        self.s.call(f"cd {wt} && {self.commit('two')}", self.root, T0 + 110)
        self.s.sh(f"git merge -q --ff-only wt && git worktree remove {wt}", self.repo,
                  T0 + 120)
        self.assertEqual(self.s.subjects(), {self.repo: ["two"]})

    def test_one_command_commits_in_two_repos(self):
        other = os.path.join(self.root, "other")
        self.s.sh(f"git init -q {other}", self.root, T0)
        self.s.call(f"cd {self.repo} && {self.commit('alpha')}; "
                    f"cd {other} && {self.commit('beta')}", self.root, T0 + 100)
        self.assertEqual(self.s.subjects(), {self.repo: ["alpha"], other: ["beta"]})

    def test_quoted_config_value(self):
        self.s.call(f'git -C {self.repo} -c user.name="A B" commit --allow-empty '
                    f'-m spaced', self.root, T0 + 100)
        self.assertEqual(self.s.subjects(), {self.repo: ["spaced"]})

    def test_merge_commit(self):
        self.s.sh("git checkout -q -b feat", self.repo, T0)
        self.s.sh(self.commit("feat"), self.repo, T0 + 10)
        self.s.sh("git checkout -q @{-1}", self.repo, T0 + 20)
        self.s.sh(self.commit("main2"), self.repo, T0 + 30)
        self.s.call(f"cd {self.repo} && git merge --no-edit feat", self.root, T0 + 100)
        self.assertEqual(self.s.subjects(), {self.repo: ["Merge branch 'feat'"]})

    def test_shell_variable_in_path(self):
        os.environ["DS_TEST_REPO"] = self.repo
        self.addCleanup(os.environ.pop, "DS_TEST_REPO")
        self.s.call(f"cd $DS_TEST_REPO && {self.commit('var')}", self.root, T0 + 100)
        self.assertEqual(self.s.subjects(), {self.repo: ["var"]})

    def test_quiet_commit_takes_a_neighbour_too(self):
        """The documented -q limit: no subject, so a same-second commit counts."""
        self.s.call(f"cd {self.repo} && {self.commit('quiet', True)}", self.root, T0 + 100)
        self.s.sh(self.commit("neighbour"), self.repo, T0 + 101)
        self.assertEqual(self.s.subjects(), {self.repo: ["quiet", "neighbour"]})

    def test_untracked_non_ascii_name(self):
        for name in ("é.txt", "a b.txt"):
            with open(os.path.join(self.repo, name), "w") as f:
                f.write(f"in {name}\n")
        text, _ = ds.uncommitted_diff({self.repo})
        self.assertIn("+in é.txt", text)
        self.assertIn("+in a b.txt", text)

    def test_uncommitted_shows_untracked_content_and_empty_repo(self):
        empty = os.path.join(self.root, "empty")
        self.s.sh(f"git init -q {empty} && echo hello > {empty}/new.txt", self.root, T0)
        text, stat = ds.uncommitted_diff({f"{empty}/new.txt"})
        self.assertIn("+hello", text)
        self.assertEqual(len(stat), 1)


if __name__ == "__main__":
    unittest.main()
