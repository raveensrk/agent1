# paint-reply

A Claude Code mod that paints each assistant reply in place with
`agent1-paint`: bat colors it with the Pandoc Markdown syntax and the
pandoc-dark theme. `/paint-pane` also opens a pane with the last reply.

Needs `~/.local/bin/agent1-paint`, built by `install.py`. `install.py` also
loads the mod from this folder: it sets `CLAUDE_CODE_PLUGIN_DIRS` in
`~/.claude/settings.json`, so Claude Code hot-reloads it on every save, with no
`/reload-plugins`. A new setting takes one restart of Claude Code.
