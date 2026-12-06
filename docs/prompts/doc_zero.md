---
last_reviewed: 2026-12-06
---

# Doc zero

A project with no documentation folder. Four files in the root say what the
project is; the code says the rest.

This rule is opt-in and guidance: no check enforces it. A repo that has not
opted in follows [docs.md](../rules/docs.md) and is left as it is.

## Goal

Minimal, hands-off documentation, so an AI agent writes better code because
it is not bogged down by documentation in its context.

1. Every line of documentation costs context in each session that reads it,
   and goes stale when the code moves.
2. So the repo keeps the least that tells a reader what the project is, and
   the agent keeps it true without the user's hand.
3. When in doubt whether to write something down, do not.

## Opting in

A repo opts in with one line in its `AGENTS.md`:
`@~/repos/agent1/docs/prompts/doc_zero.md`. This file is not loaded at session
start for any other repo.

In a repo that opted in, this rule wins over [docs.md](../rules/docs.md)
wherever the two disagree. Help output stays as that file says: usage lives
in `--help`.

## The four files

1. `AGENTS.md`: the import above, then every working rule an agent needs in
   that repo.
2. `CLAUDE.md`: one line, `@AGENTS.md`.
3. `README.md`: the six questions below.
4. `ARCHITECTURE.svg`: one diagram of the whole project.

There is no `docs/` folder at all, and no `docs/rules/`: the repo's rules
live in `AGENTS.md`. Here `AGENTS.md` is not thin, which is one of the places
this rule wins over [docs.md](../rules/docs.md).

## README.md

Six headings, in this order. The wording is a guide, not an exact match, and
a repo may add more sections after them.

| Heading                             | Holds                                 |
| ----------------------------------- | ------------------------------------- |
| What is this project?               | A few plain sentences                 |
| Why does this project exist?        | The problem it solves                 |
| How was it developed?               | Stack, build and test, working method |
| Where is it meant to be used?       | Machines, systems, places it runs     |
| Who is the target audience?         | The people it is for                  |
| When will this project be finished? | Done list, each item ticked or open   |

- "How" has no history and no design decisions: languages, toolkits, main
  libraries, how it is built and tested, and the method of work.
- "When" has no date. It is a checklist of what must be true for the project
  to count as finished; the agent ticks an item when the work lands.

## ARCHITECTURE.svg

1. One box per program, service, library and data store.
2. Arrows for who calls whom, and where data is read and written.
3. Outside systems and the user are on it.
4. No file names and no function names.
5. Dark theme ([theme.md](../rules/theme.md)), readable on one screen.
6. Written by hand as SVG, with no source file beside it. Lint it and render
   it as [svg.md](../rules/svg.md) says.

## Who writes them

The agent writes both files and keeps them current. The user reads them and
does not edit them.

1. At opt-in the agent interviews the user on all six questions, one at a
   time ([grill.md](../rules/grill.md)), and writes the answers down. It does
   not guess an answer from the code.
2. A change that adds, removes or rewires a part of the project, or that
   meets a finishing condition, updates `README.md` and `ARCHITECTURE.svg`
   in the same commit.
3. A change that alters neither leaves both alone.

## Nothing else is written

No design document, manual, notes, plan or report goes into the repo.

| What is worth keeping             | Where it goes                    |
| --------------------------------- | -------------------------------- |
| The reason for a decision         | Commit message or a code comment |
| A plan, an open item, a follow-up | A task in `task-router-2`        |
| Research, measurements, scratch   | `~/tmp`, not committed           |
| A rule the agent must follow      | `AGENTS.md`                      |

A skill that writes documentation (`/docs`, Ishikari's docs ant,
`/redesign-ui` and the like) writes no docs folder here. It only brings
`README.md` and `ARCHITECTURE.svg` up to date; a brief or a contract it needs
stays in `~/tmp`.

## Deleting the old documentation

A repo that opts in with documentation already in it loses that
documentation, after the user says yes. Follow
[removal.md](../rules/removal.md).

First move the rules: every rule in `docs/rules/` goes into `AGENTS.md`, word
for word, in the same commit that removes the folder. A rule is moved, never
deleted. A link between two rule files becomes a link to a heading in
`AGENTS.md`.

1. Find every candidate by looking, not guessing:
    1. `docs/design/`, `docs/manual/`, `docs/notes/`, and `docs/rules/` once
       its rules are in `AGENTS.md`: the whole `docs/` folder.
    2. Built books: `docs/book/`, and the repo's copy and plan file under
       `~/repos/agent1/books/`.
    3. Docs tooling: `docs/build.sh`, diagram sources, and screenshots only
       the docs used.
    4. Tests, checks and Makefile targets that exist only for the docs.
    5. Links and mentions in `README.md`, `AGENTS.md`, code comments and
       help text that point at any of the above.
2. Show them as one numbered table with sizes and wait for a yes.
3. Remove tracked files with `git rm` in one commit, so `git revert` brings
   them back. Untracked and git-ignored output goes to the Trash.
4. Fix or drop every link and mention in that same commit, so nothing
   points at a missing file.
5. Run the scan from step 1 again and report what is left.

Never rewrite git history to remove the old documentation.
