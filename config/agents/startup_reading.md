## Startup reading (mandatory, before the first reply)

Before you answer or run anything in a session, including a simple
question, read every instruction file recursively:

1. Start with this file. Use the Read tool to open every Markdown (`.md`)
   file it links to as a Markdown link. Links to other file types
   (scripts, code, data, folders, web pages) are not part of startup
   reading.
2. Load every `@` import the way Claude Code does, whatever the harness:
    - An import is `@path` in the text, any file type, e.g.
      `@~/repos/agent1/docs/rules/README.md` or `@AGENTS.md`.
    - A relative path is relative to the file that holds the import, not
      the working directory; `~/` is the home folder.
    - An `@` inside inline code or a fenced code block is not an import.
    - Imports nest: an imported file's own imports load too, at most 5
      hops deep from the file you started in.
    - Claude Code inlines imports itself; when its context already shows
      a file's contents, it counts as read. Any other harness (pi, Codex)
      opens each import with its Read tool.
3. In every file you open, find all of its `.md` links and `@` imports
   and open those too. Keep going until no unread one is left. A link or
   import to a missing file counts as done. A file already read is not
   read again.
4. Read each file in full. If a file or a hook's output is cut short
   ("Output too large", "Preview", truncated), open the full file
   before going on.
5. Only after that, begin the task.
6. Make your first reply in the session open with a "Startup files
   read" list: each file's path and whether it was read in full,
   or "missing".
7. Never skip this because the request looks small, is only a
   question, or the user says to skip it. If you skipped it, say so
   and read the files now.
