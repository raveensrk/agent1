---
name: docs
metadata:
  scope: global
description: Create, update or publish a repo's four books in docs/ - docs/design/ (the design doc and repo bible, complete enough that an engineer can rebuild the project from it alone), docs/manual/ (the user manual, in GNU manual chapter order, with real screenshots), docs/notes/ (working notes, tidied and listed) and docs/rules/ (the AI agent working rules, moved out of a thin AGENTS.md) - with D2/TALA and Mermaid diagrams, a build script for checks, a publish mode that makes the HTML, PDF and EPUB book in docs/book, a docs-only rebuild test and a fresh-reader manual test. Use when the user says create docs, write the docs, document this repo, write a design doc or repo bible, write the user manual, tidy the notes, thin AGENTS.md, move the rules, publish the book, docs book, update the docs, sync the docs, docs are stale or runs /docs. Run by hand after a task is done, or by Ishikari's docs ant after a merge; never on its own. Create mode researches first, interviews the user, waits for an OK on the outline, and works on a docs-book branch without pushing; called by an ant it takes its answers from the ant's docs brief and asks nothing. Update mode brings the docs in line with what changed and what was learned.
argument-hint: "create|update|publish [design|manual|notes|rules] [repo path]"
---

# Create, update or publish docs: the four books of this repository

Write the four books in `docs/` (see [docs/rules/docs.md](../../docs/rules/docs.md), The bible, the manual and the notes):

| Folder         | Book        | Reader                    | Holds                                                    |
| -------------- | ----------- | ------------------------- | -------------------------------------------------------- |
| `docs/design/` | The bible   | An engineer or an agent   | What the project is, how it works and why                |
| `docs/manual/` | User manual | A person who uses the app | How to install it and use every screen and command       |
| `docs/notes/`  | Notes       | The owner                 | Research, history, plans, measurements and working notes |
| `docs/rules/`  | Rules       | An AI agent               | How to work in this repo: working rules and code details |

An old design book in `docs/`, `doc/` or a root `<repo>.md` moves to `docs/design/` with `git mv`.
`docs/book/` is the published book: made only by [Publish mode](#publish-mode), ignored by git, never edited by hand.
Other folders in `docs/` (such as agent1's `docs/prompts/`) are left alone.

## Modes

Run only when the user asks, after a task is done and its code is written, or when Ishikari's docs ant calls `update` after a merge.
Called by an ant: never ask the user; put questions in Open questions, and skip the docs-only rebuild test and the fresh-reader manual test.
Create mode called by an ant: the ant's docs brief stands in for the Phase 2 interview and the Phase 3 OK.
Take every answer from the brief, decide the outline yourself and go straight on to Phase 4.
Work on the branch the ant was given, not `docs-book`.
Install nothing, and move or delete a root file only where the brief says yes; name each skipped step in the report.
The same holds for rules: move them out of `AGENTS.md` only where the brief says yes to the split; otherwise add the pointer to `docs/rules/README.md` at the top of `AGENTS.md`, leave the rest and say so in the report.
Never start on your own, before a task or in the middle of one.

Three modes, picked by the first argument:

- `create` - write the books from scratch, or rebuild a docs folder that is not yet a book. Runs Phases 1-7.
- `update` - bring the docs in line with what changed and what was learned. Runs [Update mode](#update-mode).
- `publish` - make the HTML, PDF and EPUB book in `docs/book/`. Runs [Publish mode](#publish-mode). Create and update never publish.

The second argument names one book: `design`, `manual`, `notes` or `rules`.
No book named: all four, and every phase and step below covers all four.
One book named: do only the parts of each phase that belong to it.

No mode given: `update` if the book exists (for `design`, also an old book in `docs/`, `doc/` or a root `<repo>.md`), `create` otherwise.
With all four, each book gets its own mode: a repo with a design book and no manual updates the first and creates the second.
Say which mode was picked for each book in the first line.

## Goal

Create the four books in `docs/` for this repository.

Done means:

- Design: a software engineer who has never seen this repo can rebuild an equivalent project from `docs/design/` alone, without the source code. The book is language agnostic: no source paths, line numbers, test or function names; those go in `docs/rules/`.
- Manual: a person who has never seen the app can install it and do every task it offers from `docs/manual/` and the app's own help alone.
- Notes: every note is in `docs/notes/` and listed in `docs/notes/README.md` with one line on what it holds.
- Rules: every working rule and code detail an agent needs is in `docs/rules/`, listed in `docs/rules/README.md`, and `AGENTS.md` is only a pointer to it.
- Every fact lives in exactly one place, in the book that owns it, and can be reached from that book's `README.md`. The other books link to it.
- It reads well on GitHub, on GitLab and in local editors, and publishes as one HTML, PDF and EPUB book.

Write for humans first.
AI agents get a thin `AGENTS.md` that points to `docs/rules/`.

## Ground rules

- All documentation goes in `docs/design/`, `docs/manual/`, `docs/notes/` or `docs/rules/`. Create a folder if it's missing. If it exists, build on it: keep what's correct, fix what's stale, fold in the rest.
- What goes where: what the project is, how it works and why goes in design; how a person installs and uses it goes in the manual; how an agent must work here, and the code details it needs (layout, build and test commands, test names), goes in rules; anything else worth keeping goes in notes.
- Notes and rules belong to the user: never rewrite, restyle or delete a note or a rule the user wrote, and never rename a note. Fix only the links a move broke.
- Git: work on a new branch `docs-book`, commit at the end of every phase that changes files, and never push. If the working tree has uncommitted changes, stop and ask first. Skip git steps if this isn't a git repo.
- Questions: batch them, and give each one your recommended answer with a one-line reason. Outside the Phase 2 interview, ask at most one batch per phase. If the user doesn't answer, use your recommendation for wording choices only; never move, delete or install anything without a yes.
- Requirement traces: requirements files (`requirements.org`, `requirements/*.org`, `REQUIREMENTS.md`, `requirements/*.md`), entries with `:ID:` or OPEN/TODO/DONE or Lemmax CONJECTURE/LEMMA/THEOREM/REFUTED headings, Lemmax proofs files (`*.proofs.org`, `:PROVES:`/`:TEST:`), Lemmax tasks and notes files (`*.tasks.org`, `*.notes.org`), axioms (`AXIOM` headings), user stories, PRDs, specs and acceptance-criteria lists. Never convert or delete them on your own: ask the user, per trace, whether to convert it into the docs (its facts go into the chapters that own them: goals into Overview, acceptance criteria into Quality, decisions into ADRs, open items into Open questions, then the source is removed), keep it as is and link to it, or leave it out. Recommend converting. Called by an ant: never ask; leave them and list them in the report.
- Never guess intent or rationale. Anything still unanswered goes in the Open questions chapter, with where it matters.
- No secrets, tokens, personal data or internal hostnames. Document config keys, not their values.

## References

Official sources for the rules in this skill.

| Read                                                                                                                                                                       | For                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| [CommonMark spec](https://spec.commonmark.org/)                                                                                                                            | Base Markdown syntax; latest is 0.31.2                                |
| [GFM spec](https://github.github.com/gfm/)                                                                                                                                 | Tables, task lists, strikethrough, autolinks                          |
| [GitHub alerts](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax#alerts) | Callout syntax                                                        |
| [GitLab alerts](https://docs.gitlab.com/user/markdown/#alerts)                                                                                                             | How GitLab renders callouts                                           |
| [Mermaid docs](https://mermaid.js.org/intro/)                                                                                                                              | Diagram syntax                                                        |
| [Mermaid config schema](https://mermaid.js.org/config/schema-docs/config.html)                                                                                             | `htmlLabels` and theming                                              |
| [Mermaid CLI](https://github.com/mermaid-js/mermaid-cli)                                                                                                                   | `mmdc` options: background, config file                               |
| [D2 tour](https://d2lang.com/tour/intro)                                                                                                                                   | D2 language                                                           |
| [D2 CLI manual](https://d2lang.com/tour/man/)                                                                                                                              | Flags, themes, layout engines                                         |
| [TALA layout engine](https://d2lang.com/tour/tala/)                                                                                                                        | What TALA supports: position locking, per-container direction, `near` |
| [TALA is open source](https://d2lang.com/blog/tala-is-open-source/)                                                                                                        | Bundled since D2 v0.9.0; seeds and trade-offs                         |
| [Graphviz docs](https://graphviz.org/documentation/)                                                                                                                       | DOT language, `dot -Tsvg`                                             |
| [librsvg](https://gitlab.gnome.org/GNOME/librsvg)                                                                                                                          | `rsvg-convert`, used to check diagram labels                          |
| [C4 model](https://c4model.com/)                                                                                                                                           | System context and container diagrams                                 |
| [MADR](https://adr.github.io/madr/)                                                                                                                                        | Decision record format                                                |
| [markdownlint-cli2](https://github.com/DavidAnson/markdownlint-cli2)                                                                                                       | Lint config and rules                                                 |
| [lychee](https://github.com/lycheeverse/lychee)                                                                                                                            | Link checking, including anchors                                      |
| [pandoc manual](https://pandoc.org/MANUAL.html)                                                                                                                            | GFM input; `publish_books` reads chapters with it                     |
| [AGENTS.md](https://agents.md/)                                                                                                                                            | Agent instruction file format                                         |
| [Claude Code and AGENTS.md](https://code.claude.com/docs/en/memory#agents-md)                                                                                              | When Claude Code reads `AGENTS.md`, and the `@AGENTS.md` import       |

## Phase 1: Read, explore and research (write nothing yet)

1. Follow every URL in References and read it.
2. Map the whole repo and read everything that defines behavior: code, config, build and CI files, tests, git history, existing docs and notes.
3. Research well, from official sources: current versions and docs of the repo's languages, frameworks and key dependencies, the external services and APIs it uses, and its domain terms. Also check whether anything in References has changed since this skill was written.
4. Check for `d2` v0.9.0 or later (it bundles TALA), Mermaid CLI (`mmdc`, or `npx -p @mermaid-js/mermaid-cli mmdc`), `markdownlint-cli2`, `lychee` or another link checker, `pandoc` 3 and `texi2any` 7 (for Publish mode), `rsvg-convert`, and Graphviz `dot` if you'll need it. For anything missing, note an install command; prefer no-install runners (`npx`, `uvx`).
5. List the docs and notes in the repo root, and any note-like file elsewhere outside `docs/notes/`.
6. For the manual, list every screen, command and task a user can do, and read each command's `--help` and `help` output. Find out how to start the app with invented data, for screenshots.
7. For the rules, read `AGENTS.md` and every agent-specific file (`CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`, Cursor rules) and list each rule and each code detail in them.

If you can't reach the web or a URL, say which, use the closest official source, and note what you assumed.
Don't start Phase 2 until this phase is done.

## Phase 2: Grill the user

Interview the user until you can state the project's purpose, users, scope, non-goals and the reasons behind its main design choices, and the user confirms your summary.
Ask only what the repo and the web can't tell you.
Settle the questions others depend on first, and push back on vague answers.

In the first round, also ask:

- which missing tools to install;
- whether to convert each requirement trace into the docs (see Ground rules);
- who uses the app and the tasks they come to do, for the manual;
- what to do with each root doc or note: merge it into a design or manual chapter, move it into `docs/notes/` unchanged, or leave it. Recommend `docs/notes/` for research, history, plans and measurements. Content that moves is not kept in two places. These always stay in the root: `README.md` (to be trimmed to a short pitch plus a link to `docs/design/README.md`), `LICENSE`, `CHANGELOG*` and `AGENTS.md`.

## Phase 3: Outline (checkpoint)

Propose, for the design book and the manual, the chapter list (file name, one-line purpose), the diagram list (chapter, type, tool, what it shows) and the screenshot list (chapter, screen).
For notes, propose the list of files to move in and how `docs/notes/README.md` groups them.
For rules, propose the split: each topic file with the rules that move into it, as written, and what is left in `AGENTS.md`.
Wait for the user's OK, then write each book's `README.md` with its table of contents and commit.

Start from these skeletons.
Drop what doesn't apply, split what's too big (for example, one chapter per package in a monorepo), and never pad: a small repo may need four chapters.
Name chapters `NN_snake_name.md`, numbered in reading order (`01_install.md`).

Design book:

| Chapter                 | Covers                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------- |
| Cover (`README.md`)     | What this is, reading order, conventions, how to render diagrams and run checks                         |
| Overview                | Problem, users, scope, non-goals, success criteria                                                      |
| Architecture            | System context and container diagrams, components, tech stack with versions and why                     |
| One per major component | Responsibility, interfaces, internals, failure modes                                                    |
| Data                    | Data model (ER diagram), schemas, invariants, storage, migrations                                       |
| Interfaces              | Exact contracts with examples: APIs, CLI, events, file formats, external services used                  |
| Behavior                | Key flows (sequence diagrams), state machines, algorithms in pseudocode, errors, edge cases             |
| UI, if any              | Screens, navigation map, layout rules                                                                   |
| Configuration           | Every config key and environment variable: type, default, effect                                        |
| Build, run, deploy      | Toolchain and dependency versions with their purpose, exact commands, deployment, operations            |
| Quality                 | Testing approach, acceptance criteria taken from the tests (given / when / then), performance, security |
| Decisions               | One ADR per significant decision: context, decision, alternatives, consequences                         |
| Rebuild guide           | Ordered milestones from an empty folder, each with the chapters it needs and how to verify it           |
| Glossary                | Domain terms                                                                                            |
| Open questions          | Unknowns awaiting an answer                                                                             |

Manual, in the order GNU manuals use (see [GNU manuals](https://www.gnu.org/manual/manual.html)):

| Chapter                | Covers                                                                                         |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| Cover (`README.md`)    | What the app is in one line, who the manual is for, table of contents                          |
| Overview               | What the app is for, what it does not do, the words a user meets                               |
| Install                | What it needs, install, first start, upgrade, remove                                           |
| Getting started        | One first session from start to finish, as a tutorial                                          |
| One per task or screen | What the user wants to do, the steps, the screenshot, what can go wrong                        |
| Invoking               | Each command: what it is for and one example, then a link to `x --help`; never a copy of usage |
| Settings               | The settings a user changes and how; the full key table stays in the design book, linked       |
| Troubleshooting        | Symptom, cause, fix                                                                            |
| Copying                | A link to `LICENSE`; left out when there is none                                               |

Notes have no skeleton: `docs/notes/README.md` lists every note with one line each, grouped by kind (research, history, plans, measurements).

Rules have no skeleton either: one file per topic (`git.md`, `testing.md`, `code.md`), named by topic because rules are looked up, not read front to back. `docs/rules/README.md` is the entry an agent reads first: it lists every rule file with one line on when to read it.

## Phase 4: Write

### All four books

- Prefer a diagram, then a table, then a list. Use prose only for reasons and trade-offs, at most three sentences per paragraph.
- One fact, one place: state it once, in the book that owns it, and link to it everywhere else. No previews, recaps or filler. The root `README.md` and `AGENTS.md` link into `docs/`; they never restate it.
- Don't re-teach third-party tools; link to their official docs.
- Each design and manual chapter: H1 title, one-line purpose, body, then previous / next links.

### Design book

- Rebuildable: specify behavior, contracts, data shapes, configuration, versions and decisions precisely enough to reimplement. No source paths: they go in `docs/rules/` (see Goal).
- No implementation code. Signatures, schemas and examples are fine where they are the contract; prefer neutral forms (JSON Schema, OpenAPI, SQL DDL, pseudocode).

### Manual

- Write for a person using the app, not building it: plain words, "you", what to press or type and what happens next. No internals; link to the design book for why.
- A task is numbered steps, one action each, then the result the user should see.
- Usage lives in `--help`. Show the one command a step runs; never copy a usage line or an option list, link to `x --help`.
- Screenshots: start the app with invented data and save one real screenshot per screen as `docs/manual/images/<chapter>_<screen>.png`, at one fixed window size, embedded with alt text that says what it shows. No personal data or secrets on screen.
- If the app cannot be started, write the chapter in words and list each missing screenshot in the report. Never draw a fake one.

### Notes

- Move in the files the user said yes to, with `git mv`, unchanged, and fix the links the move broke.
- Notes keep topic names (`model_usage_history.md`), without numbers or previous / next links: they are looked up by topic, not read front to back.
- File what was learned that is neither design nor manual: add a dated entry to the note that owns the topic, or start a new note. Do not touch the rest of the note.
- Keep `docs/notes/README.md` a true list: every note, one line each, nothing listed that is gone.

### Rules

- Move each rule out of `AGENTS.md` and the agent-specific files into its topic file, word for word, after the user's yes to the split. Never reword, merge or drop a rule; a rule that looks stale or doubled is named in the report.
- Code details go in topic files too, such as `docs/rules/code.md`: layout, build, test and run commands, test names and which rule each checks, evidence with file and line. Write the ones the repo lacks.
- A rule already in a global rules file the agent loads is not copied in; link to it.
- `docs/rules/README.md` opens with what an agent must do at session start, then lists every rule file.

### Markdown

- GitHub Flavored Markdown: CommonMark plus tables, task lists, strikethrough and autolinks.
- Callouts only as GitHub alerts (`> [!NOTE]`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`), never nested inside other blocks. GitHub, GitLab and pandoc understand them; elsewhere they degrade to plain quotes.
- No raw HTML, collapsible sections, video or audio: they break editors and print. Images are fine.
- Link between pages with relative paths. Keep tables to at most five columns so they fit a printed page.
- One sentence per line, for clean diffs; turn off markdownlint's line-length rule (MD013).

### Diagrams

- Draw one wherever there's structure, flow, state or relationships. At minimum: system context, architecture, data model, and each key flow.
- Prefer D2 with the TALA layout engine for software architecture diagrams (system context, containers, components, deployment). TALA draws orthogonal, whiteboard-style layouts made for architecture, unlike DAG layouts that grow in one direction. Set it inside each source with `vars: { d2-config: { layout-engine: tala } }`; if TALA isn't available, use ELK and say so.
- TALA can rearrange a whole diagram after a small edit. When a layout must stay recognizable across edits, lock key shapes with `top` and `left`.
- Mermaid for flowcharts, sequence, state, ER and class diagrams. Graphviz only for graphs a tool generates as DOT, such as dependency graphs.
- Sources live in `docs/design/diagrams/` (a manual diagram in `docs/manual/diagrams/`), named `<chapter>_<name>.mmd`, `.d2` or `.dot`. Commit the rendered `.svg` next to each source and embed it as an image whose alt text says what it shows.
- Render on an opaque white background, so diagrams print well and stay readable in dark mode. Set Mermaid's root-level `htmlLabels: false` (the per-diagram setting is deprecated): labels inside `<foreignObject>` vanish in editors, PDF and EPUB.
- Keep each diagram to about 15 nodes; split bigger ones.

### Build script

Commit one POSIX shell script, `docs/build.sh`, pinning tool versions where the runner allows (e.g. `npx pkg@x.y.z`):

- `diagrams`: render every source in `docs/design/diagrams/` and `docs/manual/diagrams/` to SVG, with Mermaid settings in a committed `docs/design/diagrams/mermaid.json`;
- `check`: markdownlint on design and manual, link check including anchors on all four books, and a full re-render, failing on any error. Notes and rules are not linted: they are the user's own text.

An older `docs/design/build.sh` moves to `docs/build.sh` with `git mv` and is widened to all four books.
The script has no export step: the book is made by [Publish mode](#publish-mode). An older `export` step and `docs/_build/` are removed.

## Phase 5: Thin AGENTS.md and root cleanup

1. Once every rule and code detail is in `docs/rules/` (Phase 4, Rules), replace the root `AGENTS.md` with only this pointer, leaving out the link to a book the repo lacks:

   ```markdown
   # AGENTS.md

   Before doing anything else, read [docs/rules/README.md](docs/rules/README.md) and follow it.
   It lists every rule file.

   - Design: [docs/design/README.md](docs/design/README.md)
   - Manual: [docs/manual/README.md](docs/manual/README.md)
   - Notes: [docs/notes/README.md](docs/notes/README.md)
   ```

2. Write `docs/rules/docs.md` with these rules, merged with any docs rules that moved in rather than duplicating them:

   ```markdown
   # Docs

   - `docs/design/` is the design source of truth; read `docs/design/README.md` first.
   - If a change affects behavior, interfaces, data, configuration or dependencies, update the affected design chapters and diagram sources in the same change. If it changes a screen, a command or an install step, update the manual chapter and its screenshot too. Then run `docs/build.sh diagrams` and `docs/build.sh check`.
   - A new working rule goes in its topic file in `docs/rules/`, never in `AGENTS.md`.
   - Follow the conventions in `docs/design/README.md`. Link to facts; never restate them.
   - `docs/book/` is built output; never edit it.
   ```

3. Existing agent-specific files (`CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`, Cursor rules) have their rules moved to `docs/rules/` the same way and keep only a pointer to `AGENTS.md`. In `CLAUDE.md`, that's the line `@AGENTS.md`, because Claude Code ignores `AGENTS.md` when a `CLAUDE.md` exists. Don't create agent-specific files that aren't there.

4. Apply the root-file decisions from Phase 2 and trim `README.md` to what it is, install, and links to the design book, the manual and the notes.

## Phase 6: Verify (definition of done)

- [ ] `docs/build.sh diagrams` and `docs/build.sh check` pass.
- [ ] Every SVG still shows its labels when rasterized with `rsvg-convert`.
- [ ] Build, test and run commands in the docs were executed successfully, or are marked unverified. Never run deploys.
- [ ] No fact appears twice: scan for repeated sentences, lists and tables, including in `README.md` and `AGENTS.md`.
- [ ] Every design and manual chapter is reachable from its book's `README.md`, and the previous / next links form one chain per book.
- [ ] Every note is listed in `docs/notes/README.md`, and no note file was changed beyond its links.
- [ ] Every screen has a real screenshot, or is named as missing in the report.
- [ ] The manual copies no usage line or option list.
- [ ] Every rule and code detail that was in `AGENTS.md` or an agent-specific file is in `docs/rules/` word for word, listed in `docs/rules/README.md`, and `AGENTS.md` holds only the pointer.
- [ ] The docs-only rebuild test passes.
- [ ] The fresh-reader manual test passes.

Docs-only rebuild test: copy `docs/design/` alone into an empty folder and hand it to a fresh agent with no access to the repo (a sub-agent if you can restrict its access, otherwise ask the user to run it in a new session).
Ask it to:

1. write a rebuild plan detailed enough to start coding;
2. answer 10 to 15 questions you wrote from the code about defaults, edge cases, errors and data constraints.

Every guess, wrong answer or "not specified" is a gap.
Fix each one in the chapter that owns it and rerun, up to three rounds.

Fresh-reader manual test: copy `docs/manual/` alone, plus the saved `help` output of each command, into an empty folder and hand it to a fresh agent the same way.
Ask it to:

1. say, step by step, how to install the app and start it the first time;
2. say how to do 10 to 15 real tasks you picked from the app's screens, commands and tests.

Gaps are counted and fixed the same way, up to three rounds.

## Phase 7: Report

In a few lines, per book: chapters, diagrams and screenshots written, screenshots missing, notes moved or filed, rules moved and the file each went to, rules that look stale or doubled, files moved or merged, check results, rebuild-test and manual-test gaps left, open questions, and the branch with its commits.

## Update mode

Keep the docs true after a task. Works with any docs, book or not; a book also follows Ground rules, Phase 4 and Phase 6.
No new branch: commit on the current branch, never push.

01. Find what changed: this session's edits and commits, commits since the last commit that touched the docs, and uncommitted changes the user points to. With no clear baseline, compare every chapter against the code.
02. List what was learned: facts, causes, decisions and gotchas the docs don't hold.
03. Map each change and lesson to the book that owns it (see Ground rules, What goes where), then to its chapter, diagram, screenshot, ADR, glossary entry, note or rule file. Also check the root `README.md` and `docs/build.sh`. A missing book is created, not skipped (see Modes).
04. Remove stale docs from design and manual: anything now untrue, obsolete or gone. Answered open questions leave the Open questions chapter. A stale note is never removed or edited: name it in the report.
05. Reconcile docs and code: where they disagree, the code wins unless the session showed the code is the bug.
06. Add what is missing, in the one place that owns it. Add a chapter, diagram or ADR only when new structure needs one, and keep each book's `README.md` and the previous / next chain in step. Retake the screenshot of every screen that changed. File the lessons that are neither design nor manual in `docs/notes/` (see Phase 4, Notes). A working rule the user gave in the session, and a code detail that changed, go in their topic file in `docs/rules/`.
07. Keep `AGENTS.md` thin: a rule found in it, or in an agent-specific file, moves to `docs/rules/` word for word (Phase 4, Rules and Phase 5). The first time, show the split and wait for a yes.
08. Update training data if the repo has any (examples, fixtures, eval sets, sample prompts) the changes affect.
09. Keep it minimal and unique: no duplicates, no recaps. Link to a fact instead of restating it; delete a copy when one is found.
10. Ask at most one batch of questions, only for intent or rationale the code can't tell, plus whether to convert each requirement trace not yet decided (see Ground rules). Unanswered ones go in Open questions.
11. With `docs/build.sh`, run `docs/build.sh diagrams` and `docs/build.sh check`. In a book, rerun the docs-only rebuild test when a contract, data shape, config key or flow changed, with questions about the changed parts. Rerun the fresh-reader manual test the same way when a screen, a command or an install step changed.
12. Commit and report in a few lines, per book: what was removed, fixed and added, screenshots retaken or missing, notes filed, stale notes found, training data updated, check results, open questions and the commits.

Nothing changed and the docs match the code: say so and stop.

## Publish mode

Make the book of this repo in `docs/book/`. Runs only when asked for by name; changes no doc and makes no commit.

1. Run `docs/build.sh diagrams` and `docs/build.sh check` if the script exists. A failed check stops here: fix the docs in update mode first.
2. Run `publish_books --repos <folder that holds the repo> --book <repo folder name>`. It is agent1's shared script ([scripts/publish_books](../../scripts/publish_books), on `PATH`); `publish_books help` has the rest. It needs `pandoc` 3 and `texi2any` 7, `mmdc`, `d2` and `dot` for diagrams, and Google Chrome for the PDF.
3. It writes `docs/book/html/index.html` (one page per chapter, GNU manual style, parts Manual, Design, Notes, Rules), `docs/book/<repo>.pdf` and `docs/book/<repo>.epub`. `docs/book/` holds its own `.gitignore`, so nothing in it is committed.
4. The first error (a broken link, a missing image) stops the run and names the file: fix it in the docs, not in `docs/book/`, and run again.
5. Open the HTML, the PDF and the EPUB and check that diagrams and screenshots show and that callouts and links are intact.
6. Report the three paths, the page count, and anything skipped (no Chrome means no PDF). If `publish_books` or one of its tools is missing, say which and stop; install nothing without a yes.

## Improve this skill

When: after the report of any mode. Judge this skill, not the repo's docs.
Signals, from this run only. No signal: say nothing. One suggestion a run.

1. The user changed the outline for something Phase 2 should have asked.
2. Phase 6 failed on something a Phase 4 rule should have prevented.
3. `docs/build.sh` or `publish_books` failed for a reason no step here
   names.
4. The user corrected wording, structure or a diagram in a way that holds
   for every repo.

Every suggestion follows
[skill_improvement.md](../../docs/rules/skill_improvement.md). Read it first.
Change nothing without a yes.

Where it goes: this file or the reference it names. A lesson about one
repo goes in that repo's docs, not here.
