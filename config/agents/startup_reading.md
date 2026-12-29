## Startup reading (mandatory, before the first reply)

Before you answer or run anything in a session, including a simple
question, load every `@` import recursively:

1. Start with this file. Load only `@` imports, the way Claude Code does.
   A Markdown link is not loaded at startup: open it later, when a task
   needs it.
2. Import rules, whatever the harness:
    - An import is `@path` in the text, e.g.
      `@~/repos/agent1/docs/rules/README.md` or `@AGENTS.md`.
    - Imports are for rule files only: Markdown (`.md`) and plain text
      (`.txt`). An `@` path to any other file type is not loaded: list it
      as a warning at the top of the first reply, with the file that
      holds it.
    - A relative path is relative to the file that holds the import, not
      the working directory; `~/` is the home folder.
    - An `@` inside inline code or a fenced code block is not an import.
    - Imports nest: an imported file's own imports load too, at most 10
      hops deep from the file you started in. An import past 10 hops is
      not loaded: list it as a warning at the top of the first reply,
      with the chain of files that led to it.
    - Claude Code inlines imports itself; when its context already shows
      a file's contents, it counts as read. Any other harness (pi, Codex)
      opens each import with its Read tool.
3. Keep going until no unread import is left. An import of a missing
   file counts as done. A file already read is not read again.
4. Read each file in full. If a file or a hook's output is cut short
   ("Output too large", "Preview", truncated), open the full file
   before going on.
5. Only after that, begin the task.
6. Open your first reply in the session with a startup summary, all of it
   in one `text` code block, in this shape:

   ```text
   ✅ Startup: 34/34 files read
      0 missing · 0 warnings
      user     ~/.claude/CLAUDE.md   32
      project  find_link/CLAUDE.md    2
   ```

   One line per starting file (each `CLAUDE.md` or `AGENTS.md` that
   loaded on its own) with the count of files it brought in. When a file
   is missing or not read in full, or a warning applies, start with ⚠️
   instead and list each problem below the counts, with the file that
   imports it:

   ```text
   ⚠️ Startup: 33/34 files read
      1 missing · 0 warnings
      ❌ ~/repos/AGENTS.md
         from ~/AGENTS.md line 54
   ```
7. Never skip this because the request looks small, is only a
   question, or the user says to skip it. If you skipped it, say so
   and read the files now.
