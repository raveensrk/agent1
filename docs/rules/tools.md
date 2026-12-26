---
last_reviewed: 2026-12-26
---

# Tools

- Repo layout (`docs/`, `scripts/`, `inbox.md`, …) lives in that repo's
  `AGENTS.md`.
- Tool list: read @../notes/dev_tools.md before choosing a tool and
  prefer a tool listed there over an unlisted one.
- Shared Rust code goes in `~/repos/lib`, as a crate in its Cargo
  workspace, and apps fetch it by git tag. Never copy shared code from one
  app into another: move it into a lib crate, tag a release, and point every
  app at the tag.

@tools/tool_configs.md
