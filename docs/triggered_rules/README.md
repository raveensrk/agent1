# Triggered rules

Rules that load only when a session touches a matching file, not at session
start. Each file names its trigger in YAML frontmatter:

```yaml
---
trigger: "*.md, *.markdown"
---
```

`trigger` is a comma-separated list of globs matched against a file's name.
The first read, create or edit of a matching file in a session adds the whole
rule file to the context, once. These do not count: a delete, a call that
failed (the file is not there after it), and an agent rule file - anything
under `~/repos/agent1/docs`, `~/repos/agent2`, `~/.codex`, `~/.claude` or
`~/.pi`, or a file named `AGENTS.md` or `CLAUDE.md`.

[triggered_rules.ts](../../harness/extensions/triggered_rules.ts) does it: pi
loads it as an extension, and Claude Code and Codex run it through
`hook.ts triggered` on PostToolUse.

These files live outside [docs/rules](../rules/README.md) on purpose: every
file there must load at session start, and
[startup_read.ts](../../harness/extensions/startup_read.ts) warns when one
does not.

A file here with no `trigger` loads never; this README is one.

- [markdown.md](markdown.md) - `*.md`, `*.markdown`
