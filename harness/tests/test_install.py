#!/usr/bin/env python3
"""Checks for install.py: every harness file comes from this repo.

    timeout 120 python3 harness/tests/test_install.py

Every case runs against a throwaway home; the real one is never written.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "harness"))
sys.path.insert(0, str(REPO / "harness" / "tests"))
sys.path.insert(0, str(REPO))
import install  # noqa: E402
import install_lib  # noqa: E402
from test_install_lib import FAKE_CLAUDE  # noqa: E402

STARTUP = "## Startup reading (mandatory, before the first reply)"


class Pure(unittest.TestCase):
    def test_dict_merges_key_by_key_and_keeps_runtime_keys(self):
        live = {"runtime": 1, "nested": {"a": 1, "b": 2}}
        self.assertEqual(install_lib.merge(live, {"nested": {"b": 3}}),
                         {"runtime": 1, "nested": {"a": 1, "b": 3}})

    def test_list_gains_missing_items_only(self):
        self.assertEqual(install_lib.merge({"p": ["a", "x"]}, {"p": ["a", "b"]}),
                         {"p": ["a", "x", "b"]})

    def test_scrub_drops_items_naming_a_retired_path(self):
        live = {"packages": ["~/dot/config/pi", "npm:x"],
                "hooks": {"Pre": [{"command": "~/dot/config/claude/q.sh"}, {"command": "keep"}]}}
        self.assertEqual(install_lib.scrub(live, ["~/dot/config/"]),
                         {"packages": ["npm:x"], "hooks": {"Pre": [{"command": "keep"}]}})

    def test_include_line_is_replaced_by_the_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "part.md").write_text("## Part\n")
            Path(tmp, "main.md").write_text("# T\n\n<!-- include: part.md -->\n\nend\n")
            self.assertEqual(install_lib.render(os.path.join(tmp, "main.md")),
                             b"# T\n\n## Part\n\nend\n")


class Installer(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(os.path.realpath(tmp.name))
        for folder in (".pi/agent", ".claude", ".Trash", ".local/bin"):
            (self.home / folder).mkdir(parents=True)
        # Skills someone else installed are left alone: no network fetch.
        for folder in (".agents/skills/typesafe-ai", ".claude/skills/typesafe-ai"):
            (self.home / folder).mkdir(parents=True)
        # Binaries newer than their source: no build. Real builds took the
        # suite from 3 s to 78 s; test_install_lib.py checks the build step.
        later = time.time() + 3600
        for _src, dest in install.BUILDS:
            binary = self.home / dest.replace("~/", "", 1)
            binary.write_text("")
            os.utime(binary, (later, later))
        cli = self.home / "claude"
        cli.write_text(FAKE_CLAUDE)
        cli.chmod(0o755)
        self.env = {**os.environ, "HOME": str(self.home), "CLAUDE_BIN": str(cli),
                    "AGENT1_NO_PI_PATCH": "1", "AGENT1_NO_DEPS": "1"}

    def run_script(self, name, *args):
        return subprocess.run([sys.executable, str(REPO / name), *args], env=self.env,
                              capture_output=True, text=True, timeout=60)

    def test_dry_run_writes_nothing(self):
        done = self.run_script("install.py")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertFalse((self.home / ".claude" / "CLAUDE.md").exists())
        self.assertFalse((self.home / ".pi" / "agent" / "settings.json").exists())

    def test_apply_writes_every_harness_file_then_no_drift(self):
        live = self.home / ".pi" / "agent" / "settings.json"
        live.write_text(json.dumps({"lastChangelogVersion": "9.9.9",
                                    "packages": ["~/dot/config/pi", "npm:mine"]}))
        done = self.run_script("install.py", "--apply")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)

        settings = json.loads(live.read_text())
        self.assertEqual(settings["lastChangelogVersion"], "9.9.9", "runtime key kept")
        self.assertIn("npm:mine", settings["packages"])
        self.assertNotIn("~/dot/config/pi", settings["packages"], "retired entry dropped")
        claude = (self.home / ".claude" / "CLAUDE.md").read_text()
        self.assertIn(STARTUP, claude)
        self.assertNotIn("<!-- include:", claude)
        self.assertEqual((self.home / ".pi" / "agent" / "AGENTS.md").read_text(), claude)
        home = (self.home / "AGENTS.md").read_text()
        self.assertNotIn(STARTUP, home, "~/AGENTS.md only points at the global file")
        self.assertIn("@~/.claude/CLAUDE.md", home)
        self.assertFalse((self.home / ".agents" / ".claude-plugin").exists(),
                         "Claude Code reads ~/.claude/skills only")
        links = [p for p in self.home.rglob("*")
                 if p.is_symlink() and ".Trash" not in p.parts]
        self.assertEqual(links, [], "the installer never makes a symlink")

        again = self.run_script("install.py", "--check")
        self.assertEqual(again.returncode, 0, again.stdout + again.stderr)

    def test_help_writes_nothing(self):
        for arg in ("-h", "--help"):
            with self.subTest(arg=arg):
                done = self.run_script("install.py", arg)
                self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
                self.assertNotIn("dry run:", done.stdout)

    def test_uninstall_trashes_unedited_copies_and_keeps_edited_ones(self):
        self.assertEqual(self.run_script("install.py", "--apply").returncode, 0)
        claude_md = self.home / ".claude" / "CLAUDE.md"
        home_md = self.home / "AGENTS.md"
        home_md.write_text(home_md.read_text() + "\nmy edit\n")
        done = self.run_script("uninstall.py", "--apply")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertFalse(claude_md.exists())
        self.assertTrue(home_md.exists(), "an edited copy stays")
        self.assertTrue((self.home / ".pi" / "agent" / "settings.json").is_file(),
                        "merged keys stay")

    def test_missing_harness_is_skipped(self):
        (self.home / ".claude" / "skills" / "typesafe-ai").rmdir()
        (self.home / ".claude" / "skills").rmdir()
        (self.home / ".claude").rmdir()
        done = self.run_script("install.py", "--apply")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertFalse((self.home / ".claude").exists())

    def deps_path(self, brew_code):
        """A sandbox PATH: the required programs, plus a fake brew that fails
        with BREW_CODE. The deps step runs; the real brew never does."""
        import shutil
        self.env.pop("AGENT1_NO_DEPS")
        self.env["AGENT1_OS"] = "macos"
        fake = self.home / "fakebin"
        fake.mkdir()
        for name in ("python3", "node", "git", "rg"):
            (fake / name).write_text('#!/bin/sh\nexec "%s" "$@"\n' % shutil.which(name))
        (fake / "brew").write_text("#!/bin/sh\necho \"$*\" >> %s/brew.log\nexit %d\n"
                                   % (self.home, brew_code))
        for path in fake.iterdir():
            path.chmod(0o755)
        self.env["PATH"] = "%s:/usr/bin:/bin" % fake
        return fake

    def test_check_passes_with_optional_programs_missing(self):
        self.deps_path(1)
        done = self.run_script("install.py", "--check")
        self.assertIn("install   pytest  via brew", done.stdout)
        self.assertNotIn("conflict", done.stdout)
        self.assertFalse((self.home / "brew.log").exists(), "--check installs nothing")

    def test_missing_required_program_fails_check(self):
        (self.deps_path(0) / "rg").unlink()
        done = self.run_script("install.py", "--check")
        self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
        self.assertIn("install   ripgrep  via brew: brew install ripgrep", done.stdout)
        self.assertIn("1 required program(s) missing", done.stdout)

    def test_optional_install_failure_keeps_apply_going(self):
        self.deps_path(1)
        done = self.run_script("install.py", "--apply")
        self.assertIn("skip      pytest  brew install pytest failed", done.stdout)
        self.assertTrue((self.home / ".claude" / "CLAUDE.md").exists(), "the rest still ran")
        again = self.run_script("install.py", "--check")
        self.assertEqual(again.returncode, 0, "optional programs only warn: " + again.stdout)

if __name__ == "__main__":
    unittest.main()
