#!/usr/bin/env python3
"""Checks for scripts/browse, with a stand-in for playwright-cli.

    timeout 60 python3 skills/browser-pilot/tests/test_browse.py
"""
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = str(Path(__file__).resolve().parents[1] / "scripts" / "browse")
FAKE = '#!/bin/sh\n[ "$1" = list ] && printf "%b" "$FAKE_LIST" && exit\necho "$PW_FX_CARD|$*"\ncat "$PW_FX_CARD" 2>/dev/null > "$HOME/during"\nexit ${FAKE_EXIT:-0}\n'
WHY = "Adding one tea, to check the cart"


class Browse(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        fake = self.home / "playwright-cli"
        fake.write_text(FAKE)
        fake.chmod(0o755)
        self.env = {**os.environ, "HOME": tmp.name, "PW_FX_MS": "0",
                    "PATH": "%s:%s" % (tmp.name, os.environ["PATH"])}
        self.path = self.home / ".cache/agent1/browser-pilot/shop.json"

    def run_it(self, *args, **env):
        return subprocess.run([SCRIPT, *args], env={**self.env, **env}, capture_output=True, text=True, timeout=20)

    def card(self):
        return json.loads(self.path.read_text())

    def test_card_is_there_during_the_action_and_done_after(self):
        done = self.run_it("-s=shop", "-w", WHY, "click", "e1", "--modifiers", "Shift")
        self.assertEqual(done.stdout.strip(), "%s|-s=shop click e1 --modifiers Shift" % self.path)
        during = json.loads((self.home / "during").read_text())
        self.assertEqual((during["why"], during["action"], during["done"]), (WHY, "Click", False))
        self.assertTrue(self.card()["done"])

    def test_result_alone_keeps_the_reason(self):
        self.run_it("-s", "shop", "-w", WHY, "click", "e1")
        self.run_it("-s", "shop", "-w", "Reading the cart to count the teas", "find", "Cart")
        self.assertEqual(self.card()["action"], "Search the page")
        done = self.run_it("-s", "shop", "-r", "✅ One tea")
        self.assertEqual((done.returncode, done.stdout), (0, ""))
        self.assertEqual((self.card()["result"], self.card()["why"]), ("✅ One tea", "Reading the cart to count the teas"))

    def test_reason_with_no_command_says_what_it_waits_for(self):
        self.assertEqual(self.run_it("-s", "shop", "-w", "Stopped before Pay: say yes").stdout, "")
        self.assertEqual((self.card()["why"], self.card()["action"]), ("⏳ Stopped before Pay: say yes", ""))

    def test_no_reason_no_action(self):
        for args, word in ((["click", "e1"], "say why"), (["-w", "Run a script", "eval", "1"], "too short"),
                           ([], "nothing to do")):
            with self.subTest(args=args):
                done = self.run_it("-s", "shop", *args)
                self.assertEqual((done.returncode, done.stdout), (1, ""))
                self.assertIn(word, done.stderr)
        self.assertFalse(self.path.exists())
        self.assertEqual(self.run_it("-s", "../x", "close").returncode, 1)

    def test_the_card_stays_on_in_the_users_chrome(self):
        mine = "- shop:\\n  - status: open\\n  - browser-type: chrome (attached)\\n- test:\\n  - browser-type: chrome\\n"
        done = self.run_it("-s", "shop", "-w", WHY, "click", "e1", FAKE_LIST=mine)
        self.assertEqual((done.returncode, done.stdout), (1, ""))
        self.assertIn("unset PW_FX_MS", done.stderr)
        self.assertEqual(self.run_it("-s", "test", "-w", WHY, "click", "e1", FAKE_LIST=mine).returncode, 0)
        self.assertEqual(self.run_it("-s", "shop", "-w", WHY, "click", "e1", FAKE_LIST=mine, PW_FX_MS="").returncode, 0)
        self.assertEqual(self.run_it("-s", "new", "-w", "Connecting to the Chrome of the user", "attach").returncode, 1)

    def test_exit_code_is_kept_and_close_removes_the_card(self):
        self.assertEqual(self.run_it("-s", "shop", "-w", WHY, "click", "e1", FAKE_EXIT="3").returncode, 3)
        self.assertEqual(self.run_it("-s", "shop", "close").returncode, 0)
        self.assertFalse(self.path.exists())


if __name__ == "__main__":
    unittest.main()
