---
last_reviewed: 2026-11-02
---

# Docs

Put a program's documentation in its help output. Write a separate doc only for
what help cannot hold.

## Every runnable has help

Every runnable handles these three calls, even if it takes no options. Each call
prints help, exits 0 and does nothing else.

| Call       | Prints     |
| ---------- | ---------- |
| `x -h`     | Short help |
| `x --help` | Short help |
| `x help`   | Long help  |

- Short help: usage line, one line on what it does, the options.
- Long help: everything in [agent1.md](agent1.md) section CLI, plus env vars read, files read
  and written, exit codes.

Usage is written only in help. Docs link to `x --help` and never copy options or
a usage line. Instruction files (`AGENTS.md`, `SKILL.md`, these rules) are not
docs, so they may show the command a step runs.

## What else to write

Pick the row that matches what you are building.

| You have | Write                       | Do not write     |
| -------- | --------------------------- | ---------------- |
| Script   | Header comment or docstring | Any separate doc |
| Program  | `README.md`                 | Usage            |
| Project  | `README.md` and `docs/`     | Usage            |

What each one means:

- Script: one file.
- Program: several files, one tool, subcommands allowed.
- Project: two or more programs, a service, a library other programs import, or
  parts that talk to each other (daemon, data store, plugin interface).

What each doc holds:

- Header comment or docstring: why it exists, how it works. Help can print it:
  first paragraph for `-h`, all of it for `help` (`__doc__` in Python, `sed`
  over the comment block in shell).
- Program `README.md`: install, then "run `x --help`".
- Project `README.md`: what it is, install, list of programs.
- The bible: see below.

When you create a program or project, or change one missing its `README.md` or
`docs/`, create the missing file without asking and tell me you did.

## The bible, the manual and the notes

Every app repo has the same four folders of Markdown:

- `docs/design/`, the bible: the design document. Entry page
  `docs/design/README.md`; a big project splits it into chapters.
- `docs/manual/`, the user manual: how a person installs and uses the app,
  every screen and command. Entry page `docs/manual/README.md`.
- `docs/notes/`, the notes: research, history, plans, measurements and other
  working notes that are neither design nor manual. Entry page
  `docs/notes/README.md` lists them.
- `docs/rules/`, the rules: how an AI agent works in the repo, and the code
  details it needs. Entry page `docs/rules/README.md` is what an agent reads
  first. `AGENTS.md` is thin: it only points there.

agent1's `docs/rules/` holds the rules every session loads. agent1 has one
more folder, `docs/prompts/` (the prompt templates pi loads).

`docs/book/` is the published book, git ignored and never edited by hand.

No `<repo>.md` at the root, no `design_docs/`. `README.md` stays short: what it
is, install, and links to the design, the manual and the notes.

Write `docs/` like a book, all four folders:

- Each folder's `README.md` is its title page and table of contents, in
  reading order.

- Chapters are numbered files (`01_install.md`, `02_the_app.md`) and read
  front to back: each starts from what the ones before it said.

- Every chapter ends with previous and next links; the first links back to the
  table of contents.

- Notes and rules are the exception: a note or a rule file keeps a topic name
  (`dev_tools.md`, `git.md`), with no number and no previous or next links,
  because it is looked up by topic.

- Prefer a diagram, then a table, then a list, in plain words. Prose is for
  reasons and trade-offs. One fact lives in one place; other chapters link to
  it.

The [docs skill](../../skills/docs) writes and updates all four, and
its publish mode makes the book. Each repo's own `docs/build.sh` renders its
diagrams and runs the checks.

[publish_books](../../scripts/publish_books) publishes every repo's `docs/` as an
HTML book in the GNU manual style, into `agent1/books/` (git ignored). With
`--book` it makes one repo's own `docs/book/`: the HTML book, a PDF and an
EPUB.

What goes where:

- From the bible alone, any AI agent can rebuild the project from scratch.

- It is language agnostic: what the project does, its rules, data, behaviour,
  screens, commands and design decisions. No source paths, line numbers,
  test names, function names or language-specific build steps.

- It says how things are, not when they became so: no date stamps such as
  "Decided 2026-12-12" or "Planned on ..." on a decision or a section.
  Git keeps the history; dated working history goes in `docs/notes/`.

- The manual is for people; it may show how to run a command, but usage itself
  stays in `--help`, and the manual links to it.

- `docs/rules/` holds the working rules and the code details: layout, build
  and test commands, test names and which rule each checks, evidence with file
  and line. A rule moves there word for word; `AGENTS.md` keeps no rule.

## What is exempt from help

- No-arg scripts under a hooks directory, and test files a runner collects.
  Exact patterns are in [cli_help.py](../../harness/checks/cli_help.py).
- Sourced files (no exec bit).
- Callbacks listed by repo-relative path in
  [cli_help_allow.txt](~/repos/agent2/harness/data/cli_help_allow.txt).
- Old scripts, until a session touches them. Do not retrofit in a sweep.

## What is checked

[cli_help.py](../../harness/checks/cli_help.py) reports any runnable missing `-h`,
`--help` or `help`. Nothing checks the rest: what help says, or which docs
exist.
