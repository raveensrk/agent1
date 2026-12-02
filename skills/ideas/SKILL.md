---
name: ideas
metadata:
  scope: global
description: Review Optimus Prime's saved improvement ideas with the user, apart from any work chat - list the waiting ideas, explain the one picked in plain words with an example, discuss it, then on a yes write and commit the rule, on a no mark it declined, on a later leave it waiting. Use when the user says review ideas, show me the ideas, what ideas are waiting, open the ideas, or runs /ideas. Run only when the user asks; never on your own.
---

# Review the ideas

Optimus Prime saves each improvement idea as a file while it works
(`docs/rules/experimental.md`, Self improvement) and says nothing in that
chat. This skill is where the user reads and decides them.

The tool beside this file does the listing and the state changes:

```sh
~/repos/agent1/skills/ideas/ideas.py help
```

## 1. Where to run

- Called with `review`: you are already in the review chat. Go to step 2.
  Do not rename the Rex session: the tab shares it with the work chat that
  opened it.
- Called any other way, inside a Rex terminal (`$REX_BLOCK` is set): run
  `ideas.py open`. It opens a new tab named `ideas` with its own chat.
  Tell the user the tab is open and stop; the review happens there.
- Not in Rex, or `open` fails: run the review here.

## 2. List

Run `ideas.py list`. Nothing waiting: say so in one line and stop.

Show the numbered list as it prints, without the file names. Ask which idea
first with the question tool: up to four options, oldest first; more than
four go through "Other", by number.

## 3. Explain one idea

Read the idea's file. You were not in the session it came from: the file is
all you know, so say so if it leaves a gap, and check what it claims
against the rule files before you repeat it.

Explain it for someone new to the topic, in five numbered lines:

1. What happened
2. The problem
3. Example - one picture from everyday life
4. My idea
5. What I need from you

Everyday words, short sentences, one thought per line. Say "helper", not
"subagent". Then show the exact change the file proposes: which rule file,
and the text, as a diff or a short quote.

Has the idea been built since it was saved? Search the rule files for it.
If it has, say so, run `ideas.py set FILE done`, and go back to step 2.

## 4. Discuss

The user may ask anything, as long as they like. Answer in the same plain
voice. Change the proposed text when they ask, and show it again.

When they want to see the rule as a whole, write it to a temp file under
`~/tmp` and open it in vim in a split to the right.

## 5. Decide

Ask with the question tool: Yes, No, Later.

- Yes: make the change in the rule file. A rule in public agent1 is
  written in general words with made-up names, never the user's projects,
  hosts or people. Run the repo's lint on the file, commit it, then
  `ideas.py set FILE done`. No push.
- No: `ideas.py set FILE declined`. Add one line to the file, under a
  `## Decision` heading, with the date and the user's reason.
- Later: `ideas.py set FILE later`. It stays in the list.

Another session may be working in the rules repo. If its tree has changes
you did not make, take a worktree and branch first
(`docs/rules/parallel_sessions.md`).

Commit the idea file's new state in its own repo, then go back to step 2.

## 6. End

When the list is empty or the user stops: one line with how many were
accepted, declined and left waiting. Never offer ideas of your own here.

## Improve this skill

When: after the last decision of a review. Judge this skill, not the ideas.
Signals, from this run only. No signal: say nothing. One suggestion a run.

1. The user asked what an explanation meant.
2. An idea file lacked what was needed to judge it.
3. An idea was listed that was already built or already declined.
4. The user corrected the proposed rule text more than once.
5. A state change or a commit failed.

Every suggestion follows
[skill_improvement.md](../../docs/rules/skill_improvement.md). Read it first.
Change nothing without a yes. Save it as an idea file, never as a message
in the review.

Where it goes: this file.
