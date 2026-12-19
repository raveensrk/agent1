# AGENTS

Installed by `~/repos/agent1/install.py`: edit the source in
`~/repos/agent1/config/agents/`, not this copy.

Machine-wide instructions for any agent working under `~`. They live in the
global instruction file, which Claude Code, pi and Codex already load on
their own. This file only imports it, for a harness that has no global file.
An import of a file already loaded is skipped, so nothing loads twice.

@~/.claude/CLAUDE.md
