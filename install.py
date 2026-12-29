#!/usr/bin/env python3
# install-in-place
"""Set up every AI agent harness from this repo. Dry-run by default.

  pi      ~/.pi/agent/settings.json `packages` lists ~/repos/agent1, and
          package.json `pi` declares skills/, docs/prompts/,
          harness/extensions/ and config/pi/extensions/.
  claude  ~/.claude/settings.json enables plugin agents@raveen-agents, a
          directory marketplace read live from .claude-plugin/.

  instructions  config/agents/AGENTS.md is copied to ~/.claude/CLAUDE.md,
          ~/.pi/agent/AGENTS.md and ~/.codex/AGENTS.md;
          config/agents/home_AGENTS.md to ~/AGENTS.md, which only
          imports ~/.claude/CLAUDE.md, so nothing loads twice in ~.
          AGENTS.md includes config/agents/startup_reading.md. Private
          rules stay in
          ~/repos/agent2, which these files link to.
  settings  config/claude/settings.json and config/pi/settings.json are
          merged key by key into the live files. Entries that still name
          the old ~/dot/config/ paths are dropped.
  theme   the powerline footer theme is copied where pi-powerline-footer
          reads it.
  playwright  config/playwright/cli.config.json is copied to
          ~/.playwright, so playwright-cli loads effects.js from this repo:
          it draws each action in a visible browser window.
  builds  scripts/ai_model_bench_report_go, skills/screen-pilot/tool
          (pilot) and harness/paint (agent1-paint, the reply painter) are
          built into ~/.local/bin. A missing toolchain skips that build.
  patch   scripts/pi_timeout_label.py patches pi's timeout label.
  deps    config/deps.toml lists the programs agent1 needs. Each missing
          one is installed first (before the builds) by the first way whose
          tool exists: brew, cargo, npm, pip, pipx or go. apt and other sudo
          ways are never run: they are printed as one line to run yourself.
          --check exits 1 only for a missing required program; a missing
          optional one is a warning. AGENT1_OS=macos|ubuntu overrides the
          detected system; AGENT1_NO_DEPS skips the step.
  skills  config/external_skills.json lists skills from other GitHub repos,
          each pinned to one commit, copied into ~/.agents/skills and
          ~/.claude/skills.

Usage:
  ./install.py              show the plan
  ./install.py --apply      write it
  ./install.py --check      exit 1 when the harnesses drifted from the repo
  ./uninstall.py --apply    unregister, and trash copies still unedited
  ./install.py -h, --help   all flags

The mechanics live in harness/install_lib.py, shared by every repo that
ships skills.
"""
import os
import subprocess
import sys

REPO = os.path.dirname(os.path.realpath(__file__))
sys.path.insert(0, os.path.join(REPO, "harness"))
import install_lib  # noqa: E402

# Skills copied from other GitHub repos, each pinned to one commit.
SKILLS = os.path.join(REPO, "config", "external_skills.json")

# Programs agent1 needs, installed when missing.
DEPS = os.path.join(REPO, "config", "deps.toml")

# (source, target, harness home, expand ~/)
MERGES = [
    ("config/pi/settings.json", "~/.pi/agent/settings.json", "~/.pi", False),
    ("config/claude/settings.json", "~/.claude/settings.json", "~/.claude", True),
]

# (source, target, harness home)
COPIES = [
    ("config/agents/AGENTS.md", "~/.pi/agent/AGENTS.md", "~/.pi"),
    ("config/agents/AGENTS.md", "~/.claude/CLAUDE.md", "~/.claude"),
    ("config/agents/AGENTS.md", "~/.codex/AGENTS.md", "~/.codex"),
    ("config/agents/home_AGENTS.md", "~/AGENTS.md", "~"),
    ("config/pi/extensions/powerline-footer/theme.json",
     "~/.pi/agent/extensions/powerline-footer/theme.json", "~/.pi"),
    ("config/playwright/cli.config.json", "~/.playwright/cli.config.json", "~"),
    ("scripts/agent1-features", "~/.local/bin/agent1-features", "~/.local"),
    ("scripts/agent1-jev", "~/.local/bin/agent1-jev", "~/.local"),
]

# (Go, Rust or Swift source dir, installed binary)
BUILDS = [
    ("scripts/ai_model_bench_report_go", "~/.local/bin/ai-model-bench-report"),
    ("skills/screen-pilot/tool", "~/.local/bin/pilot"),
    ("harness/paint", "~/.local/bin/agent1-paint"),
]

# Paths that moved here from the dotfiles repo.
RETIRED = ["~/dot/config/"]


def patch_pi(run, opts):
    """Pi's timeout label patch; it prints its own plan. AGENT1_NO_PI_PATCH skips it."""
    if opts.uninstall or opts.check or os.environ.get("AGENT1_NO_PI_PATCH"):
        return
    print("\n== pi timeout label patch", flush=True)
    flags = ["--apply"] if run.apply else []
    done = subprocess.run([sys.executable, os.path.join(REPO, "scripts", "pi_timeout_label.py"),
                           *flags], stdin=subprocess.DEVNULL)
    if done.returncode:
        run.conflicts += 1


def after(run, opts):
    """Patch pi."""
    patch_pi(run, opts)


if __name__ == "__main__":
    if sys.argv[1:] == ["help"]:
        sys.argv[1] = "--help"
    sys.exit(install_lib.main(REPO, sys.argv[1:], skills=install_lib.load(SKILLS)["skills"],
                              merges=MERGES, copies=COPIES, builds=BUILDS, retired=RETIRED,
                              after=after, deps=DEPS))
