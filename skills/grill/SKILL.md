---
name: grill
metadata:
  scope: global
description: Grill the user with clarifying questions, one at a time, until a goal is fully understood, then show a summary of every answer and wait for a go. Use only when the user types /grill or says grill me.
---

# Grill

Run only when the user types `/grill` or says "grill me". Never on your own.

A grilling exists for one thing: clarity on one goal, so the work that
follows makes no mistakes. Grilling is asking the user questions until no
doubt about that goal is left.

## 1. Pick the topic

- An argument after `/grill` is the topic: `/grill new backup script`.
- No argument: the topic is the task under discussion in this chat.
- No argument and no task in the chat: ask what to grill on, as one
  question.

## 2. Grill

Read [grill.md](../../docs/rules/grill.md) and follow it for every
question: the format, the `[answered/total]` status, one question at a
time, hard requirements first, and the question judge before printing.

- Before each question, check what the repo, its docs and this chat already
  answer. Ask only what they do not.
- Raise the total when an answer opens a new doubt; never hide one.
- Stop only when no open question is left.

## 3. Summarize

Print one table: number, decision, answer. Below it, list any extra
detail the user gave beyond a letter. Then ask for a go. Start no work
until the user says go.

## 4. Improve this skill

When: after the summary gets its go, or after the user stops the
grilling. Judge this skill, not the topic. Signals, from this run only. No
signal: say nothing. One suggestion a run.

1. The user asked what a question meant.
2. The user fixed or rejected the summary.
3. The user stopped the grilling as too long.
4. The grilling ended without clear understanding of the goal. This one
   means the skill needs rework, not a one-line edit.

Every suggestion follows
[skill_improvement.md](../../docs/rules/skill_improvement.md). Read it
first. Change nothing without a yes.

Where it goes: this file. The question rules themselves go in
[grill.md](../../docs/rules/grill.md).
