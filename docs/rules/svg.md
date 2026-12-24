---
last_reviewed: 2026-12-04
---

# SVG

After you create or edit an `.svg`, lint it before you call it done:
`python3 ~/repos/agent1/harness/lint.py FILE.svg` (xmllint, then svglint; no
formatter, see the formatter rule in [experimental.md](experimental.md)).
[svg_lint.py](../../harness/checks/svg_lint.py) also runs on every SVG the
session touched when the run stops. Render it with `rsvg-convert` too when how
it looks matters.
