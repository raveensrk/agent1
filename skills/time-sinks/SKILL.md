---
name: time-sinks
metadata:
  scope: global
description: List every activity of this session that took time, slowest first - the agent's tools plus its thinking and writing, measured by a script - with why each was slow and a faster way, then ask which to fix. Use when the user says what took so long, why was this slow, where did the time go, list the time consuming activities, or runs /time-sinks. For a full review with rules and checks, use learn-from-session.
argument-hint: "[transcript file, default this session]"
---

# Time sinks

Show where the agent's time went in a session, worst first, and fix what the
user picks. A script measures; you only group, name and explain. Never
estimate or add up a time yourself.

`SCRIPT` below is `analyze_commands.py` in
[learn-from-session's scripts](../learn-from-session/scripts/analyze_commands.py).
Run it by full path and stay in the project's folder: it helps the script find
the session. A file given as the argument goes last on both commands.

## 1. Measure

```sh
python3 SCRIPT --timeline
```

It prints each step in order, with its seconds of thinking and writing, its
seconds of tools, its failed calls, the last line a slow step printed, and the
user's messages between steps.
Read all of it. `guessing` on stderr: check that the first `[user]` line is
this session's. `no transcript`: say the session cannot be timed, and stop.

## 2. Group

An activity is a run of steps with one purpose, such as "finding why the
delete failed". Name it by that purpose, in plain words, never by its tool.

- Split a user's request when it held two purposes; join steps far apart when
  they served one.
- Retries and detours are their own activity when they cost more than the
  work they served.
- Leave out the steps of this review: stop at the last step before it.

Write one line per activity to a file in the scratch folder, each step in
exactly one, then let the script add them up:

```text
1-4,9: Finding why the delete failed
5-8: Checking the notes were gone
```

```sh
python3 SCRIPT --activities GROUPS_FILE
```

It refuses a step that is missing or used twice, and names it.

## 3. Report

Every activity the script lists, in its order, with its times:

```text
1. **Finding why the delete failed** - 6.2 min (37%), 9 calls, 3 failed
   - why slow: tried 3 ways before reading the error
   - faster: read the error first; keep the working script and reuse it
```

- Why: from the timeline and the calls around it. Not visible there: say
  "cause not visible", never guess.
- Faster: one concrete change, such as a script, a flag, fewer checks or
  calls in parallel. Nothing would help: say "fair cost".
- End with the script's last lines: the small ones added up, and the time not
  ranked. That time is the user reading, typing or away; do not judge it. A
  background job that kept the user waiting is worth a line of its own.
- A tool's time can include the wait for the user to approve the call. Say so
  when a quick command shows a long time.

## 4. Ask which to fix

Called by another skill or agent, or no user to ask: stop after the report.

Otherwise ask one multiple select, in the format of
[grill.md](../../docs/rules/grill.md), with only the rows that have a real
faster way. None: say so and end. Change nothing before the answer.

Build only what was picked. Before each, look for a rule, script or check that
already covers it and change that one instead. Show each fix working once, and
say what it saves, measured where it can be. Commit as
[git.md](../../docs/rules/git.md) says.

## Improve this skill

When: after the fixes, or after the user picks none. Judge this skill, not the
session. Signals, from this run only. No signal: say nothing. One suggestion a
run.

1. The user split, joined or renamed an activity.
2. The user named a slow part the list missed or ranked too low.
3. A reason was shown wrong, or a faster way was rejected as unreal.
4. The script read the wrong session, or its total did not match the session.

Every suggestion follows
[skill_improvement.md](../../docs/rules/skill_improvement.md). Read it first.
Change nothing without a yes.

No user to ask: never ask and never edit. Leave the `Skill note:` line that
file describes.

Where it goes: this file, or `analyze_commands.py` for signal 4.
