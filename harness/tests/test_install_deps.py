#!/usr/bin/env python3
"""Checks for install_lib.deps_step: install missing programs from a deps file.

    timeout 60 pytest -q harness/tests/test_install_deps.py

Fake brew, cargo, npm and go scripts on a sandbox PATH log their calls; the
real ones are never run. HOME is a throwaway folder under ~/tmp.
"""
from __future__ import annotations

import contextlib
import io
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.realpath(__file__))))
import install_lib  # noqa: E402

DEPS = """
[[dep]]
name = "alpha"
check = "alpha"
required = true
feature = "alpha feature"
macos = ["brew:alpha-pkg"]
ubuntu = ["apt:alpha-pkg"]

[[dep]]
name = "beta"
check = "beta"
required = false
feature = "beta feature"
macos = ["brew:beta", "cargo:--locked beta"]
ubuntu = ["cargo:--locked beta", "apt:beta"]

[[dep]]
name = "gamma"
check = "gamma"
required = false
feature = "gamma feature"
macos = ["note:built in"]
"""


class Deps(unittest.TestCase):
    def setUp(self):
        os.makedirs(os.path.expanduser("~/tmp"), exist_ok=True)
        tmp = tempfile.TemporaryDirectory(dir=os.path.expanduser("~/tmp"))
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.bin, self.log = self.root / "bin", self.root / "calls.log"
        self.bin.mkdir()
        (self.root / "deps.toml").write_text(DEPS)
        patch = mock.patch.dict(os.environ, {"PATH": str(self.bin), "HOME": str(self.root),
                                             "AGENT1_OS": "macos"})
        patch.start()
        self.addCleanup(patch.stop)

    def tool(self, name, code=0):
        path = self.bin / name
        path.write_text("#!/bin/sh\necho \"%s $*\" >> %s\nexit %d\n" % (name, self.log, code))
        path.chmod(0o755)

    def run_deps(self, apply):
        run, out = install_lib.Run(apply), io.StringIO()
        with contextlib.redirect_stdout(out):
            missing = install_lib.deps_step(run, str(self.root / "deps.toml"))
        calls = self.log.read_text().splitlines() if self.log.exists() else []
        return missing, out.getvalue(), calls

    def test_dry_run_lists_and_installs_nothing(self):
        self.tool("brew")
        missing, out, calls = self.run_deps(False)
        self.assertIn("install   alpha  via brew: brew install alpha-pkg", out)
        self.assertEqual(calls, [])
        self.assertEqual(missing, 1, "not installed yet")

    def test_apply_uses_the_first_way_and_reports_it(self):
        self.tool("brew")
        missing, out, calls = self.run_deps(True)
        self.assertEqual(calls, ["brew install alpha-pkg", "brew install beta"])
        self.assertIn("via brew", out)
        self.assertEqual(missing, 0)

    def test_falls_back_to_the_second_way(self):
        self.tool("cargo")
        _, out, calls = self.run_deps(True)
        self.assertEqual(calls, ["cargo install --locked beta"])
        self.assertIn("install   beta  via cargo", out)

    def test_apt_is_printed_as_one_sudo_line_and_not_run(self):
        os.environ["AGENT1_OS"] = "ubuntu"
        self.tool("apt-get")
        missing, out, calls = self.run_deps(True)
        self.assertEqual(calls, [])
        self.assertEqual(out.count("sudo apt install -y alpha-pkg beta"), 1)
        self.assertEqual(missing, 1)
        self.assertNotIn("gamma", out, "no ubuntu key: skipped")

    def test_optional_failure_warns_and_does_not_count(self):
        self.tool("brew", code=1)
        (self.bin / "alpha").write_text("")
        (self.bin / "alpha").chmod(0o755)
        missing, out, _ = self.run_deps(True)
        self.assertIn("skip      beta  brew install beta failed", out)
        self.assertEqual(missing, 0)

    def test_required_failure_counts(self):
        self.tool("brew", code=1)
        missing, out, _ = self.run_deps(True)
        self.assertIn("conflict  alpha", out)
        self.assertEqual(missing, 1)

    def test_install_outside_path_warns_with_the_export_line(self):
        self.tool("cargo")
        with mock.patch.dict(os.environ, {"CARGO_HOME": str(self.root / "cargo")}):
            _, out, calls = self.run_deps(True)
        self.assertEqual(calls, ["cargo install --locked beta"])
        folder = self.root / "cargo" / "bin"
        self.assertIn("warn      beta  installed in %s, which is not on PATH" % folder, out)
        self.assertIn('export PATH="%s:$PATH"' % folder, out)

    def test_no_way_reports_the_ways(self):
        missing, out, _ = self.run_deps(False)
        self.assertIn("missing   alpha  alpha feature; no install way found: brew:alpha-pkg", out)
        self.assertIn("missing   gamma  gamma feature; built in", out)
        self.assertEqual(missing, 1)


if __name__ == "__main__":
    unittest.main()
