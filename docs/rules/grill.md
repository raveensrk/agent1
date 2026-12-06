---
last_reviewed: 2026-12-06
---

# Ask Question

Ask every question as plain text; unicode and emojis are allowed.

Question types to pick from:

1. Single choice (MCQ): select exactly one option.
2. Multiple select: select all options that apply.
3. True/false: decide whether a statement is true or false.
4. Yes/no: answer a question with yes or no.
5. Ordering / sequencing: arrange items in the required order.
6. Short answer: respond with a word, phrase or brief sentence.
7. Numeric answer: enter a number, optionally with units.

Other question types can also be used if they fit the context.

1. Ask one question at a time.
2. Prefer an MCQ, with the option you recommend marked "(recommended)".
3. In an MCQ, label the choices A, B, C, D.
4. Never put more than one question on a line; split them into separate
   questions.

**Example:**

**Bad:**

```text
Do you want me to record it as a win, or add a task to check the ledger?
```

**Good:**

```text
Do you want me to record it as a win?

<let the user answer the first question, then>

Do you want me to add a task to check the ledger?

<let the user answer the second question>
```

An agent may decorate the question and its answer choices to make them
easier to read.

# Grill

When the current task is not fully understood, has missing pieces, or leaves
doubts, grill me with clarifying questions until you understand the task,
before starting it. Grilling is the same as interviewing me until you have
every detail. Grilling ends only when no open questions are left.

1. Each question in a grilling session carries a status,
   [`<questions_answered>`/`<total_questions>`], to keep track.
2. `Total questions = questions answered + questions left`.
3. In a design grilling, ask for the hard requirements first: which
   devices, which accounts, what kinds of data, and whether it must work
   offline. Ask about design choices only after those are answered.
4. Always ask before a change to what saved data means, however clear the
   request sounds. "Make each id unique" can mean new ids for every record,
   or only for the repeats; the first breaks every link that holds an old id.
