#!/usr/bin/env python3
"""Checks for scripts/agent1-features: the cell states and the help calls.

    timeout 60 python3 harness/tests/test_agent1_features.py

Uses made-up parts; the real harness homes are not read by the state checks.
"""
import importlib.machinery
import importlib.util
import os
import json
import subprocess
import tempfile
import unittest

HERE = os.path.dirname(os.path.realpath(__file__))
SCRIPT = os.path.join(HERE, "..", "..", "scripts", "agent1-features")
loader = importlib.machinery.SourceFileLoader("features", SCRIPT)
features = importlib.util.module_from_spec(importlib.util.spec_from_loader("features", loader))
loader.exec_module(features)


def make_repo(root, skills, claude=True, codex=True):
    """A made-up repo giving SKILLS to the harnesses asked for."""
    os.makedirs(os.path.join(root, ".claude-plugin"))
    os.makedirs(os.path.join(root, ".agents", "plugins"))
    for name in skills:
        os.makedirs(os.path.join(root, "skills", name))
        open(os.path.join(root, "skills", name, "SKILL.md"), "w").close()
    def write(path, data):
        with open(os.path.join(root, path), "w") as f:
            json.dump(data, f)
    if claude:
        write(".claude-plugin/marketplace.json", {"plugins": [{"name": "p", "source": "./"}]})
    write("package.json", {"pi": {"skills": ["skills"]}})
    if codex:
        os.makedirs(os.path.join(root, "skills", ".codex-plugin"))
        write(".agents/plugins/marketplace.json",
              {"plugins": [{"name": "p", "source": {"source": "local", "path": "./skills"}}]})
        write("skills/.codex-plugin/plugin.json", {"skills": "./"})


class PiExtensions(unittest.TestCase):
    def test_a_helper_with_no_entry_point_is_left_out_of_pi(self):
        """pi does not start when one file it loads has no `export default`."""
        root = os.path.join(HERE, "..", "..")
        with open(os.path.join(root, "package.json")) as f:
            left_out = {e[1:] for e in json.load(f)["pi"]["extensions"] if e.startswith("!")}
        for name in sorted(os.listdir(os.path.join(root, "harness", "extensions"))):
            path = "harness/extensions/" + name
            if name.endswith(".ts"):
                with open(os.path.join(root, path)) as f:
                    if "export default" not in f.read():
                        self.assertIn(path, left_out, "add \"!%s\" to pi.extensions in package.json" % path)


class Compare(unittest.TestCase):
    def test_rows_show_what_each_repo_gives(self):
        with tempfile.TemporaryDirectory() as tmp:
            one, two = os.path.join(tmp, "one"), os.path.join(tmp, "two")
            make_repo(one, ["alpha", "shared"])
            make_repo(two, ["shared"], codex=False)
            rows, same = features.compare([one, two], False)
            byname = {r["thing"]: r for r in rows}
            self.assertEqual(same, 0)
            self.assertEqual(byname["skill:alpha"][one], {"claude": True, "pi": True, "codex": True})
            self.assertEqual(byname["skill:shared"][two], {"claude": True, "pi": True, "codex": False})
            self.assertEqual(byname["skill:shared"]["clash"], ["claude", "pi"])

    def test_same_rows_hide_unless_all(self):
        with tempfile.TemporaryDirectory() as tmp:
            one, two = os.path.join(tmp, "one"), os.path.join(tmp, "two")
            make_repo(one, [])
            make_repo(two, [])
            os.makedirs(os.path.join(one, "commands"))
            open(os.path.join(one, "commands", "go.md"), "w").close()
            rows, _ = features.compare([one, two], False)
            self.assertEqual([r["thing"] for r in rows], ["command:go"])

    def test_codex_hooks_from_the_repo_dot_codex_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            one, two = os.path.join(tmp, "one"), os.path.join(tmp, "two")
            make_repo(one, [])
            make_repo(two, [])
            os.makedirs(os.path.join(two, ".codex"))
            with open(os.path.join(two, ".codex", "hooks.json"), "w") as f:
                json.dump({"hooks": {"Stop": [{"hooks": [{"command": "/demo/bin/check-x"}]}]}}, f)
            rows, _ = features.compare([one, two], False)
            self.assertEqual(rows[0]["thing"], "hook:Stop:check-x")
            self.assertTrue(rows[0][two]["codex"])

    def test_an_unknown_repo_is_an_error(self):
        with self.assertRaises(SystemExit):
            features.resolve_repo("no-such-repo-demo")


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
