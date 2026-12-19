#!/usr/bin/env python3
"""Tests for scripts/file_skill_notes.py on a sandbox task-router database."""
import json
import shutil
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL_TOOL = os.path.join(os.path.dirname(HERE), "scripts", "ishikari.py")
SCRIPT = os.path.join(os.path.dirname(HERE), "scripts", "file_skill_notes.py")
RETRO = os.path.join(os.path.dirname(HERE), "scripts", "ishikari-retro.js")
NOTE = "judge-ant - scored a missing spec id as pass - add a check for absent ids"
REWORDED = "judge-ant - scored a missing spec id as a pass - add a check for absent ids."
OTHER = "janitor-ant - deleted a used helper - run the tests before removing code"
# Runs a Workflow script in node: `export` dropped, the body in an async
# function, agent() a stub that gives back the reply.
NODE = r"""
const fs = require('fs')
const src = fs.readFileSync(process.argv[1], 'utf8').replace(/^export /m, '')
const args = JSON.parse(process.argv[2]), reply = JSON.parse(process.argv[3])
const agent = async () => reply, phase = () => {}
const run = new (async function () {}).constructor('args', 'agent', 'phase', src)
run(args, agent, phase).then(r => console.log(JSON.stringify(r)))
"""


class FileSkillNotes(unittest.TestCase):
    def setUp(self):
        base = os.path.expanduser("~/tmp")
        os.makedirs(base, exist_ok=True)
        self.dir = tempfile.mkdtemp(prefix="skill-notes-", dir=base)
        self.addCleanup(shutil.rmtree, self.dir)
        cfg = os.path.join(self.dir, "config.toml")
        with open(cfg, "w") as f:
            f.write(f'[databases.shared]\ndatabase = "{self.dir}/shared.db"\n')
        self.env = {**os.environ, "TASK_ROUTER_SANDBOX": "1", "TASK_ROUTER_CONFIG": cfg}
        # The override took: the sandbox config names only "shared", so a
        # database from the real config is refused before anything writes.
        r = subprocess.run(["task-router-2", "--db", "work", "list"], env=self.env, capture_output=True, text=True)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("one of shared", r.stderr)

    def run_it(self, notes, *args):
        r = subprocess.run([sys.executable, SCRIPT, "--repo", self.dir, "--run", "t1", *args],
                           input=json.dumps(notes), env=self.env, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout.splitlines()

    def ideas(self):
        r = subprocess.run(["task-router-2", "--db", "shared", "search", "judge"], env=self.env,
                           capture_output=True, text=True, check=True)
        return r.stdout.count("Id:")

    def test_new_then_repeat(self):
        notes = {"skillNotes": [{"note": NOTE, "from": ["judge-ant"]}]}
        out = self.run_it(notes)
        self.assertEqual(len(out), 1)
        self.assertTrue(out[0].startswith("filed ") and not out[0].startswith("filed ?"), out)
        self.assertEqual(self.run_it(notes), [f"skipped: {NOTE}"])
        self.assertEqual(self.ideas(), 1)

    def test_reworded_repeat_skipped_other_filed(self):
        self.run_it([{"note": NOTE}])
        out = self.run_it([{"note": REWORDED}, {"note": OTHER}])
        self.assertEqual(out[0], f"skipped: {REWORDED}")
        self.assertTrue(out[1].startswith("filed ") and out[1].endswith(OTHER), out)

    def test_end_to_end_from_retro(self):
        """The real retro script merges the ants' notes; its output is filed."""
        env = {"repo": self.dir, "state": self.dir, "run": "r1", "main": "main",
               "tool": SKILL_TOOL}
        notes = [{"who": "judge ant", "task": "t1", "note": NOTE},
                 {"who": "detective ant", "note": NOTE + "."}]
        digest = "a" * 40
        reply = {"written": True, "lines": 5, "before": digest, "after": digest,
                 "summary": "ok", "findings": [], "skillNote": OTHER}
        r = subprocess.run(["node", "-e", NODE, RETRO, json.dumps({"env": env, "outcome": "main moved",
                            "skillNotes": notes}), json.dumps(reply)], capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr)
        result = json.loads(r.stdout)
        self.assertEqual(result["stage"], "retro", result)
        self.assertEqual(len(result["skillNotes"]), 2)
        out = self.run_it(result)
        self.assertEqual([line.split()[0] for line in out], ["filed", "filed"])
        self.assertEqual([line.split()[0] for line in self.run_it(result)], ["skipped:", "skipped:"])

    def test_empty(self):
        self.assertEqual(self.run_it([]), [])
        self.assertEqual(self.run_it({"skillNotes": []}), [])
        self.assertFalse(os.path.exists(os.path.join(self.dir, "shared.db")) and self.ideas())

    def test_dry_run(self):
        self.assertEqual(self.run_it([{"note": NOTE}], "--dry-run"), [f"would file: {NOTE}"])
        self.assertEqual(self.ideas(), 0)

    def test_help(self):
        for flag in ("-h", "--help", "help"):
            r = subprocess.run([sys.executable, SCRIPT, flag], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0)
            self.assertIn("example", r.stdout)


if __name__ == "__main__":
    unittest.main()
