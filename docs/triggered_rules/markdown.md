---
last_reviewed: 2026-11-02
trigger: "*.md, *.markdown"
---

# Markdown

1. Real file references use Markdown links. Inline and fenced code are for
   literal text and syntax examples, not navigable file references. A link label
   may use inline code: `` [`guide.md`](doc/guide.md) ``.
2. Prefer relative link destinations inside repo documents. For spaces, use
   `%20` or an angle-bracket destination: `[Guide](<doc/my guide.md>)`.
3. Markdown does not expand `~`, `$VAR` or `${VAR}` in link destinations. Do not
   assume a renderer does; use them only when the consuming tool explicitly
   supports expansion. A leading `/` is a root-relative URL, not universally
   a filesystem path.
4. Keep every line you write or edit to 80 columns or fewer, tables included.
   Exempt: YAML frontmatter, and a line whose only overflow is one unbreakable
   token, such as a URL or a link. Do not rewrap lines you did not otherwise
   change. Checked, on changed lines only, by
   [markdown_line_length.py](../../harness/checks/markdown_line_length.py).
5. Always align Markdown tables: pad cells so every column lines up. Checked
   by [markdown_table_align.py](../../harness/checks/markdown_table_align.py).
6. Pandoc Markdown is the default dialect. Use its extensions when a
   document needs them: footnotes, citations, fenced divs, attributes, math,
   definition lists, figure captions. Fill a gap with a Pandoc Lua filter,
   not with a new syntax or a new dialect. A file GitHub renders, such as a
   README, still reads cleanly as GFM: prefer syntax both dialects share.
7. Indent nested list items 4 spaces per level, with one space after the
   marker: `- a`, then `    - b`. Checked by
   [markdown_list_indent.py](../../harness/checks/markdown_list_indent.py).
   Leave a blank line above a list, or Pandoc joins it to the paragraph.
   Checked by
   [markdown_swallowed_list.py](../../harness/checks/markdown_swallowed_list.py).
8. A table of contents in Pandoc HTML needs the `--toc` flag. `toc: true` in
   a YAML title block alone builds an empty `<nav id="TOC">` (Pandoc 3.13).
   Check a published page by screenshot, not by a grep for its markup.

Do : `[File Name](/path/to/file_name.md)`
Don't : `/path/to/file_name.md`

Same goes for images and media. For images and media use links with preview
`![]()`.

In replies, write the full URL and the full absolute file path. Use relative
paths only when writing documents inside a repo. For `@` imports in agent
startup instruction files (CLAUDE.md, AGENTS.md), use a `~/` path. Shell
variables like `$HOME` are not expanded, and an absolute `/Users/<name>/` path
breaks on another machine.
