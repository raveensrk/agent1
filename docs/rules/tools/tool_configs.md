---
last_reviewed: 2026-12-26
---

# Where a tool's config goes

1. A tool I use by hand, such as Vim or Ghostty: `~/dot/config`, installed by
   `~/dot/install.sh`.
2. An AI agent harness (pi, Claude Code, Codex), or a tool that only agents
   run, such as `playwright-cli`: agent1's `config/`, installed by
   `~/repos/agent1/install.py`.
3. A tool that both of us run counts as mine: rule 1.

Never install a config as a symlink. Read `~/dot/AGENTS.md` before searching
for a tool's config.
