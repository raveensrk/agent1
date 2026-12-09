#!/usr/bin/env python3
"""Checks for install_lib: register a repo with pi and Claude Code, no symlinks.

    python3 harness/tests/test_install_lib.py
    pytest harness/tests/test_install_lib.py

Every case runs against a throwaway home directory; the real one is never read.
"""
from __future__ import annotations

import contextlib
import io
import json
import os
import sys
import tempfile
import unittest

HARNESS = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))

# A stand-in for the claude CLI: logs each call and updates the registry files
# the real one keeps, so a second run reads the state the first one left.
FAKE_CLAUDE = r"""#!/usr/bin/env python3
import json, os, sys
plugins = os.path.join(os.environ["HOME"], ".claude", "plugins")
known_path = os.path.join(plugins, "known_marketplaces.json")
installed_path = os.path.join(plugins, "installed_plugins.json")
settings_path = os.path.join(os.environ["HOME"], ".claude", "settings.json")
def load(path, empty):
    try:
        return json.load(open(path))
    except FileNotFoundError:
        return empty
os.makedirs(plugins, exist_ok=True)
known, installed = load(known_path, {}), load(installed_path, {"plugins": {}})
settings = load(settings_path, {})
args = sys.argv[1:]
open(os.path.join(plugins, "calls.log"), "a").write(" ".join(args) + "\n")
if args[:3] == ["plugin", "marketplace", "add"]:
    name = json.load(open(os.path.join(args[3], ".claude-plugin", "marketplace.json")))["name"]
    known[name] = {"source": {"source": "directory", "path": args[3]}}
if args[:3] == ["plugin", "marketplace", "remove"]:
    known.pop(args[3], None)
if args[:2] == ["plugin", "install"]:
    installed["plugins"][args[2]] = [{"scope": "user"}]
    settings.setdefault("enabledPlugins", {})[args[2]] = True
if args[:2] == ["plugin", "uninstall"]:
    installed["plugins"].pop(args[2], None)
    settings.get("enabledPlugins", {}).pop(args[2], None)
json.dump(known, open(known_path, "w"))
json.dump(installed, open(installed_path, "w"))
json.dump(settings, open(settings_path, "w"))
"""
# A stand-in for the codex CLI: keeps config.toml and the plugin cache the way
# codex-cli 0.173.0 does, so a second run reads what the first one left.
FAKE_CODEX = r"""#!/usr/bin/env python3
import json, os, shutil, sys
home = os.path.join(os.environ["HOME"], ".codex")
config = os.path.join(home, "config.toml")
state_path = os.path.join(home, "state.json")
state = json.load(open(state_path)) if os.path.exists(state_path) else {"m": {}, "p": []}
args = sys.argv[1:]
open(os.path.join(home, "calls.log"), "a").write(" ".join(args) + "\n")
if args[:3] == ["plugin", "marketplace", "add"]:
    name = json.load(open(os.path.join(args[3], ".agents", "plugins", "marketplace.json")))["name"]
    state["m"][name] = args[3]
if args[:3] == ["plugin", "marketplace", "remove"]:
    state["m"].pop(args[3], None)
if args[:2] == ["plugin", "add"]:
    plugin, market = args[2].split("@")
    cache = os.path.join(home, "plugins", "cache", market, plugin, "0.1.0")
    shutil.rmtree(cache, ignore_errors=True)
    shutil.copytree(state["m"][market], cache)
    if args[2] not in state["p"]:
        state["p"].append(args[2])
if args[:2] == ["plugin", "remove"]:
    state["p"].remove(args[2])
json.dump(state, open(state_path, "w"))
with open(config, "w") as out:
    for name, path in state["m"].items():
        out.write('[marketplaces.%s]\nsource = "%s"\n' % (name, path))
    for plugin in state["p"]:
        out.write('[plugins."%s"]\nenabled = true\n' % plugin)
"""
sys.path.insert(0, HARNESS)
import install_lib  # noqa: E402


class InstallLib(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        home = os.path.realpath(self.tmp.name)
        self.home = home

        # A fake home with pi and Claude installed, plus a repo that ships both.
        os.makedirs(os.path.join(home, ".pi", "agent"))
        os.makedirs(os.path.join(home, ".claude"))
        os.makedirs(os.path.join(home, ".Trash"))
        self.repo = os.path.join(home, "repos", "demo")
        os.makedirs(os.path.join(self.repo, ".claude-plugin"))
        self.dump(os.path.join(self.repo, "package.json"), {"pi": {"skills": ["skills"]}})
        self.dump(os.path.join(self.repo, ".claude-plugin", "marketplace.json"),
                  {"name": "demo-market", "plugins": [{"name": "demo", "source": "./"}]})
        self.pi = os.path.join(home, ".pi", "agent", "settings.json")
        self.claude = os.path.join(home, ".claude", "settings.json")
        self.dump(self.pi, {"theme": "dark", "packages": ["npm:other"]})
        self.dump(self.claude, {"model": "opus"})

        self.cli = os.path.join(home, "claude")
        with open(self.cli, "w") as handle:
            handle.write(FAKE_CLAUDE)
        os.chmod(self.cli, 0o755)
        self.log = os.path.join(home, ".claude", "plugins", "calls.log")

        self.saved = {k: getattr(install_lib, k) for k in (
            "HOME", "TRASH", "PI_HOME", "PI_SETTINGS", "CLAUDE_HOME",
            "CLAUDE_SETTINGS", "CLAUDE_KNOWN", "CLAUDE_INSTALLED", "CODEX_HOME",
            "CODEX_HOOKS", "CODEX_CONFIG", "CODEX_CACHE", "BUILD_CACHE")}
        self.saved_env = {k: os.environ.get(k) for k in ("HOME", "CLAUDE_BIN", "CODEX_BIN")}
        install_lib.HOME = home
        install_lib.TRASH = os.path.join(home, ".Trash")
        install_lib.PI_HOME = os.path.join(home, ".pi")
        install_lib.PI_SETTINGS = self.pi
        install_lib.CLAUDE_HOME = os.path.join(home, ".claude")
        install_lib.CLAUDE_SETTINGS = self.claude
        install_lib.CLAUDE_KNOWN = os.path.join(home, ".claude", "plugins", "known_marketplaces.json")
        install_lib.CLAUDE_INSTALLED = os.path.join(home, ".claude", "plugins", "installed_plugins.json")
        install_lib.CODEX_HOME = os.path.join(home, ".codex")
        install_lib.CODEX_HOOKS = os.path.join(home, ".codex", "hooks.json")
        install_lib.CODEX_CONFIG = os.path.join(home, ".codex", "config.toml")
        install_lib.CODEX_CACHE = os.path.join(home, ".codex", "plugins", "cache")
        install_lib.BUILD_CACHE = os.path.join(home, ".cache", "agent1", "build")
        os.environ["HOME"] = home  # LEGACY_DIRS expand ~
        os.environ["CLAUDE_BIN"] = self.cli

    def tearDown(self):
        for key, value in self.saved.items():
            setattr(install_lib, key, value)
        for key, value in self.saved_env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        self.tmp.cleanup()

    @staticmethod
    def dump(path, data):
        with open(path, "w") as handle:
            json.dump(data, handle)

    @staticmethod
    def read(path):
        with open(path) as handle:
            return json.load(handle)

    def calls(self):
        try:
            with open(self.log) as handle:
                return handle.read().splitlines()
        except FileNotFoundError:
            return []

    def run_main(self, *args):
        with contextlib.redirect_stdout(io.StringIO()) as out:
            code = install_lib.main(self.repo, list(args))
        return code, out.getvalue()

    def test_dry_run_writes_nothing(self):
        code, out = self.run_main()
        self.assertEqual(code, 0)
        self.assertEqual(self.read(self.pi)["packages"], ["npm:other"])
        self.assertIn("update", out)
        self.assertIn("run       claude plugin install demo@demo-market", out)
        self.assertEqual(self.calls(), [])

    def test_apply_registers_and_keeps_other_keys(self):
        self.run_main("--apply")
        pi = self.read(self.pi)
        self.assertEqual(pi["packages"], ["npm:other", "~/repos/demo"])
        self.assertEqual(pi["theme"], "dark")
        self.assertEqual(self.calls(), [
            "plugin marketplace add %s" % self.repo,
            "plugin install demo@demo-market --scope user",
        ])

    def test_check_is_drift(self):
        self.assertEqual(self.run_main("--check")[0], 1)
        self.run_main("--apply")
        self.assertEqual(self.run_main("--check")[0], 0)

    def test_uninstall_reverses(self):
        self.run_main("--apply")
        self.run_main("--uninstall", "--apply")
        self.assertEqual(self.read(self.pi)["packages"], ["npm:other"])
        self.assertEqual(self.calls()[2:], [
            "plugin uninstall demo@demo-market --scope user",
            "plugin marketplace remove demo-market",
        ])

    def test_symlinked_settings_is_a_conflict(self):
        real = os.path.join(self.home, "real.json")
        os.rename(self.pi, real)
        os.symlink(real, self.pi)
        code, out = self.run_main("--apply")
        self.assertEqual(code, 1)
        self.assertIn("conflict", out)
        self.assertEqual(self.read(real)["packages"], ["npm:other"])

    def test_legacy_links_go_to_trash(self):
        skills = os.path.join(self.home, ".agents", "skills")
        os.makedirs(skills)
        os.makedirs(os.path.join(self.repo, "skills", "one"))
        os.symlink(os.path.join(self.repo, "skills", "one"), os.path.join(skills, "one"))
        os.makedirs(os.path.join(skills, "mine"))  # a real dir is never touched
        self.run_main("--apply")
        self.assertEqual(os.listdir(skills), ["mine"])
        self.assertTrue(os.path.islink(os.path.join(self.home, ".Trash", "one")))

    def test_codex_plugin_added_refreshed_and_removed(self):
        os.makedirs(os.path.join(self.home, ".codex"))
        cli = os.path.join(self.home, "codex")
        with open(cli, "w") as handle:
            handle.write(FAKE_CODEX)
        os.chmod(cli, 0o755)
        os.environ["CODEX_BIN"] = cli
        os.makedirs(os.path.join(self.repo, ".agents", "plugins"))
        os.makedirs(os.path.join(self.repo, ".codex-plugin"))
        os.makedirs(os.path.join(self.repo, "skills", "hi"))
        self.dump(os.path.join(self.repo, ".agents", "plugins", "marketplace.json"),
                  {"name": "demo-market", "plugins": [
                      {"name": "demo", "source": {"source": "local", "path": "./"}}]})
        self.dump(os.path.join(self.repo, ".codex-plugin", "plugin.json"),
                  {"name": "demo", "version": "0.1.0", "skills": "./skills/"})
        skill = os.path.join(self.repo, "skills", "hi", "SKILL.md")
        with open(skill, "w") as handle:
            handle.write("hi\n")
        log = os.path.join(self.home, ".codex", "calls.log")

        def calls():
            if not os.path.exists(log):
                return []
            with open(log) as handle:
                return handle.read().splitlines()

        self.assertEqual(self.run_main("--apply")[0], 0)
        self.assertEqual(calls(), ["plugin marketplace add " + self.repo,
                                   "plugin add demo@demo-market"])
        self.assertEqual(self.run_main("--check")[0], 0)

        with open(skill, "a") as handle:
            handle.write("more\n")
        self.assertEqual(self.run_main("--check")[0], 1)
        self.run_main("--apply")
        self.assertEqual(calls()[-1], "plugin add demo@demo-market")
        self.assertEqual(self.run_main("--check")[0], 0)

        self.run_main("--uninstall", "--apply")
        self.assertEqual(calls()[-2:], ["plugin remove demo@demo-market",
                                        "plugin marketplace remove demo-market"])

    def test_versions_that_differ_stop_the_install(self):
        self.dump(os.path.join(self.repo, "package.json"),
                  {"version": "0.2.0", "pi": {"skills": ["skills"]}})
        os.makedirs(os.path.join(self.repo, ".codex-plugin"))
        self.dump(os.path.join(self.repo, ".codex-plugin", "plugin.json"), {"version": "0.1.0"})
        code, out = self.run_main("--apply")
        self.assertEqual(code, 1)
        self.assertIn("versions differ", out)
        self.assertIn("0.1.0", out)
        self.assertEqual(self.calls(), [])
        self.assertEqual(self.read(self.pi)["packages"], ["npm:other"])

    def test_missing_harness_is_skipped(self):
        install_lib.CLAUDE_HOME = os.path.join(self.home, "absent")
        code, out = self.run_main("--apply")
        self.assertEqual(code, 0)
        self.assertIn("claude not installed", out)
        self.assertEqual(self.calls(), [])

    def test_missing_cli_is_a_conflict_with_the_install_command(self):
        os.environ["CLAUDE_BIN"] = ""
        os.environ["PATH"], path = "/nonexistent", os.environ["PATH"]
        try:
            code, out = self.run_main("--apply")
        finally:
            os.environ["PATH"] = path
        self.assertEqual(code, 1)
        self.assertIn(install_lib.CLAUDE_INSTALL, out)

    SKILL = {"name": "demo-skill", "repo": "someone/skills", "commit": "abc123",
             "path": "skills/demo-skill", "files": ["SKILL.md"]}

    def run_skill(self, *args, commit="abc123"):
        fetched = []
        saved, install_lib.fetch = install_lib.fetch, lambda url: fetched.append(url) or b"guide\n"
        try:
            with contextlib.redirect_stdout(io.StringIO()) as out:
                code = install_lib.main(self.repo, list(args), skills=[dict(self.SKILL, commit=commit)])
        finally:
            install_lib.fetch = saved
        return code, out.getvalue(), fetched

    def test_skill_is_copied_once_updated_and_removed(self):
        os.makedirs(os.path.join(self.home, ".agents"))
        copies = [os.path.join(self.home, d, "skills", "demo-skill", "SKILL.md")
                  for d in (".agents", ".claude")]
        _, out, fetched = self.run_skill()
        self.assertIn("install", out)
        self.assertEqual(fetched, [])
        self.assertFalse(os.path.exists(copies[0]))

        _, _, fetched = self.run_skill("--apply")
        self.assertEqual(fetched, [
            "https://raw.githubusercontent.com/someone/skills/abc123/skills/demo-skill/SKILL.md"] * 2)
        for copy in copies:
            self.assertFalse(os.path.islink(os.path.dirname(copy)))
            with open(copy) as handle:
                self.assertEqual(handle.read(), "guide\n")
        self.assertEqual(self.run_skill("--apply")[2], [])

        self.assertIn("update ", self.run_skill(commit="def456")[1])
        self.assertEqual(len(self.run_skill("--apply", commit="def456")[2]), 2)

        self.run_skill("--uninstall", "--apply")
        self.assertFalse(os.path.exists(copies[0]))
        self.assertFalse(os.path.exists(copies[1]))

    def test_skill_someone_else_installed_is_left_alone(self):
        theirs = os.path.join(self.home, ".claude", "skills", "demo-skill")
        os.makedirs(theirs)
        _, out, fetched = self.run_skill("--apply")
        self.assertIn("left alone", out)
        self.assertEqual(fetched, [])
        self.run_skill("--uninstall", "--apply")
        self.assertTrue(os.path.isdir(theirs))

    def test_swift_package_is_built_once(self):
        # A stand-in for swift: writes the product where `swift build` would.
        tool = os.path.join(self.repo, "tool")
        os.makedirs(os.path.join(tool, "Sources", "demo"))
        for name in ("Package.swift", os.path.join("Sources", "demo", "main.swift")):
            open(os.path.join(tool, name), "w").close()
        fake_bin = os.path.join(self.home, "fakebin")
        os.makedirs(fake_bin)
        fake = os.path.join(fake_bin, "swift")
        with open(fake, "w") as handle:
            # The last argument is the scratch path; the product goes under it.
            handle.write('#!/bin/sh\nfor a; do s=$a; done\nmkdir -p "$s/release" && echo "$@" > "$s/release/demo"\n')
        os.chmod(fake, 0o755)
        dest = os.path.join(self.home, ".local", "bin", "demo")
        saved_path = os.environ["PATH"]
        os.environ["PATH"] = fake_bin + os.pathsep + saved_path
        try:
            with contextlib.redirect_stdout(io.StringIO()) as out:
                dry = install_lib.Run(False)
                install_lib.build_step(dry, self.repo, "tool", dest)
                self.assertEqual((dry.changes, os.path.exists(dest)), (1, False))
                first = install_lib.Run(True)
                install_lib.build_step(first, self.repo, "tool", dest)
                again = install_lib.Run(True)
                install_lib.build_step(again, self.repo, "tool", dest)
        finally:
            os.environ["PATH"] = saved_path
        self.assertIn("swift build -c release", out.getvalue())
        scratch = os.path.join(install_lib.BUILD_CACHE, "demo")
        with open(dest) as handle:
            self.assertEqual(handle.read().strip(),
                             "build -c release --product demo --scratch-path " + scratch)
        self.assertFalse(os.path.exists(os.path.join(tool, ".build")))
        self.assertEqual((first.changes, first.conflicts, again.changes), (1, 0, 0))

    def test_build_is_skipped_when_its_toolchain_is_missing(self):
        tool = os.path.join(self.repo, "gotool")
        os.makedirs(os.path.join(tool, "assets"))
        for name in ("main.go", "go.mod", os.path.join("assets", "data.txt")):
            with open(os.path.join(tool, name), "w") as handle:
                handle.write("x\n")
        self.assertIn(os.path.join(tool, "assets", "data.txt"), install_lib.build_sources(tool))
        dest = os.path.join(self.home, ".local", "bin", "gotool")
        saved_path = os.environ["PATH"]
        os.environ["PATH"] = os.path.join(self.home, "empty")
        try:
            with contextlib.redirect_stdout(io.StringIO()) as out:
                run = install_lib.Run(True)
                install_lib.build_step(run, self.repo, "gotool", dest)
        finally:
            os.environ["PATH"] = saved_path
        self.assertIn("go missing", out.getvalue())
        self.assertEqual((run.changes, run.conflicts, os.path.exists(dest)), (0, 0, False))

    def test_save_keeps_mode(self):
        os.chmod(self.pi, 0o600)
        self.run_main("--apply")
        self.assertEqual(os.stat(self.pi).st_mode & 0o777, 0o600)


    def test_codex_hooks_merge_keep_others_and_remove(self):
        os.makedirs(os.path.join(self.repo, "config", "codex"))
        command = 'node "${REPO}/harness/hook.ts" markdown'
        self.dump(os.path.join(self.repo, "config", "codex", "hooks.json"), {
            "description": "ours", "hooks": {"PostToolUse": [{"hooks": [{"type": "command", "command": command}]}]}})
        os.makedirs(install_lib.CODEX_HOME)
        theirs = {"hooks": [{"type": "command", "command": "rex session-start"}]}
        self.dump(install_lib.CODEX_HOOKS, {"hooks": {"SessionStart": [theirs]}})
        quiet = contextlib.redirect_stdout(io.StringIO())

        with quiet:
            install_lib.codex(install_lib.Run(True), self.repo, False)
        hooks = self.read(install_lib.CODEX_HOOKS)["hooks"]
        self.assertEqual(hooks["SessionStart"], [theirs])
        self.assertEqual(hooks["PostToolUse"][0]["hooks"][0]["command"],
                         'node "%s/harness/hook.ts" markdown' % self.repo)

        run = install_lib.Run(True)
        with contextlib.redirect_stdout(io.StringIO()):
            install_lib.codex(run, self.repo, False)
        self.assertEqual(run.changes, 0, "a second install changes nothing")
        self.assertEqual(len(self.read(install_lib.CODEX_HOOKS)["hooks"]["PostToolUse"]), 1)

        with contextlib.redirect_stdout(io.StringIO()):
            install_lib.codex(install_lib.Run(True), self.repo, True)
        self.assertEqual(self.read(install_lib.CODEX_HOOKS)["hooks"], {"SessionStart": [theirs]})

    def test_codex_skipped_without_config(self):
        os.makedirs(install_lib.CODEX_HOME)
        run = install_lib.Run(True)
        with contextlib.redirect_stdout(io.StringIO()):
            install_lib.codex(run, self.repo, False)
        self.assertEqual(run.changes, 0)
        self.assertFalse(os.path.exists(install_lib.CODEX_HOOKS))


if __name__ == "__main__":
    unittest.main()
