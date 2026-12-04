# Plan: agent1 installs every AI agent harness

Decided 2026-12-04. agent1's installer takes over all AI agent harness
setup from the dotfiles repo, so one repo owns it and nothing else copies
over its files.

## Decisions

1. `install.py` takes over everything the dotfiles harness step does
   (`lib/agents.py` there), the Go tool build included.
2. The entry point stays `install.py`, same flags: dry run by default,
   `--apply`, `--check`, `--uninstall`. No `install.sh`.
3. The dotfiles `install.sh` and `uninstall.sh` drop their agents step.
   agent1's and agent2's installers are run by hand, on their own.
4. agent1 writes the public instruction file to `~/.claude/CLAUDE.md`,
   `~/.pi/agent/AGENTS.md`, `~/.codex/AGENTS.md`, and the machine-wide one
   to `~/AGENTS.md`. Both carry the Startup reading section and the link to
   [docs/rules/README.md](docs/rules/README.md).
5. Private rules live in the private agent2 repo's `AGENTS.md`. agent1's
   file only links to it; nothing is merged into the copies.
6. General pi extensions move into agent1. Extensions that show the
   owner's own paid accounts move into agent2.
7. Claude Code and pi `settings.json` sources move into agent1, merged key
   by key into the live files as today.
8. The empty `mcp.json` (no servers) is dropped.
9. The `~/.agents` Claude plugin manifests move into agent1, author
   `agent1`.
10. The `ai-model-bench-report` Go tool moves into agent1.
11. The email signature rule moves from
    [experimental.md](docs/rules/experimental.md) into agent2.
12. The installer's tests move with the code.

## Build steps

1. Add the instruction file sources under `config/` with the Startup
   reading section; copy rules (copy, trash on uninstall when unchanged)
   from the old step.
2. Move the copy, merge, plugin, theme and build steps into
   `harness/install_lib.py`, called from `install.py`.
3. Move the general pi extensions and the settings sources; point pi's
   package list at agent1.
4. Move the tests; run them on a temp home only.
5. agent2: add the personal rules and account extensions; its
   `install.py` registers them.
6. Dotfiles repo: delete the harness step, its sources and tests; update
   its README and AGENTS.md.
7. Run `install.py --check` on the real home, show the plan, apply after
   a yes. Check that `--check` is clean afterwards.

## Done when

- `install.py --check` exits 0 on this machine.
- The dotfiles repo holds no AI harness file.
- A fresh temp home gets every harness file from agent1 and agent2 alone.
