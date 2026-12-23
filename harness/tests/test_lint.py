#!/usr/bin/env python3
"""Checks for the harness dispatcher and the checks it discovers.

    python3 harness/tests/test_lint.py        # no pytest needed
    pytest harness/tests/test_lint.py
"""
from __future__ import annotations

import argparse
import contextlib
import datetime
import importlib.util
import io
import json
import os
import shlex
import shutil
import stat
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.realpath(__file__))
HARNESS = os.path.dirname(HERE)
LINT = os.path.join(HARNESS, "lint.py")
CHECKS = os.path.join(HARNESS, "checks")


def load_lint():
    spec = importlib.util.spec_from_file_location("harness_lint", LINT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_repos_walk_finds_nested_repos_and_marks_them():
    """A repo inside a repo, or inside a plain folder, is walked as nested."""
    lint = load_lint()
    with tempfile.TemporaryDirectory() as tmp:
        for rel in ("outer/.git", "outer/vendored/inner/.git", "plain/checkout/.git"):
            os.makedirs(os.path.join(tmp, rel))
        old = lint.REPOS
        lint.REPOS = tmp
        try:
            targets = lint.collect_targets(argparse.Namespace(files=[], repos=True, changed=False))
        finally:
            lint.REPOS = old
        seen = {os.path.relpath(root, tmp): nested for root, _, _, nested in targets}
        assert seen == {"outer": False, "outer/vendored/inner": True, "plain/checkout": True}, seen


def test_edited_files_in_trash_are_ignored():
    """A file a session removed is not project content; the corpse must not nag."""
    lint = load_lint()
    with tempfile.TemporaryDirectory() as tmp:
        trash = os.path.join(tmp, ".Trash")
        os.makedirs(trash)
        killed = os.path.join(trash, "old-link")
        with open(killed, "w") as fh:
            fh.write("stale\n")
        kept = os.path.join(tmp, "kept.md")
        with open(kept, "w") as fh:
            fh.write("# kept\n")
        old = lint.TRASH
        lint.TRASH = trash
        try:
            targets = lint.collect_targets(
                argparse.Namespace(files=[killed, kept], repos=False, changed=False)
            )
        finally:
            lint.TRASH = old
        listed = [f for _, group, _, _ in targets for f in group]
        assert killed not in listed, listed
        assert kept in listed, listed


def test_edited_files_since_renamed_are_ignored():
    """A file the session edited and then renamed is gone; checks must not open it."""
    lint = load_lint()
    with tempfile.TemporaryDirectory() as tmp:
        gone = os.path.join(tmp, ",update.py")
        kept = os.path.join(tmp, "update_tools")
        with open(kept, "w") as fh:
            fh.write("#!/usr/bin/env python3\n")
        targets = lint.collect_targets(
            argparse.Namespace(files=[gone, kept], repos=False, changed=False)
        )
        listed = [f for _, group, _, _ in targets for f in group]
        assert gone not in listed, listed
        assert kept in listed, listed


def test_walker_reports_a_symlink_to_a_repo_in_a_plain_folder():
    """No repo owns such a link, so no check run reaches it - the walker does."""
    lint = load_lint()
    with tempfile.TemporaryDirectory() as tmp:
        real = os.path.join(tmp, "elsewhere", "realrepo")
        os.makedirs(os.path.join(real, ".git"))
        plain = os.path.join(tmp, "plain")
        os.makedirs(plain)
        os.symlink(real, os.path.join(plain, "linked"))
        old_repos, old_argv = lint.REPOS, sys.argv
        lint.REPOS, sys.argv = tmp, ["lint.py", "--repos"]
        try:
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                code = lint.main()
        finally:
            lint.REPOS, sys.argv = old_repos, old_argv
        out = buf.getvalue()
        assert code == 1, out
        assert "symlink to a git repo" in out, out
        assert "1 findings" in out, out


def test_nested_repo_findings_warn_and_exit_zero():
    """The broken file is reported, but nobody acts on a vendored checkout."""
    lint = load_lint()
    with tempfile.TemporaryDirectory() as tmp:
        outer = os.path.join(tmp, "outer")
        subprocess.run(["git", "init", "-q", outer], check=True)
        with open(os.path.join(outer, "good.py"), "w") as fh:
            fh.write("x = 1\n")
        with open(os.path.join(outer, "purpose.txt"), "w") as fh:
            fh.write("A made-up repo.\n")
        inner = os.path.join(outer, "vendored", "inner")
        subprocess.run(["git", "init", "-q", inner], check=True)
        with open(os.path.join(inner, "broken.py"), "w") as fh:
            fh.write("def broken(:\n    pass\n")
        old_repos, old_argv = lint.REPOS, sys.argv
        lint.REPOS, sys.argv = tmp, ["lint.py", "--repos"]
        try:
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                code = lint.main()
        finally:
            lint.REPOS, sys.argv = old_repos, old_argv
        out = buf.getvalue()
        assert code == 0, out
        assert "0 findings" in out, out
        assert "warning:" in out and "broken.py" in out, out
        assert "1 nested repos" in out, out


def test_discovers_every_check_with_a_header():
    lint = load_lint()
    checks = lint.load_checks()
    ids = sorted(c["id"] for c in checks)
    # derived, not hardcoded: adding a check file must not fail this test. Every
    # check directory counts, the public one and the private machine one.
    files = sorted(
        f[:-3]
        for directory in lint.CHECK_DIRS
        if os.path.isdir(directory)
        for f in os.listdir(directory)
        if f.endswith(".py") and not f.startswith("_")
    )
    assert ids == files, ids
    for check in checks:
        assert check["quadrant"] == "feedback/computational", check


def test_pi_prompt_filename_is_a_slash_command():
    check = os.path.join(CHECKS, "_file_naming.py")
    with tempfile.TemporaryDirectory() as root:
        os.makedirs(os.path.join(root, ".git"))
        os.makedirs(os.path.join(root, "prompts"))
        good = os.path.join(root, "prompts", "estimate-cost.md")
        bad = os.path.join(root, "prompts", "bad--name.md")
        outside = os.path.join(root, "bad-name.md")
        for path in (good, bad, outside):
            open(path, "w").close()
        run = subprocess.run([sys.executable, check, good, bad, outside], capture_output=True, text=True)
        assert run.returncode == 0, run.stderr
        assert good not in run.stdout, run.stdout
        assert bad in run.stdout and outside in run.stdout, run.stdout
        # make finds only these exact names, so they are exempt like README.md
        makefile = os.path.join(root, "Makefile")
        open(makefile, "w").close()
        run = subprocess.run([sys.executable, check, makefile], capture_output=True, text=True)
        assert run.stdout == "", run.stdout


def test_file_naming_wants_the_plan_file_uppercase():
    """Plan files are PLAN.md by the user's rule: snake_case plan.md is a finding."""
    check = os.path.join(CHECKS, "_file_naming.py")
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["git", "init", "-q", tmp], check=True)
        lower = os.path.join(tmp, "plan.md")
        open(lower, "w").close()
        run = subprocess.run([sys.executable, check, lower], capture_output=True, text=True)
        assert "'plan.md' must be uppercase" in run.stdout and "PLAN.md" in run.stdout, run.stdout


def test_file_naming_stops_at_a_linked_worktree_and_skips_deleted_files():
    """A worktree's .git is a file, and its folder name is the tool's, not the repo's.

    On 2026-10-10 the Stop hook flagged `.claude/worktrees/silly-bohr-0702b5`
    after the worktree was removed: nothing marked a root on the way up, so the
    walk reached the main repo and judged the app-chosen worktree name.
    """
    check = os.path.join(CHECKS, "_file_naming.py")
    with tempfile.TemporaryDirectory() as root:
        os.makedirs(os.path.join(root, ".git"))
        tree = os.path.join(root, ".claude", "worktrees", "silly-bohr-0702b5")
        os.makedirs(os.path.join(tree, "docs"))
        with open(os.path.join(tree, ".git"), "w") as fh:
            fh.write("gitdir: ../../../.git/worktrees/silly-bohr-0702b5\n")
        kept = os.path.join(tree, "docs", "notes.md")
        open(kept, "w").close()
        gone = os.path.join(root, ".claude", "worktrees", "Gone-Tree", "notes.md")
        run = subprocess.run([sys.executable, check, kept, gone], capture_output=True, text=True)
        assert run.returncode == 0, run.stderr
        assert run.stdout == "", run.stdout


def test_file_naming_honours_the_allowlist():
    """A glob relative to ~/repos, repo name first, skips that tree and no other."""
    check = os.path.join(CHECKS, "_file_naming.py")
    with tempfile.TemporaryDirectory() as tmp:
        repos = os.path.realpath(tmp)
        for repo in ("notes", "code"):
            os.makedirs(os.path.join(repos, repo, ".git"))
            os.makedirs(os.path.join(repos, repo, "Study"))
            open(os.path.join(repos, repo, "Study", "Old Note.md"), "w").close()
        # The allowlist lives in the private repo; this run points at a fixture.
        allow = os.path.join(repos, "allow.txt")
        with open(allow, "w") as fh:
            fh.write("# personal notes keep their human names\nnotes/*\n")
        spec = importlib.util.spec_from_file_location("file_naming", check)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module.REPOS, module.ALLOW = repos, allow
        skipped = os.path.join(repos, "notes", "Study", "Old Note.md")
        checked = os.path.join(repos, "code", "Study", "Old Note.md")
        assert module.check(skipped) == [], module.check(skipped)
        assert "directory 'Study' is not snake_case" in "".join(module.check(checked))
        # A `~/` glob reaches a third-party checkout outside ~/repos, and only that tree.
        for repo in ("repos_external/upstream", "elsewhere"):
            os.makedirs(os.path.join(repos, repo, ".git"))
            open(os.path.join(repos, repo, "kebab-name"), "w").close()
        with open(allow, "a") as fh:
            fh.write("~/repos_external/*\n")
        module.PATTERNS.clear()
        module.HOME, module.REPOS = repos, os.path.join(repos, "repos")
        assert module.check(os.path.join(repos, "repos_external", "upstream", "kebab-name")) == []
        assert "not snake_case" in "".join(module.check(os.path.join(repos, "elsewhere", "kebab-name")))


def test_file_naming_exempts_the_names_a_tool_or_convention_fixes():
    """75 findings under ~/repos on 2026-10-10 named a file a build tool reads by
    its exact spelling (Makefile x47) or a doc of the README and LICENSE kind.
    The exemption is the exact spelling: a near miss is still a finding."""
    check = os.path.join(CHECKS, "_file_naming.py")
    names = [
        "Makefile", "CMakeLists.txt", "package-lock.json", "Cargo.toml", "Cargo.lock",
        "Info.plist", "BUILD.bazel", ".markdownlint-cli2.jsonc",
        "README.txt", "CHANGELOG.md", "COPYING", "LICENSE.txt",
        "Package.swift", "Package.resolved", "commit-msg", "pre-commit", "pre-push",
        "PLAN.md",
    ]
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["git", "init", "-q", tmp], check=True)
        exempt = [os.path.join(tmp, "tool", name) for name in names]
        # a separate directory: macOS folds MakeFile and Makefile into one file
        near = [os.path.join(tmp, "near", name) for name in ("MakeFile", "Changelog.md", "Makefile.vcs")]
        # a path that does not exist is a deleted file and is skipped, so make them
        for path in exempt + near:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            open(path, "w").close()
        run = subprocess.run([sys.executable, check, *exempt, *near], capture_output=True, text=True)
        assert run.returncode == 0, run.stderr
        flagged = sorted(line.split(":1: ")[0] for line in run.stdout.splitlines())
        assert flagged == sorted(near), run.stdout


def test_file_naming_lets_a_swift_package_keep_swift_names():
    """Swift names a file after its type and a module directory after its target:
    157 of 172 findings in the two Swift repos under ~/repos on 2026-10-11. Only
    a repo with Package.swift at its root gets the exemption, and only for Swift
    sources: Resources/ and a hyphenated doc are still findings."""
    check = os.path.join(CHECKS, "_file_naming.py")

    def flagged(root, rels):
        paths = []
        for rel in rels:
            path = os.path.join(root, rel)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            open(path, "w").close()
            paths.append(path)
        run = subprocess.run([sys.executable, check, *paths], capture_output=True, text=True)
        assert run.returncode == 0, run.stderr
        return sorted({os.path.relpath(line.split(":1: ")[0], root) for line in run.stdout.splitlines()})

    swift = [
        "SymptomsCore/Models/SeverityWord.swift",
        "SymptomsCore/Models/Date+Format.swift",
        "Sources/contacts-organizer/main.swift",
        "tests/SymptomsCoreTests/SeverityWordTests.swift",
    ]
    still = ["Resources/AppIcon.icns", "docs/12-cli.md", "SymptomsCore/Models/bad-name.swift"]
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["git", "init", "-q", tmp], check=True)
        root = os.path.realpath(tmp)
        assert flagged(root, swift + still) == sorted(swift + still)  # no Package.swift yet
        assert flagged(root, ["Package.swift", "Package.resolved"]) == []
        assert flagged(root, swift + still) == sorted(still)


def test_file_naming_lets_svelte_keep_svelte_names():
    """Svelte names a component file after its component and SvelteKit finds a
    route file only by its + spelling: 1,664 file findings in ~/repos on
    2026-10-21. Anything else in a Svelte app is still checked."""
    check = os.path.join(CHECKS, "_file_naming.py")
    svelte = [
        "src/lib/Card.svelte",
        "src/lib/DetailSheet.svelte",
        "src/routes/+page.svelte",
        "src/routes/+layout.ts",
        "src/routes/+layout.server.js",
        "src/routes/+error.svelte",
        "src/routes/api/+server.ts",
        "src/routes/+page@.svelte",
    ]
    still = ["src/lib/Card.ts", "src/lib/detail-sheet.svelte", "src/routes/+other.svelte", "src/lib/card_View.svelte"]
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["git", "init", "-q", tmp], check=True)
        root = os.path.realpath(tmp)
        paths = []
        for rel in svelte + still:
            path = os.path.join(root, rel)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            open(path, "w").close()
            paths.append(path)
        run = subprocess.run([sys.executable, check, *paths], capture_output=True, text=True)
        assert run.returncode == 0, run.stderr
        flagged = sorted({os.path.relpath(line.split(":1: ")[0], root) for line in run.stdout.splitlines()})
        assert flagged == sorted(still), run.stdout


def test_file_naming_lets_a_comma_command_keep_its_comma():
    """~/dot/script names personal commands with a leading comma (,sync.py), so they
    never collide with a system tool: 11 there on 2026-10-11. The rest of the name
    still has to be snake_case."""
    check = os.path.join(CHECKS, "_file_naming.py")
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["git", "init", "-q", tmp], check=True)
        good, bad = os.path.join(tmp, ",git_day.py"), os.path.join(tmp, ",Git-Day.py")
        for path in (good, bad):
            open(path, "w").close()
        run = subprocess.run([sys.executable, check, good, bad], capture_output=True, text=True)
        assert good + ":" not in run.stdout and bad + ":" in run.stdout, run.stdout


def test_file_naming_steers_junk_to_a_delete_by_git_state():
    """A Windows Zone.Identifier copy keeps its colon in any snake_case spelling
    (276 under ~/repos on 2026-10-10, all tracked), and Finder writes .DS_Store
    again after a delete. Both steer to a delete, never a rename: git rm when
    tracked, trash when not, and .DS_Store also into the repo's .gitignore."""
    check = os.path.join(CHECKS, "_file_naming.py")
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["git", "init", "-q", tmp], check=True)
        root = os.path.realpath(tmp)
        tracked = [
            os.path.join(root, "rtl", name)
            for name in ("cru.sv:Zone - Copy.Identifier", "cru.sv:Zone.Identifier",
                         "cru.sv:Zone - Copy (2).Identifier")
        ]
        finder = os.path.join(root, "web", ".DS_Store")
        for path in tracked + [finder]:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            open(path, "w").close()
        subprocess.run(["git", "-C", root, "add", "rtl"], check=True)
        subprocess.run(
            ["git", "-C", root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "zone"],
            check=True,
        )
        run = subprocess.run([sys.executable, check, *tracked, finder], capture_output=True, text=True)
        assert run.returncode == 0, run.stderr
        ignore = shlex.quote(os.path.join(root, ".gitignore"))
        assert run.stdout.splitlines() == [
            f"{path}:1: file '{os.path.basename(path)}' is a Windows Zone.Identifier leftover, "
            f"not content - delete it, do not rename it: git -C {shlex.quote(root)} rm -- {shlex.quote(path)}"
            for path in tracked
        ] + [
            f"{finder}:1: file '.DS_Store' is macOS Finder metadata, not content - delete and "
            f"ignore it: trash {shlex.quote(finder)} && printf '\\n.DS_Store\\n' >> {ignore}"
        ], run.stdout

        # The steer works as printed, from a cwd in another repo.
        command = run.stdout.splitlines()[0].split("do not rename it: ", 1)[1]
        subprocess.run(command, shell=True, check=True, cwd=HERE, capture_output=True)
        assert not os.path.exists(tracked[0]), command
        status = subprocess.run(["git", "-C", root, "status", "--porcelain"], capture_output=True, text=True)
        assert 'D  "rtl/cru.sv:Zone - Copy.Identifier"' in status.stdout, status.stdout


def test_file_naming_lets_a_skill_directory_carry_its_kebab_name():
    """skill_frontmatter.py wants a skill's directory to match its kebab-case
    name, so a snake_case rename traded one finding for another: 12 under
    ~/repos on 2026-10-10, in .agents/skills/, .claude/skills/ and a repo root.
    The files inside the directory are still checked."""
    check = os.path.join(CHECKS, "_file_naming.py")
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["git", "init", "-q", tmp], check=True)
        root = os.path.realpath(tmp)
        skill = os.path.join(root, ".agents", "skills", "page-precheck")
        upper = os.path.join(root, "Page Check")
        for directory in (skill, upper):
            os.makedirs(directory)
            open(os.path.join(directory, "SKILL.md"), "w").close()
        inside = [os.path.join(skill, name) for name in ("SKILL.md", "state.yaml", "session-log.md")]
        # kebab-case, but no SKILL.md: an ordinary directory
        plain = os.path.join(root, "docs", "how-to", "x.md")
        for path in inside + [plain]:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            open(path, "a").close()
        run = subprocess.run(
            [sys.executable, check, *inside, os.path.join(upper, "SKILL.md"), plain],
            capture_output=True, text=True,
        )
        assert run.returncode == 0, run.stderr
        assert "directory 'page-precheck'" not in run.stdout, run.stdout
        assert f"{inside[2]}:1: file 'session-log.md'" in run.stdout, run.stdout
        # a skill name is kebab-case, so a directory that is not stays a finding
        assert "directory 'Page Check'" in run.stdout, run.stdout
        assert "directory 'how-to'" in run.stdout, run.stdout


def test_stale_doc_path_check_ignores_relative_tmp():
    check = os.path.join(CHECKS, "stale_doc_paths.py")
    with tempfile.TemporaryDirectory() as tmp:
        doc = os.path.join(tmp, "rules.md")
        with open(doc, "w") as fh:
            fh.write("--output ../tmp/out.json\n")
            fh.write("Write it to `/tmp/definitely_absent_here.json`.\n")
            fh.write("The socket is `/tmp/bobko.aerospace-$USER.sock`.\n")
        proc = subprocess.run([sys.executable, check, doc], capture_output=True, text=True)
        assert ":1:" not in proc.stdout, proc.stdout
        assert ":2:" in proc.stdout, proc.stdout
        assert ":3:" not in proc.stdout, proc.stdout


def test_harness_doc_path_check_flags_a_missing_spawned_file():
    # The motivating case: a file the harness spawns, named in prose, then
    # deleted, so the spawner keeps reaching for a path that is not there.
    check = os.path.join(CHECKS, "harness_doc_paths.py")
    with tempfile.TemporaryDirectory() as tmp:
        os.makedirs(os.path.join(tmp, "harness", "checks"))
        doc = os.path.join(tmp, "rules.md")
        with open(doc, "w") as fh:
            fh.write("The check is `harness/checks/example_check.py`, run by lint.\n")
            fh.write("lint:ignore harness/checks/gone.py is named but excused.\n")
            fh.write("A skill path like scripts/todo.el is relative to the skill.\n")
        proc = subprocess.run([sys.executable, check, doc], capture_output=True, text=True)
        assert ":1:" in proc.stdout, proc.stdout
        assert "example_check.py" in proc.stdout, proc.stdout
        assert ":2:" not in proc.stdout, proc.stdout
        assert ":3:" not in proc.stdout, proc.stdout

        # Restoring the file clears it, and a doc outside a repo with a
        # harness/ directory is never in scope.
        open(os.path.join(tmp, "harness", "checks", "example_check.py"), "w").close()
        proc = subprocess.run([sys.executable, check, doc], capture_output=True, text=True)
        assert proc.stdout == "", proc.stdout
        outside = os.path.join(tmp, "elsewhere")
        os.makedirs(outside)
        lonely = os.path.join(outside, "notes.md")
        with open(lonely, "w") as fh:
            fh.write("harness/checks/example_check.py\n")
        proc = subprocess.run([sys.executable, check, lonely], capture_output=True, text=True)
        assert proc.stdout == "", proc.stdout


def test_stale_doc_path_check_skips_historical_prose():
    lint = load_lint()
    check = next(c for c in lint.load_checks() if c["id"] == "stale_doc_paths")
    assert lint.applies(check, "notes/archive/Study/Unix/unix.md") is False
    assert lint.applies(check, "work/deck/unix/tmux.md") is False
    assert lint.applies(check, "website/content/posts/tmux.md") is False
    assert lint.applies(check, "docs/tasks/review.md") is True


def test_applies_globs_and_negation():
    lint = load_lint()
    check = {"applies": ["*.md", "!**/archive/**"]}
    assert lint.applies(check, "docs/readme.md")
    assert lint.applies(check, "archive/old.md") is False
    assert lint.applies(check, "deep/archive/old.md") is False
    assert lint.applies(check, "harness/lint.py") is False
    assert lint.applies({"applies": []}, "anything") is True
    # only drops: everything else is kept, not silently nothing
    drops = {"applies": ["!**/archive/**", "!*.json"]}
    assert lint.applies(drops, "script/install") is True
    assert lint.applies(drops, "archive/old.md") is False
    assert lint.applies(drops, "data.json") is False


def test_convert_parses_findings_and_returns_the_rest():
    lint = load_lint()
    found, stray = lint.convert("demo", "feedback/computational", "/tmp/repo", "", [
        "/tmp/repo/a.py:12: message one",
        "/tmp/repo/b.sv:Zone - Copy.Identifier:1: message two",
        "/tmp/repo/c.py: message with no line",
        "not a finding",
        "",
    ])
    assert found == [
        {
            "check": "demo",
            "quadrant": "feedback/computational",
            "path": "a.py",
            "line": 12,
            "message": "message one",
        },
        {
            "check": "demo",
            "quadrant": "feedback/computational",
            "path": "b.sv:Zone - Copy.Identifier",
            "line": 1,
            "message": "message two",
        },
    ], found
    # A line that does not parse comes back for the caller to fail on; blank
    # lines are not output. A colon inside a path parses, one before a space
    # does not.
    assert stray == ["/tmp/repo/c.py: message with no line", "not a finding"], stray


def test_exec_bit_check_flags_a_script_and_clears_after_chmod():
    check = os.path.join(CHECKS, "script_exec_bit.py")
    with tempfile.TemporaryDirectory() as tmp:
        script = os.path.join(tmp, "run_me.py")
        with open(script, "w") as fh:
            fh.write("#!/usr/bin/env python3\nprint('hi')\n")
        before = subprocess.run([sys.executable, check, script], capture_output=True, text=True)
        assert "shebang but no exec bit" in before.stdout, before.stdout
        # both remedies, because a pasted fragment trips only the second one
        assert "chmod +x" in before.stdout, before.stdout
        assert "drop the shebang line" in before.stdout, before.stdout
        os.chmod(script, os.stat(script).st_mode | stat.S_IXUSR)
        after = subprocess.run([sys.executable, check, script], capture_output=True, text=True)
        assert after.stdout == "", after.stdout


def test_python_compiles_check_flags_a_broken_edit_and_clears_after_repair():
    check = os.path.join(CHECKS, "python_compiles.py")
    with tempfile.TemporaryDirectory() as tmp:
        broken = os.path.join(tmp, "broken.py")
        with open(broken, "w") as fh:
            fh.write("# an edit dropped the comment marker\ndef broken(:\n    pass\n")
        before = subprocess.run([sys.executable, check, broken], capture_output=True, text=True)
        assert "does not compile: invalid syntax" in before.stdout, before.stdout
        assert broken in before.stdout, before.stdout
        good = os.path.join(tmp, "good.py")
        with open(good, "w") as fh:
            fh.write("# an edit that kept the comment marker\nx = 1\n")
        after = subprocess.run([sys.executable, check, good, broken], capture_output=True, text=True)
        assert good not in after.stdout, after.stdout
        assert "broken.py:2" in after.stdout, after.stdout


def test_python_compiles_check_sees_an_extensionless_script():
    """~/dot/script/yt_watch_later has a python shebang and no .py name; the globs hid it."""
    check = os.path.join(CHECKS, "python_compiles.py")
    with tempfile.TemporaryDirectory() as tmp:
        script = os.path.join(tmp, "yt_watch_later")
        with open(script, "w") as fh:
            fh.write("#!/usr/bin/env python3\ndef broken(:\n    pass\n")
        broken = subprocess.run([sys.executable, check, script], capture_output=True, text=True)
        assert "does not compile: invalid syntax" in broken.stdout, broken.stdout
        assert script in broken.stdout, broken.stdout
        prose = os.path.join(tmp, "notes.md")
        with open(prose, "w") as fh:
            fh.write("# prose, not python\n")
        clean = subprocess.run([sys.executable, check, script, prose], capture_output=True, text=True)
        assert prose not in clean.stdout, clean.stdout
        assert clean.stdout.count("does not compile") == 1, clean.stdout


def test_python_compiles_check_reaches_an_extensionless_script_through_the_dispatcher():
    """The gap was the glob, so the check must match with no applies patterns."""
    lint = load_lint()
    checks = {c["id"]: c for c in lint.load_checks()}
    check = checks["python_compiles"]
    assert lint.applies(check, "script/yt_watch_later"), check
    assert lint.applies(check, "harness/lint.py"), check


def test_interpreter_check_reads_a_rule_and_a_shebang():
    check = os.path.join(CHECKS, "interpreter_resolves.py")
    with tempfile.TemporaryDirectory() as tmp:
        # python3.99 does not exist, so the finding holds whatever this machine has installed.
        assert shutil.which("python3.99") is None, "python3.99 is installed; pick another made-up name"
        doc = os.path.join(tmp, "rules.md")
        with open(doc, "w") as fh:
            fh.write("Use a `#!/usr/bin/env python3.99` shebang.\n")
        proc = subprocess.run([sys.executable, check, doc], capture_output=True, text=True)
        assert "interpreter not on this machine: python3.99" in proc.stdout, proc.stdout
        good = os.path.join(tmp, "ok.md")
        with open(good, "w") as fh:
            fh.write("Use a `#!/usr/bin/env python3` shebang.\n")
        proc = subprocess.run([sys.executable, check, good], capture_output=True, text=True)
        assert proc.stdout == "", proc.stdout


def test_interpreter_check_reads_a_bare_code_span():
    """docs/rules/scripts.md names interpreters as bare spans: (`python3` is 3.14; `python3.15` ...)."""
    check = os.path.join(CHECKS, "interpreter_resolves.py")
    with tempfile.TemporaryDirectory() as tmp:
        assert shutil.which("python3.99") is None, "python3.99 is installed; pick another made-up name"
        doc = os.path.join(tmp, "rules.md")
        with open(doc, "w") as fh:
            fh.write("(`python3` is the default; `python3.99` is installed too)\n")
        proc = subprocess.run([sys.executable, check, doc], capture_output=True, text=True)
        assert "interpreter not on this machine: python3.99" in proc.stdout, proc.stdout
        # Names that only start like an interpreter are not interpreters.
        with open(doc, "w") as fh:
            fh.write("Install `python3.99-pip`, keep it `pythonic`, see `sh.99x`, read `python/script`.\n")
        proc = subprocess.run([sys.executable, check, doc], capture_output=True, text=True)
        assert proc.stdout == "", proc.stdout


def test_nested_git_repo_check_reports_a_nested_repo_and_honours_the_allowlist():
    """A repo under mine is a finding; an allowed clone and a clean file are not."""
    check = os.path.join(CHECKS, "nested_git_repo.py")
    with tempfile.TemporaryDirectory() as tmp:
        outer = os.path.join(tmp, "outer")
        inner = os.path.join(outer, "vendored", "inner")
        os.makedirs(os.path.join(inner, ".git"))
        subprocess.run(["git", "init", "-q", outer], check=True)
        edited = os.path.join(inner, "kept.py")
        with open(edited, "w") as fh:
            fh.write("x = 1\n")
        elsewhere = os.path.join(tmp, "elsewhere", "clone")
        os.makedirs(os.path.join(elsewhere, ".git"))
        link = os.path.join(outer, "linked")
        os.symlink(elsewhere, link)
        proc = subprocess.run([sys.executable, check, edited], capture_output=True, text=True, cwd=outer)
        assert "nested git repo" in proc.stdout, proc.stdout
        assert "vendored/inner" in proc.stdout, proc.stdout
        assert "symlink to a git repo" in proc.stdout, proc.stdout
        os.unlink(link)
        # The allowlist lives in the private repo; this run points at a fixture.
        allow = os.path.join(tmp, "allow.txt")
        allowlist = {"allowed": "# a clone from the internet\nvendored/*\n", "empty": "# nothing yet\n"}
        spec = importlib.util.spec_from_file_location("nested_git_repo", check)
        module = importlib.util.module_from_spec(spec)
        old_argv, cwd = sys.argv, os.getcwd()
        sys.argv = ["nested_git_repo.py", edited]
        try:
            spec.loader.exec_module(module)
            os.chdir(outer)
            for name, body in allowlist.items():
                with open(allow, "w") as fh:
                    fh.write(body)
                module.ALLOW = allow
                buf = io.StringIO()
                with contextlib.redirect_stdout(buf):
                    module.main()
                assert (buf.getvalue() == "") == (name == "allowed"), (name, buf.getvalue())
        finally:
            sys.argv, _ = old_argv, os.chdir(cwd)


def test_repo_local_check_overrides_the_machine_one():
    lint = load_lint()
    with tempfile.TemporaryDirectory() as tmp:
        directory = os.path.join(tmp, "scripts", "checks")
        os.makedirs(directory)
        with open(os.path.join(directory, "local.py"), "w") as fh:
            fh.write('# harness-check: {"id": "script_exec_bit", "applies": ["*.sh"]}\n')
        checks = lint.load_checks(lint.CHECK_DIRS + lint.repo_check_dirs(tmp))
        by_id = {c["id"]: c for c in checks}
        assert by_id["script_exec_bit"]["path"].startswith(directory), by_id
        assert by_id["script_exec_bit"]["applies"] == ["*.sh"], by_id


def test_interpreter_check_honours_the_ignore_marker():
    check = os.path.join(CHECKS, "interpreter_resolves.py")
    with tempfile.TemporaryDirectory() as tmp:
        doc = os.path.join(tmp, "quoted.md")
        # A form the check matches (see the rule test), so only the marker keeps it quiet.
        with open(doc, "w") as fh:
            fh.write("Use a `#!/usr/bin/env python3.99` shebang. <!-- lint:ignore -->\n")
        proc = subprocess.run([sys.executable, check, doc], capture_output=True, text=True)
        assert proc.stdout == "", proc.stdout


def test_markdown_check_skips_a_code_span_that_wraps_a_line():
    """A wrapped command is still a command: the span opened on the line before."""
    check = os.path.join(CHECKS, "markdown_bare_path.py")
    with tempfile.TemporaryDirectory() as tmp:
        doc = os.path.join(tmp, "review.md")
        with open(doc, "w") as fh:
            fh.write("- evidence: `python3 lint.py\n")
            fh.write("  ~/tmp/definitely_absent_one.md ~/tmp/definitely_absent_two.md` printed 0 findings\n")
            fh.write("- fix: one line in ~/tmp/definitely_absent_three.md\n")
        proc = subprocess.run([sys.executable, check, doc], capture_output=True, text=True)
        assert ":1:" not in proc.stdout, proc.stdout
        assert ":2:" not in proc.stdout, proc.stdout
        assert ":3:" in proc.stdout, proc.stdout


def test_markdown_check_leaves_at_imports_alone():
    """docs/triggered_rules/markdown.md sanctions `@~/path` in AGENTS.md; a link there stops being an import."""
    check = os.path.join(CHECKS, "markdown_bare_path.py")
    with tempfile.TemporaryDirectory() as tmp:
        doc = os.path.join(tmp, "AGENTS.md")
        with open(doc, "w") as fh:
            fh.write("# AGENTS\n\n")
            fh.write("@~/tmp/definitely_absent_rules.md\n\n")
            fh.write("Read: ~/tmp/definitely_absent_notes.md\n")
        proc = subprocess.run([sys.executable, check, doc], capture_output=True, text=True)
        assert ":3:" not in proc.stdout, proc.stdout
        assert ":5:" in proc.stdout, proc.stdout


def test_markdown_check_skips_frontmatter_but_not_prose():
    check = os.path.join(CHECKS, "markdown_bare_path.py")
    with tempfile.TemporaryDirectory() as tmp:
        doc = os.path.join(tmp, "SKILL.md")
        with open(doc, "w") as fh:
            fh.write(
                "---\n"
                'argument-hint: "[--delete ~/Downloads/out.json]"\n'
                "---\n"
                "Save it as ~/Downloads/out.json.\n"
            )
        proc = subprocess.run([sys.executable, check, doc], capture_output=True, text=True)
        assert proc.stdout.count(":4:") == 1, proc.stdout
        assert ":2:" not in proc.stdout, proc.stdout


def test_dispatcher_end_to_end_in_a_temp_repo():
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["git", "init", "-q", tmp], check=True)
        with open(os.path.join(tmp, "purpose.txt"), "w") as fh:
            fh.write("A made-up repo.\n")
        bad = os.path.join(tmp, "tool.sh")
        with open(bad, "w") as fh:
            # The help arm keeps cli_help quiet: a no-arg runnable owes it too.
            fh.write('#!/bin/sh\ncase "${1:-}" in -h|--help|help) echo "usage: tool.sh"; exit 0;; esac\necho hi\n')
        proc = subprocess.run(
            [sys.executable, LINT, "--json"], capture_output=True, text=True, cwd=tmp
        )
        assert proc.returncode == 1, proc.stderr
        report = json.loads(proc.stdout)
        assert [f["check"] for f in report["findings"]] == ["script_exec_bit"], report
        assert report["findings"][0]["path"] == "tool.sh", report
        assert report["failures"] == []

        os.chmod(bad, os.stat(bad).st_mode | stat.S_IXUSR)
        proc = subprocess.run([sys.executable, LINT], capture_output=True, text=True, cwd=tmp)
        assert proc.returncode == 0, proc.stdout
        assert "0 findings" in proc.stdout, proc.stdout


def test_dispatcher_skips_the_switched_off_naming_check():
    """The naming rules were switched off on 2026-10-23 by renaming the check to
    _file_naming.py: lint must not run it, while the check itself still steers
    a rename to the offending directory, with absolute paths on both sides."""
    check = os.path.join(CHECKS, "_file_naming.py")
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["git", "init", "-q", tmp], check=True)
        root = os.path.realpath(tmp)
        rels = ("script/find-link.py", "docs/Old-Drafts/v1/note.txt")
        for rel in rels:
            os.makedirs(os.path.join(root, os.path.dirname(rel)))
            with open(os.path.join(root, rel), "w") as fh:
                fh.write("x = 1\n")
        proc = subprocess.run(
            [sys.executable, LINT, "--json"], capture_output=True, text=True, cwd=root
        )
        report = json.loads(proc.stdout)
        assert report["failures"] == [], report
        assert [f for f in report["findings"] if f["check"] == "file_naming"] == [], report

        run = subprocess.run(
            [sys.executable, check, *(os.path.join(root, r) for r in rels)],
            capture_output=True, text=True, cwd=root,
        )
        assert run.returncode == 0, run.stderr
        messages = {line.split(":1: ", 1)[0]: line for line in run.stdout.splitlines()}
        assert messages[f"{root}/docs/Old-Drafts/v1/note.txt"].endswith(
            f"git -C {root} mv {root}/docs/Old-Drafts {root}/docs/old_drafts"
        ), messages
        assert messages[f"{root}/script/find-link.py"].endswith(f"{root}/script/find_link.py"), messages


def test_file_naming_suggestion_always_passes_the_rule():
    """suggestion() turned only spaces and hyphens into underscores, so 331 rename
    targets under ~/repos on 2026-10-10 still failed the rule: `…`, `,`, `(`,
    `#`, `’`, `@`, emoji, Tamil. Names from that population."""
    spec = importlib.util.spec_from_file_location("file_naming", os.path.join(CHECKS, "_file_naming.py"))
    naming = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(naming)
    cases = {
        "Old-Drafts": "old_drafts",
        "find-link.py": "find_link.py",
        "2025-01-29-$time system function.md": "2025_01_29_time_system_function.md",
        "2025-01-29-(a ##2 b) [-2].md": "2025_01_29_a_2_b_2.md",
        "memory block….md": "memory_block.md",
        "Issue #495 · gitui….md": "issue_495_gitui.md",
        "AppIcon-60x60@2x.png": "appicon_60x60_2x.png",
        "I’m fine, café.md": "i_m_fine_cafe.md",
        "_config Old.yml": "_config_old.yml",
        # an underscore the name had is not tidied away, only the mapping's
        "index-Cj0i6kQ_.js": "index_cj0i6kq_.js",
        "a_-_b.md": "a_b.md",
    }
    for name, want in cases.items():
        assert naming.suggestion(name) == want, (name, naming.suggestion(name))
        assert naming.SNAKE.match(want), want
    # nothing ASCII left to build a name from: no command, a plain instruction
    for name in ("எழுத்து.md", "😂.md"):
        assert naming.suggestion(name) is None, (name, naming.suggestion(name))
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["git", "init", "-q", tmp], check=True)
        path = os.path.join(tmp, "எழுத்து.md")
        open(path, "w").close()
        run = subprocess.run([sys.executable, naming.__file__, path], capture_output=True, text=True)
        assert run.stdout.strip().endswith(
            "rename it by hand to an ASCII snake_case name: no letters or digits survive"
        ), run.stdout
        assert "git -C" not in run.stdout, run.stdout


def test_file_naming_rename_works_as_printed_from_another_repo():
    """The rename printed `git mv <abs> <abs>` with no -C and no quoting: from a
    cwd outside the repo git says 'is outside repository', and a name with a
    space split in two. 8,914 rename findings under ~/repos on 2026-10-10."""
    check = os.path.join(CHECKS, "_file_naming.py")
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["git", "init", "-q", tmp], check=True)
        root = os.path.realpath(tmp)
        files = [os.path.join(root, "Blog Posts", "note.md"), os.path.join(root, "My Note.md")]
        for path in files:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            open(path, "w").close()
        subprocess.run(["git", "-C", root, "add", "-A"], check=True)
        subprocess.run(
            ["git", "-C", root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x"],
            check=True,
        )
        run = subprocess.run([sys.executable, check, *files], capture_output=True, text=True)
        lines = run.stdout.splitlines()
        assert len(lines) == 2, run.stdout
        for line in lines:
            command = line.split("rename it: ", 1)[1]
            subprocess.run(command, shell=True, check=True, cwd=HERE, capture_output=True)
        assert os.path.isfile(os.path.join(root, "blog_posts", "note.md")), os.listdir(root)
        assert os.path.isfile(os.path.join(root, "my_note.md")), os.listdir(root)


def test_dispatcher_fails_a_check_whose_output_does_not_parse():
    """A stdout line that is not `path:line: message` fails the check, exit 2,
    naming the check and the line: dropping it hid file_naming for good. The
    lines that do parse still count."""
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["git", "init", "-q", tmp], check=True)
        checks = os.path.join(tmp, "scripts", "checks")
        os.makedirs(checks)
        with open(os.path.join(checks, "drift.py"), "w") as fh:
            fh.write(
                '# harness-check: {"id": "drift", "applies": ["note.txt"]}\n'
                "import sys\n"
                "for path in sys.stdin.read().splitlines():\n"
                '    print(f"{path}:3: a finding that parses")\n'
                '    print(f"{path}: a finding with no line")\n'
            )
        with open(os.path.join(tmp, "note.txt"), "w") as fh:
            fh.write("hi\n")
        with open(os.path.join(tmp, "purpose.txt"), "w") as fh:
            fh.write("A made-up repo.\n")
        proc = subprocess.run(
            [sys.executable, LINT, "--json"], capture_output=True, text=True, cwd=tmp
        )
        assert proc.returncode == 2, proc.stdout
        report = json.loads(proc.stdout)
        assert [(f["check"], f["path"], f["line"]) for f in report["findings"]] == [
            ("drift", "note.txt", 3)
        ], report
        assert [f["check"] for f in report["failures"]] == ["drift"], report
        assert "note.txt: a finding with no line" in report["failures"][0]["error"], report

        proc = subprocess.run([sys.executable, LINT], capture_output=True, text=True, cwd=tmp)
        assert proc.returncode == 2, proc.stdout
        assert "lint: check drift failed" in proc.stderr, proc.stderr
        assert "note.txt: a finding with no line" in proc.stderr, proc.stderr


def test_cli_help_check_wants_both_flags_and_names_the_missing_one():
    check = os.path.join(CHECKS, "cli_help.py")
    with tempfile.TemporaryDirectory() as tmp:
        script = os.path.join(tmp, "tool.sh")

        def run():
            proc = subprocess.run([sys.executable, check, script], capture_output=True, text=True)
            assert proc.returncode == 0, proc.stderr
            return proc.stdout

        with open(script, "w") as fh:
            fh.write('#!/bin/sh\nif [ "$#" -lt 1 ]; then exit 2; fi\necho "$1"\n')
        os.chmod(script, os.stat(script).st_mode | stat.S_IXUSR)
        assert "mentions neither -h nor --help" in run(), run()
        # -h alone is half the pair, and the finding says which half is missing.
        # `${1:-}' is the safe-quoting idiom and must count as option parsing too.
        with open(script, "w") as fh:
            fh.write('#!/bin/sh\ncase "${1:-}" in\n  -h) echo "usage: tool.sh"; exit 0;;\nesac\n')
        assert "mentions no --help" in run(), run()
        with open(script, "w") as fh:
            fh.write('#!/bin/sh\ncase "${1:-}" in\n  -h|--help) echo "usage: tool.sh"; exit 0;;\nesac\n')
        assert "mentions no `help` command" in run(), run()
        with open(script, "w") as fh:
            fh.write('#!/bin/sh\ncase "${1:-}" in\n  -h|--help) echo "usage: tool.sh"; exit 0;;\n'
                     '  help) echo "usage: tool.sh, in full"; exit 0;;\nesac\n')
        assert run() == ""


def test_cli_help_check_wants_help_from_a_no_arg_runnable_but_not_a_hook_or_test():
    """docs/rules/docs.md: a program's docs live inside it, behind -h and --help,
    options or not. A no-arg git hook or test is called, not typed."""
    check = os.path.join(CHECKS, "cli_help.py")
    with tempfile.TemporaryDirectory() as tmp:

        def run(rel, body):
            path = os.path.join(tmp, rel)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w") as fh:
                fh.write(body)
            os.chmod(path, os.stat(path).st_mode | stat.S_IXUSR)
            proc = subprocess.run([sys.executable, check, path], capture_output=True, text=True)
            assert proc.returncode == 0, proc.stderr
            return proc.stdout

        bare = "#!/bin/sh\necho hi\n"
        out = run("tool.sh", bare)
        assert "runnable mentions neither -h nor --help" in out, out
        # Both ways out are named: a sourced file, and a callback.
        assert "chmod -x" in out and "cli_help_allow.txt" in out, out
        # The suggested idioms pass as written: shell prints its header comment,
        # python its docstring.
        shell = out.split("shell, from the header comment: `")[1].split("`")[0]
        assert run("tool.sh", f"#!/bin/sh\n# Say hi.\n{shell}\necho hi\n") == ""
        idiom = out.split("python, from the module docstring: `")[1].split("`")[0]
        assert run("tool.py", f'#!/usr/bin/env python3\n"""Say hi."""\nimport sys\n{idiom}\n') == ""
        # argparse with no option added still answers -h and --help ...
        parse = ('#!/usr/bin/env python3\nimport argparse\n'
                 'argparse.ArgumentParser(description="Say hi.").parse_args()\n')
        assert run("tool.py", parse).count("mentions no `help` command") == 1
        helped = parse.replace("import argparse\n", 'import argparse, sys\n'
                               'if sys.argv[1:2] == ["help"]: print(__doc__); sys.exit(0)\n')
        assert run("tool.py", helped) == ""
        # ... unless help is off, and another object's parse_args binds nothing.
        assert "mentions neither" in run("tool.py", parse.replace('description="Say hi."', "add_help=False"))
        other = ('#!/usr/bin/env python3\nimport sys\n'
                 'class C:\n    def parse_args(self, a):\n        return a\n'
                 'C().parse_args(sys.argv[1:])\n')
        assert "mentions neither" in run("tool.py", other)
        # A no-arg hook or a runner-collected test is exempt ...
        for rel in ("hooks/pre-commit", ".githooks/pre-push", "githooks/pre-push",
                    "test_tool.py", "tool_test.py", "tool.test.ts"):
            assert run(rel, bare) == "", rel
        # ... a typed runner is not, and neither is a hook that parses options.
        for rel in ("tests/run_all.sh", "test_collage.sh"):
            assert "runnable mentions" in run(rel, bare), rel
        parsed = '#!/bin/sh\nif [ "$#" -lt 1 ]; then exit 2; fi\n'
        assert "mentions neither -h nor --help" in run("hooks/commit-msg", parsed)


def test_cli_help_check_leaves_argparse_alone_unless_add_help_is_off():
    """argparse binds -h and --help by default; a long-only flag is fine here,
    because short aliases are the optional half of the rule."""
    check = os.path.join(CHECKS, "cli_help.py")
    with tempfile.TemporaryDirectory() as tmp:
        script = os.path.join(tmp, "app.py")
        head = ("#!/usr/bin/env python3\nimport argparse, sys\n"
                'if sys.argv[1:2] == ["help"]: print("long"); sys.exit(0)\n'
                "\np = argparse.ArgumentParser()\n")
        with open(script, "w") as fh:
            fh.write(head + 'p.add_argument("--only", action="append")\np.parse_args()\n')
        os.chmod(script, os.stat(script).st_mode | stat.S_IXUSR)

        def run():
            proc = subprocess.run([sys.executable, check, script], capture_output=True, text=True)
            return proc.stdout

        assert run() == ""
        with open(script, "w") as fh:
            fh.write(head.replace("ArgumentParser()", "ArgumentParser(add_help=False)")
                     + 'p.add_argument("--only", action="append")\np.parse_args()\n')
        assert "mentions neither -h nor --help" in run(), run()
        with open(script, "w") as fh:
            fh.write(head.replace("ArgumentParser()", "ArgumentParser(add_help=False)")
                     + 'p.add_argument("-h", "--help", action="help")\np.parse_args()\n')
        assert run() == ""
        # A shared-flags parser that only feeds parents= turns no help off.
        common = 'common = argparse.ArgumentParser(add_help=False)\ncommon.add_argument("-q")\n'
        with open(script, "w") as fh:
            fh.write(head + common + 'sub = p.add_subparsers()\n'
                     'sub.add_parser("build", parents=[common])\np.parse_args()\n')
        assert run() == ""
        # A subcommand built with add_help=False does lose its help.
        with open(script, "w") as fh:
            fh.write(head + common + 'sub = p.add_subparsers()\n'
                     'sub.add_parser("build", parents=[common], add_help=False)\np.parse_args()\n')
        assert "mentions neither -h nor --help" in run(), run()


def test_cli_help_check_wants_a_help_command():
    """docs/rules/docs.md: -h and --help print short help, `<program> help` the long
    help. argparse's action="help" is the flag binding, not the command."""
    check = os.path.join(CHECKS, "cli_help.py")
    with tempfile.TemporaryDirectory() as tmp:

        def run(name, body):
            path = os.path.join(tmp, name)
            with open(path, "w") as fh:
                fh.write(body)
            os.chmod(path, os.stat(path).st_mode | stat.S_IXUSR)
            proc = subprocess.run([sys.executable, check, path], capture_output=True, text=True)
            assert proc.returncode == 0, proc.stderr
            return proc.stdout

        head = "#!/usr/bin/env python3\nimport argparse\np = argparse.ArgumentParser()\n"
        assert "mentions no `help` command" in run("a.py", head + "p.parse_args()\n")
        off = head.replace("ArgumentParser()", "ArgumentParser(add_help=False)")
        out = run("a.py", off + 'p.add_argument("-h", "--help", action="help")\np.parse_args()\n')
        assert "mentions no `help` command" in out, out
        sub = head + 'sub = p.add_subparsers()\nsub.add_parser("help")\np.parse_args()\n'
        assert run("a.py", sub) == ""
        shell = ('#!/bin/sh\ncase "${1:-}" in -h|--help) echo short; exit 0;; esac\n'
                 'if [ "$1" = help ]; then echo long; exit 0; fi\n')
        assert run("b.sh", shell) == ""
        # The word in prose is not a command.
        prose = '#!/bin/sh\n# -h, --help: print some help\necho hi\n'
        assert "no `help` command" in run("b.sh", prose)


def test_cli_help_check_reads_code_not_strings():
    """A test that writes a fake CLI into a string mentions sys.argv without
    parsing a single option: flagging it asked a test file for -h and --help
    (found on test_reddit_dl.py). Real argv use still owes the pair."""
    check = os.path.join(CHECKS, "cli_help.py")
    with tempfile.TemporaryDirectory() as tmp:
        script = os.path.join(tmp, "test_tool.py")

        def run():
            proc = subprocess.run([sys.executable, check, script], capture_output=True, text=True)
            assert proc.returncode == 0, proc.stderr
            return proc.stdout

        # sys.argv inside a fixture string is not a file that parses options.
        with open(script, "w") as fh:
            fh.write("#!/usr/bin/env python3\n"
                     "FAKE = 'import sys\\nprint(sys.argv[-1])\\n'\n"
                     "open('fake.py', 'w').write(FAKE)\n")
        os.chmod(script, os.stat(script).st_mode | stat.S_IXUSR)
        assert run() == "", run()
        # The same read in code, not in a string, is a CLI that owes the pair.
        with open(script, "w") as fh:
            fh.write('#!/usr/bin/env python3\nimport sys\nprint(sys.argv[1:])\n')
        assert "mentions neither -h nor --help" in run(), run()
        with open(script, "w") as fh:
            fh.write('#!/usr/bin/env python3\nimport sys\n'
                     'if sys.argv[1:2] in (["-h"], ["--help"], ["help"]):\n'
                     '    print("usage: test_tool.py")\n    sys.exit(0)\n')
        assert run() == "", run()


def test_cli_help_check_skips_non_executables_and_honours_the_allowlist():
    check = os.path.join(CHECKS, "cli_help.py")
    with tempfile.TemporaryDirectory() as tmp:
        script = os.path.join(tmp, "tool.sh")
        with open(script, "w") as fh:
            fh.write('#!/bin/sh\nif [ "$#" -eq 0 ]; then exit 2; fi\n')
        # No exec bit yet: a file nobody runs is not a command.
        proc = subprocess.run([sys.executable, check, script], capture_output=True, text=True)
        assert proc.stdout == "", proc.stdout
        os.chmod(script, os.stat(script).st_mode | stat.S_IXUSR)
        # A harness check reads paths on stdin; it is not a command.
        os.makedirs(os.path.join(tmp, "harness", "checks"))
        inside = os.path.join(tmp, "harness", "checks", "tool.sh")
        with open(inside, "w") as fh:
            fh.write('#!/bin/sh\nif [ "$#" -eq 0 ]; then exit 2; fi\n')
        os.chmod(inside, os.stat(inside).st_mode | stat.S_IXUSR)
        # The allowlist lives in the private repo; this run points at a fixture.
        spec = importlib.util.spec_from_file_location("cli_help", check)
        module = importlib.util.module_from_spec(spec)
        old_argv, cwd = sys.argv, os.getcwd()
        sys.argv = ["cli_help.py", script, inside]
        allow = os.path.join(tmp, "allow.txt")
        try:
            spec.loader.exec_module(module)
            os.chdir(tmp)
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                module.main()
            out = buf.getvalue()
            assert "tool.sh:1: mentions" in out, out
            assert "harness/checks" not in out, out
            with open(allow, "w") as fh:
                fh.write("# not a CLI app\n" + os.path.basename(script) + "\n")
            module.ALLOW = allow
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                module.main()
            assert buf.getvalue() == "", buf.getvalue()
        finally:
            sys.argv, _ = old_argv, os.chdir(cwd)


def test_cli_help_check_skips_the_scratch_dir():
    """A probe under ~/tmp dies with the session, so the six-months-later author
    the rule protects never meets it. The boundary is the scratch path: one
    directory over, the same file is a finding again."""
    check = os.path.join(CHECKS, "cli_help.py")
    with tempfile.TemporaryDirectory() as tmp:
        scratch = os.path.join(tmp, "tmp")
        os.makedirs(scratch)
        script = os.path.join(scratch, "probe.py")
        body = '#!/usr/bin/env python3\nimport sys\nprint(sys.argv[1])\n'
        with open(script, "w") as fh:
            fh.write(body)
        os.chmod(script, os.stat(script).st_mode | stat.S_IXUSR)
        spec = importlib.util.spec_from_file_location("cli_help", check)
        module = importlib.util.module_from_spec(spec)
        old_argv = sys.argv
        sys.argv = ["cli_help.py", script]
        try:
            spec.loader.exec_module(module)
            module.SCRATCH = os.path.realpath(scratch)
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                module.main()
            assert buf.getvalue() == "", buf.getvalue()
            # Not the scratch dir: a temp file anywhere else still owes the pair.
            module.SCRATCH = os.path.realpath(os.path.join(tmp, "elsewhere"))
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                module.main()
            assert "mentions neither -h nor --help" in buf.getvalue(), buf.getvalue()
        finally:
            sys.argv = old_argv


def run_rule_review(text):
    check = os.path.join(CHECKS, "rule_review.py")
    with tempfile.TemporaryDirectory() as tmp:
        rule = os.path.join(tmp, "rule.md")
        with open(rule, "w") as fh:
            fh.write(text)
        proc = subprocess.run([sys.executable, check, rule], capture_output=True, text=True)
    assert proc.returncode == 0, proc.stderr
    return proc.stdout


def test_rule_review_wants_a_date_at_most_30_days_old():
    day = lambda n: datetime.date.today() - datetime.timedelta(days=n)
    dated = lambda value: f"---\nlast_reviewed: {value}\n---\n\n# Rule\n"
    assert run_rule_review(dated(day(0))) == ""
    assert run_rule_review(dated(day(30))) == ""
    assert "31 days ago" in run_rule_review(dated(day(31)))
    assert "in the future" in run_rule_review(dated(day(-1)))
    assert "not a YYYY-MM-DD" in run_rule_review(dated("soon"))
    assert "not a YYYY-MM-DD" in run_rule_review(dated("2026-13-40"))
    assert "no last_reviewed" in run_rule_review("---\nname: x\n---\n\n# Rule\n")
    assert "no YAML frontmatter" in run_rule_review("# Rule\n")


def test_skill_frontmatter_flags_a_missing_block():
    # The motivating case: a sweep that did not know frontmatter rewrote it away,
    # and the file stayed valid markdown, so nothing else fired.
    check = os.path.join(CHECKS, "skill_frontmatter.py")
    with tempfile.TemporaryDirectory() as tmp:
        skill = os.path.join(tmp, "skills", "demo", "SKILL.md")
        os.makedirs(os.path.dirname(skill))
        with open(skill, "w") as fh:
            fh.write("______________________________________________________________________\n\n## name: demo description: gone\n")
        proc = subprocess.run([sys.executable, check, skill], capture_output=True, text=True)
        assert proc.returncode == 0, proc.stderr
        assert "no YAML frontmatter" in proc.stdout, proc.stdout
        assert "name: demo" in proc.stdout, proc.stdout  # the fix names the directory


def test_skill_frontmatter_wants_the_directory_name_and_a_description():
    check = os.path.join(CHECKS, "skill_frontmatter.py")
    with tempfile.TemporaryDirectory() as tmp:
        skill = os.path.join(tmp, "skills", "demo", "SKILL.md")
        os.makedirs(os.path.dirname(skill))
        with open(skill, "w") as fh:
            fh.write("---\nname: other\n---\n\n# demo\n")
        proc = subprocess.run([sys.executable, check, skill], capture_output=True, text=True)
        assert proc.returncode == 0, proc.stderr
        assert "does not match the directory" in proc.stdout, proc.stdout
        assert "no description" in proc.stdout, proc.stdout


def test_skill_frontmatter_is_quiet_on_a_good_skill():
    check = os.path.join(CHECKS, "skill_frontmatter.py")
    with tempfile.TemporaryDirectory() as tmp:
        skill = os.path.join(tmp, "skills", "demo", "SKILL.md")
        os.makedirs(os.path.dirname(skill))
        with open(skill, "w") as fh:
            fh.write('---\nname: "demo"\ndescription: Use when testing the check.\n---\n\n# demo\n')
        proc = subprocess.run([sys.executable, check, skill], capture_output=True, text=True)
        assert proc.returncode == 0, proc.stderr
        assert proc.stdout.strip() == "", proc.stdout


def test_markdown_list_indent_wants_steps_of_four_and_one_space():
    check = os.path.join(CHECKS, "markdown_list_indent.py")
    with tempfile.TemporaryDirectory() as tmp:
        doc = os.path.join(tmp, "list.md")
        with open(doc, "w") as fh:
            fh.write("---\nx:\n  - y\n---\n")             # 1-4 frontmatter
            fh.write("- a\n    - b\n        1. c\n")       # 5-7 good
            fh.write("  - two\n-   wide\n1.  num\n")       # 8-10 bad
            fh.write("```\n  - code\n```\n---\n* * *\n")  # 11-15 skipped
        proc = subprocess.run([sys.executable, check, doc], capture_output=True, text=True)
        assert proc.returncode == 0, proc.stderr
        flagged = [line.split(":")[1] for line in proc.stdout.splitlines()]
        assert flagged == ["8", "9", "10"], proc.stdout
        assert "fix:" in proc.stdout, proc.stdout


def run_md_check(name, path):
    proc = subprocess.run([sys.executable, os.path.join(CHECKS, name), path], capture_output=True, text=True)
    assert proc.returncode == 0, proc.stderr
    return [line.split(":")[1] for line in proc.stdout.splitlines()], proc.stdout


def test_markdown_swallowed_list_flags_only_lists_pandoc_joins_to_a_paragraph():
    with tempfile.TemporaryDirectory() as tmp:
        doc = os.path.join(tmp, "list.md")
        with open(doc, "w") as fh:
            fh.write("Probes:\n1. a\n2. b\n\n")           # 1-4 bad at 2, reported once
            fh.write("> Quote:\n> - a\n\n")               # 5-7 bad at 6
            fh.write("Good:\n\n- a\n  more\n    - b\n\n")  # 8-13 blank line above, nested
            fh.write("- p\n\n  para\n- q\n\n")           # 14-18 item after a paragraph
            fh.write("```\nT:\n- code\n```\n")           # 19-22 fenced
        flagged, out = run_md_check("markdown_swallowed_list.py", doc)
        assert flagged == ["2", "6"], out
        assert "fix:" in out, out

        with open(doc, "w") as fh:
            fh.write("Probes:\n\n1. a\n2. b\n")
        flagged, out = run_md_check("markdown_swallowed_list.py", doc)
        assert flagged == [], out


def test_markdown_swallowed_list_reports_each_list_once():
    with tempfile.TemporaryDirectory() as tmp:
        doc = os.path.join(tmp, "wrapped.md")
        with open(doc, "w") as fh:
            fh.write("Label:\n- one\n  more\n- two\n  more\n- three\n\n")  # 1-7 one list, bad at 2
            fh.write("> Quote:\n> - a\n>   more\n> - b\n>\n")           # 8-12 bad at 9
            fh.write("> Next:\n> - c\n\n")                              # 13-15 bad at 14
            fh.write("Code:\n- d\n  more\n```\nx\n```\nLast:\n- e\n")    # 16-23 bad at 17 and 23
        flagged, out = run_md_check("markdown_swallowed_list.py", doc)
        assert flagged == ["2", "9", "14", "17", "23"], out


def test_markdown_line_length_flags_long_lines_but_not_one_long_token():
    long = "word " * 17                                   # 85 columns
    with tempfile.TemporaryDirectory() as tmp:
        doc = os.path.join(tmp, "long.md")
        with open(doc, "w") as fh:
            fh.write("---\ntitle: " + "x" * 90 + "\n---\n")        # 1-3 frontmatter: exempt
            fh.write(long + "\n")                                    # 4 too long
            fh.write("See " + "https://example.com/" + "a" * 90 + "\n")  # 5 one URL: exempt
            fh.write("| " + "c" * 85 + " |\n")                     # 6 table row: too long
            fh.write("short line\n")                                 # 7 fine
            fh.write("世界 " * 17 + "\n")                             # 8 84 columns wide
        flagged, out = run_md_check("markdown_line_length.py", doc)
        assert flagged == ["4", "6", "8"], out
        assert "fix:" in out, out


def test_markdown_line_length_leaves_unchanged_lines_alone():
    with tempfile.TemporaryDirectory() as tmp:
        doc = os.path.join(tmp, "old.md")
        old = ("old " * 22).strip()                           # 87 columns, committed
        with open(doc, "w") as fh:
            fh.write(old + "\nshort\n")
        git = lambda *a: subprocess.run(["git", "-C", tmp, *a], capture_output=True, check=True)
        git("init", "-q")
        git("-c", "user.name=t", "-c", "user.email=t@example.com", "add", ".")
        git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "x", "--no-verify")
        with open(doc, "w") as fh:
            fh.write(old + "\n" + "new " * 22 + "\n")    # line 2 changed, now 88 columns
        flagged, out = run_md_check("markdown_line_length.py", doc)
        assert flagged == ["2"], out


def test_markdown_table_align_flags_ragged_tables_only():
    with tempfile.TemporaryDirectory() as tmp:
        doc = os.path.join(tmp, "table.md")
        with open(doc, "w") as fh:
            fh.write("| a   | b |\n| --- | - |\n| x   | y |\n\n")    # 1-3 aligned
            fh.write("| a | b |\n| --- | --- |\n| xx | y |\n\n")    # 5-7 ragged
            fh.write("```\n| a | b |\n| --- | --- |\n```\n\n")     # 9-12 code: skipped
            fh.write("| 世界 | b |\n| ---- | - |\n")                 # 14-15 wide chars aligned
            fh.write("\n| a \\| b | c |\n| ------ | - |\n")       # 17-18 escaped pipe, aligned
        flagged, out = run_md_check("markdown_table_align.py", doc)
        assert flagged == ["6"], out
        assert "fix:" in out, out


MEMORY_DESCRIPTOR = """%rec: Entry
%key: Id
%mandatory: Title Type Date Tag Memory
%allowed: Id Title Type Date Tag Memory Machine Path
%unique: Title Type Date Memory
%type: Id regexp /^[a-z0-9_]+$/
%type: Tag regexp /^[a-z0-9_-]+$/
%type: Type enum fact fix decision preference
%type: Date date
"""


def run_memory_rec(*records):
    """Findings, through the dispatcher, for a memory.rec with these records."""
    base = "Id: r{}\nTitle: t\nType: fact\nDate: 2026-12-17\nTag: {}\n{}Memory: m\n+ Path: /gone/in/text\n"
    with tempfile.TemporaryDirectory() as root:
        path = os.path.join(root, "memory.rec")
        with open(path, "w") as fh:
            fh.write("\n".join([MEMORY_DESCRIPTOR] + [base.format(i, *r) for i, r in enumerate(records)]))
        run = subprocess.run([sys.executable, LINT, "--check", "memory_rec", "--json", path],
                             capture_output=True, text=True)
        assert run.returncode in (0, 1), run.stdout + run.stderr
        return run.returncode, run.stdout


def test_memory_rec_is_quiet_on_good_records():
    other = "Machine: demo-box\nPath: /gone/on/another/machine\n"
    code, out = run_memory_rec(("demo", ""), ("task-demo-2", "Path: /\nPath: ~\n"), ("demo", other))
    assert code == 0, out
    assert run_memory_rec()[0] == 0  # no records yet


def test_memory_rec_flags_a_bad_tag_a_gone_path_and_a_trailing_slash():
    here = os.uname().nodename.split(".")[0]
    for record, want in (
        (("Bad Tag", ""), "regexp"),
        (("demo", "Path: /gone/file\n"), "Path is gone: /gone/file"),
        (("demo", f"Machine: demo-box\nMachine: {here}\nPath: /gone/file\n"), "Path is gone"),
        (("demo", "Path: /usr/\n"), "fix: write Path: /usr"),
        (("demo", "Colour: red\n"), "Colour"),
    ):
        code, out = run_memory_rec(record)
        assert code == 1 and want in out, (record, out)
        assert "/gone/in/text" not in out, out


def test_app_install_dir_flags_installs_outside_my_apps_and_the_dock():
    check = os.path.join(CHECKS, "app_install_dir.py")
    bad = {
        "Makefile": "install: app\n\tcp -R X.app /Applications/\n",
        "build_app": 'app_dir="${app_dir:-$HOME/Applications}"\n',
        "dock.py": 'APP = Path.home() / "Applications" / "X.app"\n'
                   'subprocess.run(["killall", "Dock"])\n',
        "AGENTS.md": "Run:\n\n```sh\nditto dist/X.app ~/Applications/X.app\n```\n",
        "other.sh": 'ditto X.app "$HOME/Applications/MosaixDesign_Apps/Other/X.app"\n',
    }
    good = {
        "Makefile": "install: app\n\trsync -a X.app/ $(HOME)/Applications/My_Apps/X.app/\n",
        "build_app": 'app_dir="${app_dir:-$HOME/Applications/My_Apps}"\n',
        "dock.py": 'APP = Path.home() / "Applications" / "My_Apps" / "X.app"\n'
                   'CHROME = "/Applications/Google Chrome.app"\n',
        # prose explaining the rule, and a lookup that is not an install
        "AGENTS.md": "Never `cp` into /Applications or run `killall Dock`.\n\n"
                     "```sh\nfor base in /Applications ~/Applications; do ls $base; done\n```\n",
        "ok.sh": "cp -R X.app /Applications/  # lint:ignore\n",
        "felis.sh": 'ditto X.app "$HOME/Applications/MosaixDesign_Apps/Felis/X.app"\n',
        "groups.sh": 'ditto X.app "$HOME/Applications/My_Apps/Journals/X.app"\n'
                     'ditto X.app "$HOME/Applications/My_Apps/Tools/X.app"\n'
                     'ditto X.app "$HOME/Applications/My_Apps/Media_Editor/X.app"\n'
                     'ditto X.app "$HOME/Applications/My_Apps/Others/X.app"\n',
    }
    with tempfile.TemporaryDirectory() as tmp:
        for name, files in (("bad", bad), ("good", good)):
            os.mkdir(os.path.join(tmp, name))
            for fname, text in files.items():
                with open(os.path.join(tmp, name, fname), "w") as fh:
                    fh.write(text)
        paths = lambda name: [os.path.join(tmp, name, f) for f in sorted(os.listdir(os.path.join(tmp, name)))]
        out = subprocess.run([sys.executable, check, *paths("bad")], capture_output=True, text=True)
        assert out.returncode == 0, out.stderr
        flagged = {line.split(":")[0].rsplit("/", 1)[1] + ":" + line.split(":")[1] for line in out.stdout.splitlines()}
        assert flagged == {"AGENTS.md:4", "Makefile:2", "build_app:1", "dock.py:1", "dock.py:2", "other.sh:1"}, out.stdout
        assert "My_Apps" in out.stdout and "never pinned" in out.stdout, out.stdout
        clean = subprocess.run([sys.executable, check, *paths("good")], capture_output=True, text=True)
        assert clean.stdout == "", clean.stdout


def run_skill_improve_step(repo: str, body: str, description: str = "Use when testing the check.") -> str:
    """skill_improve_step.py over one SKILL.md in a throwaway repo named `repo`."""
    check = os.path.join(CHECKS, "skill_improve_step.py")
    with tempfile.TemporaryDirectory() as tmp:
        root = os.path.join(tmp, repo)
        skill = os.path.join(root, "skills", "demo", "SKILL.md")
        os.makedirs(os.path.dirname(skill))
        os.makedirs(os.path.join(root, ".git"))
        with open(skill, "w") as fh:
            fh.write(f"---\nname: demo\ndescription: {description}\n---\n\n# demo\n\n{body}")
        proc = subprocess.run([sys.executable, check, skill], capture_output=True, text=True)
        assert proc.returncode == 0, proc.stderr
        return proc.stdout


IMPROVE_STEP = "## 7. Improve this skill\n\nEvery suggestion follows\n[skill_improvement.md](../../docs/rules/skill_improvement.md).\n"


def test_skill_improve_step_flags_a_skill_without_the_step():
    # The motivating case: 17 of 21 skills had no step and nothing said so.
    assert "no 'Improve this skill' step" in run_skill_improve_step("agent1", "## 1. Look first\n")
    assert "no 'Improve this skill' step" in run_skill_improve_step("agent2", "## 1. Look first\n")


def test_skill_improve_step_wants_the_link_and_a_quiet_description():
    out = run_skill_improve_step("agent1", "## Improve this skill\n\nSuggest an edit.\n")
    assert "does not link skill_improvement.md" in out, out
    out = run_skill_improve_step("agent1", IMPROVE_STEP, "Does a thing. After the run it reviews itself and suggests an edit.")
    assert "description says the skill improves itself" in out, out


def test_skill_improve_step_is_quiet_on_a_good_skill_and_on_other_repos():
    assert run_skill_improve_step("agent1", IMPROVE_STEP).strip() == ""
    assert run_skill_improve_step("build-box", "## 1. Look first\n").strip() == ""


def test_skill_improve_step_checks_only_new_skills_in_other_repos():
    # In a repo outside agent1 and agent2, a skill made before the rule is left
    # alone; one made after it, or not committed yet, is held to it.
    check = os.path.join(CHECKS, "skill_improve_step.py")
    with tempfile.TemporaryDirectory() as tmp:
        root = os.path.join(tmp, "build-box")
        old, new = (os.path.join(root, "skills", n, "SKILL.md") for n in ("old", "new"))
        for path in (old, new):
            os.makedirs(os.path.dirname(path))
            with open(path, "w") as fh:
                fh.write("---\nname: x\ndescription: Use when testing.\n---\n\n# x\n")
        env = dict(os.environ, GIT_AUTHOR_DATE="2026-11-01T12:00:00", GIT_COMMITTER_DATE="2026-11-01T12:00:00")
        git = ["git", "-C", root, "-c", "user.name=demo", "-c", "user.email=demo@example.com", "-c", "core.hooksPath=/dev/null"]
        subprocess.run(git[:3] + ["init", "-q"], check=True)
        subprocess.run(git + ["add", old], check=True)
        subprocess.run(git + ["commit", "-q", "-m", "old skill"], check=True, env=env)
        proc = subprocess.run([sys.executable, check, old, new], capture_output=True, text=True)
        assert proc.returncode == 0, proc.stderr
        assert "new/SKILL.md:1: no 'Improve this skill' step" in proc.stdout, proc.stdout
        assert "old/SKILL.md" not in proc.stdout, proc.stdout


if __name__ == "__main__":
    failures = 0
    for name, func in sorted(globals().items()):
        if not name.startswith("test_") or not callable(func):
            continue
        try:
            func()
        except AssertionError as e:
            failures += 1
            print(f"FAIL {name}: {e}")
        else:
            print(f"ok   {name}")
    sys.exit(1 if failures else 0)


def test_installer_apply_wants_apply_in_a_top_folder_installer():
    """A top-folder install.sh or install.py must handle --apply; deeper ones are not installers."""
    check = os.path.join(CHECKS, "installer_apply.py")
    with tempfile.TemporaryDirectory() as root:
        os.makedirs(os.path.join(root, ".git"))
        os.makedirs(os.path.join(root, "tools"))
        good = os.path.join(root, "install.sh")
        bad = os.path.join(root, "install.py")
        deep = os.path.join(root, "tools", "install.sh")
        with open(good, "w") as fh:
            fh.write('#!/bin/bash\n[ "$1" = --apply ] || exit 0\n')
        for path in (bad, deep):
            with open(path, "w") as fh:
                fh.write("#!/usr/bin/env python3\nprint('installed: x')\n")
        run = subprocess.run([sys.executable, check, good, bad, deep], capture_output=True, text=True)
        assert run.returncode == 0, run.stderr
        assert bad in run.stdout and "fix:" in run.stdout, run.stdout
        assert good not in run.stdout and deep not in run.stdout, run.stdout
