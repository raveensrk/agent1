#!/usr/bin/env python3
"""Checks for scripts/serve_dir.

    timeout 60 python3 harness/tests/test_serve_dir.py
"""
import os
import socket
import subprocess
import sys
import tempfile
import unittest
import urllib.request
from pathlib import Path

SCRIPT = str(Path(__file__).resolve().parents[2] / "scripts" / "serve_dir")
FETCH = [sys.executable, "-c", "import os, urllib.request as u;"
         "print(u.urlopen(os.environ['URL'] + '/a.txt', timeout=5).read().decode())"]


class ServeDir(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = tmp.name
        Path(self.dir, "a.txt").write_text("tea")

    def run_it(self, *args):
        return subprocess.run([SCRIPT, *args], capture_output=True, text=True, timeout=20)

    def test_command_gets_the_url_and_the_log_is_written(self):
        log = os.path.join(self.dir, "log")
        done = self.run_it("--log", log, self.dir, *FETCH)
        self.assertEqual((done.returncode, done.stdout.strip()), (0, "tea"), done.stderr)
        self.assertIn("GET /a.txt", Path(log).read_text())

    def test_command_exit_code_is_kept(self):
        self.assertEqual(self.run_it(self.dir, "sh", "-c", "exit 7").returncode, 7)

    def test_taken_port_is_an_error_and_the_command_never_runs(self):
        with socket.socket() as other:
            other.bind(("127.0.0.1", 0))
            other.listen()
            done = self.run_it("--port", str(other.getsockname()[1]), self.dir, "echo", "ran")
        self.assertEqual((done.returncode, done.stdout), (1, ""))
        self.assertIn("serve_dir: port", done.stderr)

    def test_missing_folder_and_missing_command(self):
        for args in (["/no/such"], [self.dir, "no-such-program"], []):
            with self.subTest(args=args):
                done = self.run_it(*args)
                self.assertEqual(done.returncode, 1)
                self.assertTrue(done.stderr.startswith("serve_dir: "), done.stderr)

    def test_without_a_command_it_serves_until_stopped(self):
        with subprocess.Popen([SCRIPT, self.dir], stdout=subprocess.PIPE, text=True) as server:
            url = server.stdout.readline().strip()
            self.assertEqual(urllib.request.urlopen(url + "/a.txt", timeout=5).read(), b"tea")
            server.terminate()
            self.assertEqual(server.wait(timeout=5), 143)


if __name__ == "__main__":
    unittest.main()
