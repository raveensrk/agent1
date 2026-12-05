---
last_reviewed: 2026-11-28
---

# Agent1 requirements

A heading that starts with `planned:` is not proven yet.
A `Proof:` item under a rule says how it is checked;
`Proof (draft):` is one not passing yet.

## GUI

Not all of this is applicable to all apps. So pick and choose which is necessary for a well designed and performant app.

Every feature implemented must have atleast 1 test for it. 1 test can cover more than 1 feature.

Before starting UI/UX design follow the principles mentioned in this book - Laws of UX - Using Psychology to Design Better Products - Jon Yablonski - [2nd Ed ], 2024 (`~/Library/Mobile Documents/com~apple~CloudDocs/Shared_Documents/Work/Books/Design/Laws of UX - Using Psychology to Design Better Products - Jon Yablonski - [2nd Ed ], 2024.epub`).

### General

- Research the web when you plan
- Plan before implementation

### Coding Guidelines

- Follow KISS (Keep it simple stupid) philosophy
- Less code better than more code
- Fast code is better than slow code
- No code is better than bad code
- Never compromise performance for visuals

### Development

- When applicable use REPL during development
- Follow Mockup based development for design

Design Idea -> Grilling and Questioning session -> Code Design Mockup -> Code Deisgn Approval -> Start Implementation -> Test -> Review and Confirm if the output matches the mockups

### AI instructions and root cleanup

1. Create or update the root `AGENTS.md` with this section, merged with any existing content rather than duplicating it:

   ```markdown
   ## Documentation

   - Read `docs/README.md` first; `docs/` is the design source of truth.
   - Follow the conventions in `docs/README.md`. Link to facts; never restate them.
   ```

2. Existing agent-specific files (`CLAUDE.md`) get a pointer to `AGENTS.md`, not copied rules. In `CLAUDE.md`, that's the line `@AGENTS.md`.

## CLI

### Help

Which calls print help, and what short and long help carry, live in
[docs.md](docs.md). For a CLI app it adds:

- `-h` and `--help` work on every subcommand too, and give one runnable example.
  A help call never writes, never starts a daemon, never asks a question.
  argparse's default `add_help` gives both, per subcommand; a script that parses options by hand has to handle the pair itself.
- argparse gives no `help` command: add `sub.add_parser("help")`, or test `sys.argv[1:2] == ["help"]` before `parse_args`.

### Bare calls

A command runs only when it is the last one: the convention of `git`, `cargo` and `docker`.

| Call             | The program               | What happens        |
| ---------------- | ------------------------- | ------------------- |
| `prg1`           | has no subcommands        | runs                |
| `prg2`           | has subcommands           | prints help, exit 1 |
| `prg2 sub1`      | `sub1` has no subcommands | runs                |
| `prg2 sub2`      | `sub2` has subcommands    | prints help, exit 1 |
| `prg2 sub2 last` | `last` has no subcommands | runs                |
| `prg2 bogus`     | has no subcommand `bogus` | error, exit 1       |

- A command with no subcommands runs on a bare call, flags or not.
- A command with subcommands never runs on its own and has no default action: a bare call prints that command's short help and exits 1.
  Its window, or whatever else it would start, gets a subcommand of its own: `bookmark2 open`.
- An unknown subcommand is an error, not a help call: `prog: 'bogus' is not a command, see 'prog --help'` on stderr, exit 1.
- A command that runs but lacks a required argument is an error too: `prog: missing FILE` on stderr, exit 1.
- A command that deletes or overwrites asks "Are you sure?" before a bare call does it, and `--yes|-y` skips the question for scripts.
- `-h`, `--help` and `help` stay exit 0: asking for help is a success, an unfinished command is not.

### Flags

- Short flags are the optional half.
  The long flag is the default spelling, and a short alias goes in when a free letter exists: `--due|-d`, `--priority|-p`.
  A letter already taken in that app goes to the next free one; when none fits, the long flag stands alone.
- Commands that write accept `--dry-run` and then write nothing.

### Behaviour

- The CLI writes through the same code path as the GUI.
- Exit 0 on success, 1 on any refusal or failure, with `prog: <message>` on stderr.

### Checks

[cli_help.py](../../harness/checks/cli_help.py) checks the help calls; see [docs.md](docs.md).
Which letter a short flag takes, and how a subcommand's help reads, stay prose: this section.

## Privacy

### No personal data in code, tests, docs, logs or commit messages

Real details about real people never go into anything committed, shared or printed.
Use invented data instead.

| Where  | Bad                                    | Good                                                 |
| ------ | -------------------------------------- | ---------------------------------------------------- |
| Test   | `name = "Priya Raman"` (a real person) | `name = "Test Person 1"` (invented)                  |
| Log    | `Saved Priya Raman, phone 98765 43210` | `Saved record 42`                                    |
| Commit | `fix: Priya's birth date parsed wrong` | `fix: birth dates with a two-digit year parse wrong` |
| Docs   | A screenshot showing real records      | A screenshot of the example data                     |
