# Harness checks

The harness is the deterministic half of agent1. Its model is a linter like
Rubocop: one command, every rule, here language agnostic. The rule that makes it
pay is the one from [What agent1 is](01_what_agent1_is.md): anything in the
prose that a check can decide belongs in a check.

## Quadrants

Every signal sits in one of four quadrants, from the same talk:

|                                   | computational                 | inferential                                |
| --------------------------------- | ----------------------------- | ------------------------------------------ |
| **feedback** (after the work)     | linters, tests, these checks  | agentic review, a learn-from-session skill |
| **feedforward** (before the work) | generators, templates, guards | instruction prose, a skill file            |

Each check declares its quadrant in its header, and the list command shows it.

## The lint command

One command runs every discovered check. A check is an executable script in a
checks folder. Its first lines carry one header comment:

```
# harness-check: {"id": "my_check", "applies": ["*.py", "!**/vendor/**"],
#                 "quadrant": "feedback/computational"}
```

The contract:

- `applies` are fnmatch globs against the repo-relative path or the basename;
  a leading `!` drops a path. No `applies`, or only `!` globs, means every file
  not dropped.
- The dispatcher passes the candidate file paths on stdin, one per line, and
  runs the check with the repo root as its working directory.
- The dispatcher falls back to the working directory when the edited files
  are in no repo, so a check that walks the filesystem confirms its root is a
  repo root first. One that did not found a file in the Trash.
- A check prints findings as `path:line: message` and exits 0, with line 1 for
  a whole-file finding. Nothing on stdout means clean. A path may hold a colon,
  but never one followed by whitespace.
- A nonzero exit, or a stdout line in any other form, means the check itself is
  broken. It is reported as a check failure, never as a finding.
- A message ends with the fix, as a command when there is one. A signal that
  does not steer sends the next attempt down the same dead end.

The layer is harness-agnostic: one check command and one guard contract,
committed in the repo. Only the wiring is per harness.

Adding a check is dropping a file in the folder; nothing else changes. The
dispatcher looks in three places: agent1's own checks, the private agent2
repo's checks when that repo exists, and the checked repo's own checks folder.
It skips files over 1 MB.

It can check a whole repo (tracked plus untracked, not ignored files), only what
changed against HEAD, named files, or every git repo under `~/repos`. Exit 0 is
clean, 1 findings, 2 a check failed to run.

Before writing a check, find the same mistake by hand: a rule that says it, and
a violation that exists today. A check nobody has seen fire is a guess.

## Private checks

Checks for machine-specific rules belong in agent2, the private repo, not here.
The reverse split also happens: the nested-git-repo rule is general, so its
check is public here, while its allowlist of internet clones names this
machine's repos and lives in agent2. With the allowlist absent the check runs
with none.

## The trigger

After a run, the trigger lints only the files this session edited. When it finds
something it appends one message and continues the agent once, so the agent
fixes its own output before the user sees it. It stops after three nudges per
session, skips findings it already reported, and never looks at files the
session did not touch: a repo full of old findings must not nag on every run.
The full-population lint stays a deliberate act.

A check that failed to run comes back the same way, one line each in the form
`lint: check <id> failed in <root>: <error>`, because a failed check is not a
pass. It is reported once per check and repo, whatever its error says, so one
broken check cannot spend every nudge. A lint run that times out, crashes or
prints output that is not JSON comes back as a failure of the lint itself,
never as a clean run.

## Guards

A guard refuses a tool call before it runs, where the lint reacts after the
files are written. Four guards exist:

- **The command guard** refuses commands that hang, both measured. One
  recursive grep over `~/repos` ran 111 s of a 137 s session (17 GB, 169,203
  files) and was aborted, while ripgrep answered in 2.6 s. And the shell
  history held 9 `curl ... | sh` installs with no time limit, where a dead host
  blocks forever.
  It also refuses a `mkdir -p` that joins a folder in `~/tmp` from before the
  session, and prints the `mktemp -d` form: one session joined such a folder and
  later moved it to the Trash with six files of another job. It knows the
  folders from the session's start in Claude Code and pi, not in Codex, and
  does not see one that another session made since.
  It refuses a Python file server on a fixed port too, and names `serve_dir`,
  which picks a free one: another app had the port once, the error went to a
  log, and a test read the user's own app. A script file that starts such a
  server is not seen, only the command that writes it.
- **The edit guard** refuses an edit whose old text is not in the file exactly
  once. In one measured session 3 of 54 edits failed that way, one aborting a
  whole batch. The refusal prints the nearest text with line numbers, which is
  the read the rule asks for, so the next attempt is right. An edit that asks
  to replace every occurrence is exempt.
- **The shared tree guard** stops a session once when someone else is changing
  the git tree it is about to work in. On 2026-11-30 two sessions edited one
  repo at once, and one saw it only when a build ran code it had not written;
  taking its edits back out cost 4 tool calls and a backup patch. The guard
  reads git and the clock, not the command: the first call in a tree blocks
  when the tree holds uncommitted changes under 15 minutes old, and a later
  call blocks when the tree no longer matches what this session left after its
  last call. It blocks once per tree per session and prints the worktree
  command; the repeated call passes, since the changes may be the user's own.
- **The rule gate** refuses an edit that puts new rule text in a rule file
  before the user said yes to that exact text. A rule is judged as a draft
  first, and the approved text is noted; the gate compares the two. A typo
  fix, a new wrap and a rule moved word for word pass. A change made through
  the shell is caught at commit instead ([Git hooks](05_git_hooks.md)). It
  stops an agent that forgets, not one that cheats.

A guard message always carries the replacement command, for the same reason a
check message carries its fix. A guard can also be written once in any language
behind the common hook contract - event JSON on stdin, exit 2 blocks, stderr is
the reason - which Claude Code, Codex, Cursor and Gemini CLI all speak. The
exact wiring for each is in the determinize skill's
[harness wiring reference](../../skills/determinize/references/harness_wiring.md).

## The failure nudge

One hard tool error is noise; two in a row is a pattern. When the streak reaches
two, the user gets one line naming the learn-from-session skill's short pass,
which lists the session's failed calls and fixes the ones the user picks. It
stays quiet until a success resets the streak, and it runs only in interactive
sessions.

## The question judge

A question the agent asks the user is checked before it stands, in Claude
Code, pi and Codex. A reply is a question when it has a heading led by ❓,
the form the grill rule requires; every other reply is left alone.

#. A program checks the countable rules: one question, a context
   blockquote of at most 3 lines, lettered choices in the grill form, at
   most 4 choices with at most 3 detail lines each, no table, plain
   letters, at most 120 words. A failure goes back at once, with the fix.
#. Jev then answers five small questions about the text: are the words
   easy (a technical term the question defines counts as easy), is the
   decision plain after one read, could a newbie answer from
   the text alone, does every line bear on the decision, do the choices
   differ. Each answer at 0.7 or above counts in full, at 0.3 or below as
   nothing. The score is their mean out of 10, rounded down, so one
   failed part never passes. 9 and 10 pass.

A failed question goes back to the agent with the rule or the weak part
named, at most twice. The third draft is shown whatever it scores, with
one line such as `⚠️ judge: 7/10`. When Jev does not answer within 5
seconds, or no key is set, the question is shown with `⚠️ judge offline,
format only`: a judge that is down never silences the agent.

In pi and Codex the judge runs after the question is printed, so the user
sees each failed draft and then its rewrite. In Claude Code the agent runs
the judge on a draft before it prints anything, fixes the draft at most
twice, and prints only the final question, with its score line when it
still fails. The judge after the reply then skips that question, matched by
a fingerprint of its text, and still judges a question the agent printed
without that first run.

Each judged question adds one line to a machine-local log: the time, the
agent, the result, the score, the rewrite count and the names of the
rules that failed. The log never holds the question's text. The text
itself is sent to Jev, so a question can carry session details off the
machine.

## Other pi extensions

pi also gets a reminder when its own version changes (the first run only records
a baseline), and an optional model and thinking-level picker at session start,
which the package leaves out by default.

______________________________________________________________________

[Previous: Skills](03_skills.md) · [Next: Git hooks](05_git_hooks.md)
