---
name: judge2
metadata:
  scope: global
description: "Score how good a piece of work is, 0-10 for each factor that fits it (such as Performance, Code quality, Appearance, Ease of use) plus an overall score, with the gaps written as fixes. Scores anything given - code, a document, a plan, a picture of a screen. Read only - never changes what it scores, and checks no spec. Also judges and improves every draft rule before it is written to a rule file. Use when the user says judge this, score this, rate this, how good is this, or runs /judge2, and each time a rule is about to be added or changed."
argument-hint: "[file, folder or text] [factors to score]"
---

# Judge

Score how good the given work is. A factor is one thing the score looks at,
such as Performance. Pick the factors that fit the input, score each 0 to 10,
then give one overall score. Never change what is scored. One exception:
[a draft rule](#a-draft-rule) that is not saved yet.

This skill checks no spec. "Does it do what was asked" is not a factor here.
Correctness is a factor the judge may pick: it checks the work against what
the work says about itself, such as a script's own help text, never against
a spec.

## No user to ask

Another agent called the skill: never wait. Take the recommended answer, go
on, and list each question with the answer taken under Notes.

## Steps

1. Input: the file, folder or text given. None given: ask what to score.
2. Pick the factors: [Factors](#factors).
3. Get proof for each factor: [Proof](#proof).
4. Score: [Score](#score).
5. Reply in the session with the [Report](#report).
6. Clean: stop. Anything else, a pass with open items too: go on to
   [Rounds](#rounds).

## Factors

Read the input first, then pick 3 to 6 factors that fit it.

- Factors the user names win: score those and add none.
- Leave out a factor that does not fit. Performance does not fit a document.
- Say in one line what each picked factor means for this input. It goes in
  the report's table.

Where to start, by kind of input. Add, drop or change as the input needs:

- Code
    - Correctness
    - Performance
    - Code quality
    - Ease of use
- [A CLI program](#a-cli-program)
    - Invocation
    - Streams
    - Output
    - Robustness
    - Speed
    - Code quality
- A screen or its UI
    - Appearance
    - Ease of use
    - Performance
- A document or prose
    - Clarity
    - Correctness
    - Completeness
- A plan
    - Clarity
    - Completeness
    - Risk
    - Correctness
- [A rule](#a-rule)
    - Clarity: only one way to read it
    - Scope: says when it applies, when it does not, and the exceptions
    - Consistency: does not clash with another rule or repeat one
    - Checkability: easy to tell if it was followed
    - Simplicity: short, simple words, few steps, correct spelling and
      grammar

### A CLI program

The input is a CLI program when it is a runnable that takes arguments, or
the user says CLI. It gets the 6 factors listed for it: Correctness folds
into Invocation and Performance into Speed.

What each factor covers:

- Invocation
    - help calls
    - bare calls
    - flags
    - unknown subcommands
    - exit codes
    - `prog: message` errors
- Streams
    - stdin
    - stdout for data and stderr for the rest
    - pipes
    - redirection
    - SIGPIPE
- Output
    - colors only on a TTY
    - `NO_COLOR`
    - `--json`
    - width
- Robustness
    - Ctrl-C
    - no hang on an open stdin
    - `--dry-run`
    - Unicode
- Speed
    - median wall time over 5 runs on the sandbox

Speed: `-h` and bare calls at 100 ms or less score 10, at 500 ms or less
7, over 1 s 4 or less. A call that does real work is judged by what it
does, with no fixed limit.

Proof is
[cli_probe](../cli-design-review/scripts/cli_probe): run it with every
subcommand, a `--stream` call that prints data and a `--stdin` call that
reads it, then map each check line to its factor. Its `help` says what
each check means. Its TTY check opens and closes its own Rex window, else
tmux; with neither, Output's TTY half is `not measured`.

### A rule

First find the rule's type, and name it in the report with one line of why:

- Deterministic: a program can decide if it was followed, with the same
  answer every time. Example: "Max 80 columns". It must be a check in code:
  a harness check or a lint.
- Non-deterministic: it needs judgement. Example: "Use simple language". It
  must be a written rule.

A file with many rules gets a type for each rule. A rule that mixes both is
split, and each part gets its own type.

A rule in the wrong place is a gap against Checkability:

- Deterministic, with no check: the fix names the check to write. Search
  [harness/checks](../../harness/checks) and the linters
  [lint.py](../../harness/lint.py) runs first, as one may exist.
- Deterministic, with a check: the fix cuts the written rule, unless it says
  something the check cannot.
- Non-deterministic, but a check fakes it, such as with a regex: the fix
  removes the check and keeps the written rule.

[harness.md](../../docs/rules/harness.md) has the reasons, and the
[determinize](../determinize/SKILL.md) skill does the move.

### A draft rule

Every rule comes here before it is written to a rule file. These steps
replace [Rounds](#rounds): no subagent, and no commit before the user's yes.

1. Keep the draft in the chat, never in the file.
2. Search the other rules for a clash or a repeat: the proof for Consistency.
   A similar rule exists: the draft becomes a change to that one.
3. Find the type. Deterministic: stop, and suggest the check instead of the
   rule.
4. Score it. Not a pass: fix the gaps once and score it again.
5. Close call: you are not sure of the type, or it still does not pass. Only
   then take personal details out of the draft and run
   [rule_gate](scripts/rule_gate) `second-opinion` with it on stdin. It asks
   Sol and Neon, which do not see your score. A model that cannot be reached
   is named, and you go on without it.
6. Show the user the old text, the new text and every opinion, with the cost.
   Opinions that disagree are the user's to decide. Wait for a yes.
7. After the yes, run `rule_gate approve` with the final text on stdin, then
   save it. Until then a hook refuses the save and the commit.

No user to ask: never run `approve`. Give the draft and its score in the
report, and leave the file alone.

## Proof

Every factor's score rests on proof named in the report: a file and line, a
measured time, a picture of the screen.

- Read first.
- Safe checks are allowed when reading cannot show it: time a command, or
  start the app on made-up data and take a picture of the screen.
- A check never changes a file being scored, never touches real data, and
  writes its own files only under `~/tmp`.
- A factor with no proof is marked `not measured`. It gets no number, and
  the report says what would measure it. Never guess a number.

### Rex

When a picture is the proof - a TUI, a painter's output, a CLI's colors -
the judge drives Rex itself. Code-only and doc-only input never opens Rex.
In the `rex` CLI a window is what the app shows as a tab, and a block is a
pane.

1. Open what the test needs: a session (`rex session new`), a window
   (`rex window new --focus=false --json`), or panes (`rex split`). Always
   `--focus=false` where the command has it, and `--json` to read the id.
2. Write down every id it creates, at once, in `~/tmp/judge2/<run>/ids.txt`.
3. Each pane runs on its own sandbox under `~/tmp`: its own data folder and
   env vars, never real data.
4. Read what a pane shows with `rex capture`, as text proof.
5. Screenshot. `rex window focus` moves only the server's active window, not
   the tab the app shows, so switch the app itself:
    1. Note the session and your own window: `rex whoami --json`
       (`session_id`, `window_id`).
    2. Show the test window:
       `rex -C <app> do session.select session_id=<S> window_id=<W>`. `<app>`
       is the `app` row of `rex client ls`. It needs Remote Control on in
       Rex's Settings under General; if refused, ask the user to turn it on,
       and use `rex capture` text meanwhile.
    3. Wait a second, then
       `screencapture -o -x -l <windowid> ~/tmp/judge2/<run>/<step>.png`.
       The window id is the Rex window's `kCGWindowNumber`, from
       `CGWindowListCopyWindowInfo` (a short Swift script).
    4. Switch back to your own window with the same `session.select`.
   If the Rex window is on another Space, bring it to the front once before
   the first picture, and say so in the report.
6. Close only the ids in `ids.txt`, newest first, also after a failure or an
   error: panes, then windows (`rex window close`), then sessions
   (`rex session kill`). Never close anything it did not open. A close that
   fails goes in Notes with the command to run.
7. The pictures stay in `~/tmp/judge2/<run>/` and the report names them.
8. No Rex: tmux panes read back as text, and Appearance is marked
   `no screenshot`.

#### A TUI

A TUI is tested at the 4 sizes in
[tui.md](../../docs/rules/tui.md#testing), which also says when a size
passes. With the steps above:

1. One window split into 4 panes: full, 1/2 width, 1/2 height, 1/4. Read
   each pane's size with `rex capture` first. A pane under the app's minimum
   size gets a full-size pane via `rex zoom` instead.
2. The same steps run in all 4 panes in parallel.
3. A picture at each key step, such as the main screen, the help page, a
   search match and after a resize. Each picture shows all 4 panes.

## Score

- Each factor: 0 to 10, with one line of why.
- Overall: 0 to 10. It is a judgement, never an average of the factors.
- Pass: the overall is 9 or 10 and no factor is under 7. Anything else
  fails.
- A `not measured` factor is left out of the pass rule.
- Open item: a gap, a bug, a miss (something the work should cover and does
  not) or an update the work needs elsewhere, such as its docs, tests, help
  text or installed copy. One found earlier and not fixed still counts,
  however old or rare it is.
- Clean: a pass with no open item. A score of 9 alone does not end the run.

## Rounds

A round is one run of steps 2 to 5. A round that is not clean is followed by
fixes and a new round, 5 rounds at most.

1. The judge never fixes. After a report that is not clean, fix and test
   before the next round:
    1. Fix: the session starts one fix subagent for the round. Its brief
       starts with
       [agent_brief_header.md](../../docs/prompts/agent_brief_header.md),
       then lists every open item from the report. It edits in place and
       does not commit.
    2. Test: the session writes its own check before it reads how the
       subagent tested: a check per bug, a fresh read of each gap's place,
       and the tests near the changed files only, never the full suite. The
       subagent's own tests do not count
       ([independent_check.md](../../docs/rules/independent_check.md)).
    3. Check failed: send only the failing lines back to the same subagent,
       2 tries at most. Still failing: go on, and the next report names the
       fix that failed.
    4. Check passed: the session commits the round, such as
       `fix: judge2 round 2 gaps`, then runs steps 2 to 5 again on the
       changed work.
2. Stop at the first clean round, or after round 5. After round 5 with
   items open, ask the user about each, one at a time: fix it or drop it.
   Only the user drops an item; never end with one open and unasked.
3. Keep the same factors in every round, so the scores can be compared.
4. A new round reads the changed work fresh and gets new proof. It never
   reuses an old score.
5. Work this session did not make: ask once before the first fix. A no ends
   it at round 1.
6. No user to ask: one round only. The caller decides what to fix.
7. Every round ends with a reply that shows its score: the overall score,
   pass or fail, the number of open items, and one table with a column for
   each round so far and a row for the overall score, each factor and the
   open items. Under it, a numbered list says for each round what was fixed
   before it, the check result (pass, or the fix that failed) and any
   regressions found. Show it the moment the round ends, also when the judge
   ran as a subagent, before any fix starts.

## Report

1. **Score**: the overall score and pass or fail, then a table with one row
   for each factor: what it means for this input, its score, why, and the
   proof.
2. **Gaps**: a gap is anything that keeps a score short of 10. Write each as
   a fix someone can make without asking a question: the factor, what is
   wrong, where, and what to do.
3. **Bugs**: a bug is a gap where the work itself behaves wrongly: code
   that gives a wrong result, or a line in a document or plan that makes
   the reader fail. Write it like a gap, with the factor it counts against.
   List each bug once, here, and not under Gaps. A missing or weak test is
   a gap, never a bug.
4. **Misses and updates**: the other open items, each written like a gap.
   None of any kind: say `0 open`.
5. **Notes**: each `not measured` factor and what would measure it, each
   safe check that was run, and each question answered without the user.

## Improve this skill

When: after the report. Judge this skill, not the work.
Signals, from this run only. No signal: say nothing. One suggestion a run.

1. The user showed a factor's score was wrong, with evidence.
2. The user added, dropped or renamed a factor the skill picked.
3. A gap was not a fix: someone had to ask what to change.
4. A number was given with no proof, or a check changed a scored file.
5. A bug was listed as a gap, or a gap as a bug.

Every suggestion follows
[skill_improvement.md](../../docs/rules/skill_improvement.md). Read it first.
Change nothing without a yes.

No user to ask: never ask and never edit. Leave the `Skill note:` line that
file describes.

Where it goes: this file.
