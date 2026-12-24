---
name: learn-from-session
metadata:
  scope: global
description: >-
  Review the current session as a coach, in any harness (Claude Code, pi, Codex) - find patterns, errors, inefficiencies, gotchas and improvements; turn the repeatable ones into deterministic checks and guards and build them; research better approaches online; interview the user until the goal is clear; rank the findings and merge durable rules into the right rule file or AGENTS.md. Use when the user asks to learn from this session, improve the workflow from it, update an AGENTS.md with its lessons, add a check for a mistake that keeps happening, or runs /learn-from-session. Short pass over failed calls only, with quick fixes: learn from failure, what failed, why did that fail, or /learn-from-session failures. Asks before writing and shows diffs. For a read-only look back, use retrospective-ant.
argument-hint: "[failures | path to AGENTS.md or a rule file]"
---

# Learn from session

A session review that trains future sessions: read the transcript, interview
the user, find the missing signals, research better approaches, rank the
findings, and merge the durable rules. The point is not a prettier rule, it is
a session that cannot repeat the mistake. Nothing is written without approval.

`SKILL_DIR` below is this skill's folder. Run the scripts by full path and stay
in the project's folder: it helps them find the session.

Every question to the user is plain text in the reply, one at a time, in the
format of [grill.md](../../docs/rules/grill.md). It needs no harness feature.
No user to ask (another agent called this): write nothing, return the findings
and the open questions.

## Which pass

- **Short pass**, only when asked: the argument is `failures`, or the user says
  learn from failure, what failed or why did that fail. Follow
  [Short pass](#short-pass) and skip sections 1 to 12, apart from those it
  names.
- **Full review** every other time: sections 1 to 12.

## Short pass

Failed calls of this session only, fixed now. No interview, no research.

1. Run `python3 SKILL_DIR/scripts/analyze_commands.py --failures` and read all
   of it. It lists each call the harness marked as failed and each one the user
   stopped. None: say so and end. `guessing` and `no transcript` on its output
   mean what section 1 says.
2. Report in chat, one entry per failure. The same failure twice is one entry
   with a count.

   ```text
   1. bash: grep -rn "pattern" ~/repos
      - what failed: refused by the guard, recursive grep
      - why: grep -r walks every file; the rule asks for rg
      - fix: rg -n "pattern" ~/repos
      - status: open
   ```

    - Why: from the error and the calls around it. Not visible there: say
      "cause not visible", never guess.
    - Status: `open`, or `already fixed` with how. A search that found nothing
      and exited 1 is `harmless`.
3. Nothing open: say so and go to step 5. Otherwise ask which numbers to fix,
   and change nothing before the answer.
4. Make each named fix, then run the failed action or its check again and show
   the result. A fix that does not hold is reported as failed, not done. A fix
   that is hard to undo still needs its own yes.
5. Offer one lasting fix, only for a failure that can happen again and that
   nothing covers yet. A guard or check follows section 4; a rule follows
   sections 9 to 11. Otherwise offer nothing.

## 1. Read the transcript

```sh
python3 SKILL_DIR/scripts/session_text.py
python3 SKILL_DIR/scripts/analyze_commands.py --session
python3 SKILL_DIR/scripts/analyze_commands.py --timeline
```

The first prints `[user]`, `[assistant]` and `[tool name]` lines: read all of
it. The second times every call, so the cost of the session is a number and
not an impression: the wall clock, the tool time, every call over five
seconds, the aborted and failed ones, repeated calls, and hang-prone command
shapes with the fix. A call over five seconds is a finding; a call over sixty,
or one the user aborted, is the first row of the report.

The third lists each step in order, thinking and writing included. Read the
[time-sinks](../time-sinks/SKILL.md) skill and follow its sections 2 and 3:
group the steps into activities, then let the script add them up and rank them.
Never skip this, however short the session: section 7 opens with that list.

```sh
python3 SKILL_DIR/scripts/analyze_commands.py --activities GROUPS_FILE
```

Skip that skill's own question: section 8 asks about its rows once.

Both find the current session by themselves in Claude Code, pi and Codex. To
read another one: `--path FILE` for the first, `--session FILE` for the second.

- `guessing` on stderr: the harness did not name its session. Check that the
  first `[user]` line is this session's before going on.
- `no transcript`, or output with no lines: a harness the scripts cannot read,
  or a session it does not save. Work from the conversation alone, say so in
  the findings, and give no timings.

## 2. Interview, phase one - the goal

Ask until all four are clear: the goal of the session, what success looked
like, the constraints, and how the user wants the assistant to work. Skip what
the transcript already answers.

Every confirmed answer ends as one of four: a rule (section 10), a check
(section 4), dropped, or an open question because it cannot be made
operational.

## 3. Analyze

Read the transcript for:

- Patterns: repeated mistakes, user corrections and phrasing.
- What failed: each failure, its root cause, and why.
- What passed: each success, and why it worked, so it can be repeated.
- Inefficiencies: wasted steps, slow commands, redundant reads, retries, timed
  by the script and not judged by feel. Start from the time-sinks list.
- Gotchas: non-obvious environment, tool or format traps.
- Conversation: unclear questions, buried answers, wrong assumptions, missing
  confirmation before risky steps.
- Repetition: manual steps or command sequences one small script would remove.
  Propose the script with its location, not just the idea.

The talk behind this skill ("Harness Engineering on Rails", Joël Quenneville,
[Rails World 2026](https://rubyonrails.org/world/2026/sessions/harness-engineering))
asks these of every session. Answer each with a transcript line:

- Where did I have to intervene?
- What signals were missing?
- Was there anything I had to copy back and forth by hand?
- Is there anything in `AGENTS.md` that could be done deterministically
  instead?
- Did the conversation degrade?
- Could this have been split?
- Are there any mistakes that happened multiple times?

Rank every finding by impact: time lost, error frequency, quality or speed
gain.

### Mine the command history

Only when the user asks about what they type themselves:

```sh
python3 SKILL_DIR/scripts/analyze_commands.py --history
```

It reads `~/.bash_history`, or the file given, and ranks by frequency:
repeated prefixes and exact repeats (a missing alias, script or prompt
template), long one-liners (script candidates) and hang-prone shapes with
their fix. The file has no exit codes: confirm a suspected retry against the
transcript.

### Rule-quality gate

A proposed rule that fails any of these is reshaped or dropped:

- Evidence: the session ran it and observed the result.
- Falsifiable: a command or read proves a violation.
- Scoped: it says where it applies (machine-wide, repo, tool-only).
- Non-conflicting: a conflict amends one side in the same change.
- Supersede-aware: replacing an older rule updates that rule too, and the
  commit message names it.

## 4. Find the missing signals

A finding that ends up as prose is one the next session has to remember. Sort
every finding into the grid, then act on its cell:

|                          | computational              | inferential    |
| ------------------------ | -------------------------- | -------------- |
| **feedback** (after)     | lint, test, check          | agentic review |
| **feedforward** (before) | generator, template, guard | rule prose     |

- **Lint-shaped**: a machine can compute the right answer. Build a check.
- **Guard-shaped**: it should never happen, and the tool call can be stopped
  first. Build a guard that refuses with the replacement command, never a bare
  "no".
- **Generator-shaped**: a fixed file shape the agent hand-rolled. Build a
  generator or template.
- **Judgement-shaped**: taste, structure, naming. It stays a rule or a review
  step; say so instead of pretending it is checkable.

Then:

1. Look for what already covers it:
   `python3 ~/repos/agent1/harness/lint.py --list` names every check and its
   quadrant. Read the target file before claiming a rule is missing.
2. Pick the home by scope: every repo, `~/repos/agent1/harness/checks`; this
   machine or private, `~/repos/agent2/harness/checks`; one project,
   `<repo>/scripts/checks`.
3. A guard or an automatic trigger must work in every harness the user runs,
   not only in this one. Write the rule once and wire it to each, as
   [harness_wiring.md](../determinize/references/harness_wiring.md) says. A
   harness that cannot run it is named in the findings.
4. Write the check with a message that carries the fix as a command, then run
   it over every repo: `python3 ~/repos/agent1/harness/lint.py --repos`. It
   must find the case that motivated it, and every other hit must be real. A
   check nobody has seen fire is a guess.
5. Report the first-run count. Many old violations are a cleanup task, not a
   reason to wire the check to a trigger.

A whole rule file to convert, not one finding: use the
[determinize](../determinize/SKILL.md) skill.

## 5. Signals from Jev

Optional. Jev is an outside model that answers typed questions (a label, a
score) with a probability; code owns the thresholds and the counts. It sends
the user's turns, the replies before them, the judged commands and the
proposed rules to `api.typesafe.ai`. Look at what would go, then ask before
sending:

```sh
python3 SKILL_DIR/scripts/jev_signals.py --session --rules RULES.json --dry-run
```

- A secret or private data in that output: do not send.
- After a yes, run it again without `--dry-run`.
- `RULES.json` is `[{"id": "R1", "text": "..."}]`, one entry per rule the
  review proposes. Leave `--rules` out when there are none.
- It asks for a label per user turn, a waste score per slow or failed call, a
  quadrant and an impact per finding, and four scores per rule.
- Short turns label badly from bare text; `--turns TURNS.json` gives annotated
  ones.
- An answer under 0.6 confidence is an open question, not a verdict.

No `TYPESAFE_API_KEY`, or a no: make the same judgements in prose and say they
were not machine-labeled.

## 6. Research

When a better approach is suspected, search the web with whatever tool the
harness has, even if the session succeeded. None: say the suggestion is
unchecked. Prefer official docs, check the suggestion applies to the installed
version, and cite the link. Public words only: nothing private from the session
goes into a query.

## 7. Findings

Keep them in chat. Write a file only when the user asks for one, as
`~/tmp/session_review_<YYYY-MM-DD>.md`.

First the ranked list of activities from section 1, each with its time, why it
was slow and a faster way.

Then a numbered list, highest impact first, one entry per finding:

```text
1. **High:** <finding>
   - quadrant: <feedback|feedforward>/<computational|inferential>
   - evidence: <line from the transcript>
   - fix: <action>
   - source: <link, when there is one>
```

Include what worked. Then every check built or proposed: its path, first-run
count, and which harnesses it is wired in. End with `Open questions`, which
hold everything only the user can answer.

## 8. Interview, phase two - improvements

Ask about each proposed improvement before writing it: keep, drop or change. A
check and a rule are separate questions, because one is code and one is prose.
Ask at most three; anything low-stakes goes to the open questions. A review
that asks ten questions costs more than its findings save.

## 9. Pick the target

A path the user passed wins. Otherwise offer the ones that exist, each with one
line on what it covers:

1. The project's `docs/rules/`, or its `AGENTS.md` when it has none: true only
   in this project.
2. `~/repos/agent1/docs/rules/experimental.md`: a new rule on trial,
   everywhere.
3. The topic file in `~/repos/agent1/docs/rules/`: a correction to a rule that
   is already there.
4. `~/repos/agent2/AGENTS.md`: private, or true only on the user's machines.

Never a file only one harness reads (`~/.claude/CLAUDE.md`,
`~/.codex/AGENTS.md`, `~/.pi/agent/AGENTS.md`): the others would miss the rule,
and an install overwrites it. `CLAUDE.md` in a project only points to
`AGENTS.md`.

Read the chosen file in full before editing.

## 10. Merge

- Search every rule file for the same rule first (`rg -i`). One exists: change
  it instead of adding a second.
- Fit each rule into an existing section and match the file's voice, heading
  depth and punctuation. A new section is named after the topic, not the
  session.
- Never reword, reorder or delete other content. A rule a check has taken over
  is replaced by one line that points to the check.
- Durable rules only: corrections, conventions, commands, gotchas.
- No durable rules: say so and write nothing.

## 11. Approve, then write

1. Copy the target to a new folder, `mktemp -d ~/tmp/review.XXXX`, and make
   every edit on the copy.
2. Show `diff -u TARGET COPY`. Check first that it holds every intended edit.
3. Wait for an explicit yes.
4. Make the same edits to the real file, re-read the changed parts, and lint
   them.
5. Commit as [git.md](../../docs/rules/git.md) says, with the reason for the
   rule in the message. Never push.

Checks are code: show them, and run them and their tests before they count as
approved.

## 12. Close follow-ups

Every item found on the way gets an outcome before the session ends: fixed,
saved as a task with `task-router-2`, or dropped with a reason. Nothing is left
only in chat.

When every item has its outcome, end the reply with this line, alone:

```markdown
[Learned from session - safe to exit]{.go}
```

An item still open: no such line; name what is open instead. With no
painter (pi, Codex, painter off), write the words plain.

## Improve this skill

When: after section 12, or after the short pass. Judge this skill, not the
session reviewed. Signals, from this run only. No signal: say nothing. One
suggestion a run.

1. A script read the wrong session, or missed calls or turns the conversation
   shows.
2. A harness changed its transcript format or session variable.
3. The user dropped a proposed rule as a one-off, vague or already covered.
4. The user named a costly problem the findings missed.
5. A step needed a tool this harness does not have.
6. The short pass missed a failure the user named, or ran when the full review
   was asked for.

Every suggestion follows
[skill_improvement.md](../../docs/rules/skill_improvement.md). Read it first.
Change nothing without a yes.

No user to ask: never ask and never edit. Leave the `Skill note:` line that
file describes.

Where it goes: this file, or `scripts/transcript.py` for signals 1 and 2.
