"""Tests for skills/ideas/ideas.py, run on a throwaway ideas folder.

Run: timeout 60 python3 harness/tests/test_ideas.py
     (or: timeout 60 python3 -m pytest -q harness/tests/test_ideas.py)
"""
import json
import os
import subprocess
import sys
import tempfile

TOOL = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
                    "skills", "ideas", "ideas.py")


def run(folder, *args):
    env = dict(os.environ, AGENT_IDEAS_DIR=folder)
    env.pop("REX_BLOCK", None)
    done = subprocess.run([sys.executable, TOOL, *args], capture_output=True, text=True, env=env)
    return done.returncode, done.stdout, done.stderr


def test_help_is_exit_0_and_a_bare_call_is_exit_1():
    with tempfile.TemporaryDirectory() as tmp:
        for flag in ("-h", "--help", "help"):
            code, out, _ = run(tmp, flag)
            assert code == 0 and out.startswith("ideas - ")
        code, out, err = run(tmp, )
        assert code == 1 and out == "" and "Usage:" in err
        code, _, err = run(tmp, "bogus")
        assert code == 1 and err == "ideas: 'bogus' is not a command, see 'ideas.py --help'\n"


def test_a_new_idea_waits_and_is_counted_and_listed():
    with tempfile.TemporaryDirectory() as tmp:
        folder = os.path.join(tmp, "ideas")
        assert run(folder, "count")[1] == "0\n"
        code, out, _ = run(folder, "new", "--title", "Check a helper's work", "--project", "demo")
        path = out.strip()
        assert code == 0 and os.path.basename(path).endswith("_check_a_helper_s_work.md")
        text = open(path, encoding="utf-8").read()
        assert "title: Check a helper's work\n" in text and "state: waiting\n" in text and "## Evidence" in text
        # The same title on the same day gets its own file.
        second = run(folder, "new", "--title", "Check a helper's work")[1].strip()
        assert second != path and second.endswith("_2.md")
        assert run(folder, "count")[1] == "2\n"
        listed = json.loads(run(folder, "list", "--json")[1])
        assert [i["project"] for i in listed][0] == "demo" and all(i["state"] == "waiting" for i in listed)
        assert run(folder, "new")[0] == 1


def test_states_decide_what_waits():
    with tempfile.TemporaryDirectory() as tmp:
        names = [os.path.basename(run(tmp, "new", "--title", t)[1].strip()) for t in ("one", "two", "three", "four")]
        for name, state in zip(names, ("later", "declined", "done", "waiting")):
            assert run(tmp, "set", name, state) == (0, f"{name}: {state}\n", "")
        # Waiting and later both wait; done and declined do not.
        assert run(tmp, "count")[1] == "2\n"
        out = run(tmp, "list")[1]
        assert "Ideas waiting: 2" in out and "(" in out and ", later)" in out and "two" not in out
        assert len(json.loads(run(tmp, "list", "--all", "--json")[1])) == 4
        # A readme or a plan in the folder is not an idea.
        open(os.path.join(tmp, "README.md"), "w").write("# notes\n")
        open(os.path.join(tmp, "plan.md"), "w").write("# plan\n")
        assert run(tmp, "count")[1] == "2\n"
        assert run(tmp, "set", names[0], "maybe")[0] == 1
        assert run(tmp, "set", "nope.md", "done")[0] == 1


def test_open_prints_its_command_on_a_dry_run_and_refuses_outside_rex():
    with tempfile.TemporaryDirectory() as tmp:
        code, out, _ = run(tmp, "open", "--dry-run")
        assert code == 0 and out == 'rex window new ideas -- claude "/agents:ideas review"\n'
        code, _, err = run(tmp, "open")
        assert code == 1 and err.startswith("ideas: not in a Rex terminal")


if __name__ == "__main__":
    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for test in tests:
        test()
        print(f"ok  {test.__name__}")
    print(f"{len(tests)} passed")
