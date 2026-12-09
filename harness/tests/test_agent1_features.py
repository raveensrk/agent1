#!/usr/bin/env python3
"""Checks for scripts/agent1-features: the cell states and the help calls.

    timeout 60 python3 harness/tests/test_agent1_features.py

Uses made-up parts; the real harness homes are not read by the state checks.
"""
import importlib.machinery
import os
import subprocess
import unittest

HERE = os.path.dirname(os.path.realpath(__file__))
SCRIPT = os.path.join(HERE, "..", "..", "scripts", "agent1-features")
features = importlib.machinery.SourceFileLoader("features", SCRIPT).load_module()


class Judge(unittest.TestCase):
    def test_no_entry_is_missing(self):
        self.assertEqual(features.judge(None, {}, False)[0], "missing")

    def test_cant_and_not_wanted_keep_their_reason(self):
        self.assertEqual(features.judge({"cant": "no hook"}, {}, False), ("cant", ["no hook"]))
        self.assertEqual(features.judge({"not_wanted": "built in"}, {}, False)[0], "not_wanted")

    def test_installed_parts_work(self):
        state, notes = features.judge({"where": ["hook:Stop:x"]}, {"hook:Stop:x": True}, False)
        self.assertEqual(state, "working")
        self.assertIn("no self-test", notes)

    def test_a_part_not_found_or_not_installed_is_broken(self):
        self.assertEqual(features.judge({"where": ["a"]}, {}, False)[0], "broken")
        self.assertEqual(features.judge({"where": ["a"]}, {"a": False}, False)[0], "broken")

    def test_a_failing_self_test_is_broken(self):
        entry = {"where": ["a"], "test": "exit 3"}
        self.assertEqual(features.judge(entry, {"a": True}, True)[0], "broken")
        self.assertEqual(features.judge({"where": ["a"], "test": "true"}, {"a": True}, True)[0],
                         "working")


class Help(unittest.TestCase):
    def run_it(self, *args):
        return subprocess.run([SCRIPT, *args], capture_output=True, text=True, timeout=60)

    def test_help_calls_exit_0(self):
        for args in (["-h"], ["--help"], ["help"]):
            done = self.run_it(*args)
            self.assertEqual(done.returncode, 0, args)
            self.assertIn("agent1-features", done.stdout)

    def test_unknown_feature_is_an_error(self):
        done = self.run_it("--no-test", "no-such-feature")
        self.assertEqual(done.returncode, 1)
        self.assertIn("is not a feature", done.stderr)


if __name__ == "__main__":
    unittest.main()
