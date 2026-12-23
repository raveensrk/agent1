---
last_reviewed: 2026-12-07
---

# Ask Question

Ask every question as Markdown in the reply, formatted to be read at a
glance. A question uses:

1. A heading that states the question, led by ❓.
2. A blockquote for the context.
3. The choices, as a Pandoc lettered list: the letter, a period, two
   spaces, then the name, with its details as a bullet list indented four
   spaces under it. The letter is the only label a choice carries: no
   bullet, no list number and no color marker beside it.

   ```text
   A.  **Something**
       - Nested thing
   ```
4. Bold for the choice names, italic for a side note, both for the
   recommended mark.
5. Inline code for literal text: commands, flags, file names, the answer to
   type.
6. Links for files and pages.
7. Emojis:
    - ❓ for the question.
    - ⭐ for the recommended choice.

No table in a question: what would go in its cells goes in the nested
list under each choice. A short yes/no question may drop the nested list.
Styled Unicode letters (`𝗯𝗼𝗹𝗱`, `Ⓐ`) are not used: search and copy miss
them.

Question types to pick from:

1. Single choice (MCQ): select exactly one option.
2. Multiple select: select all options that apply.
3. True/false: decide whether a statement is true or false.
4. Yes/no: answer a question with yes or no.
5. Ordering / sequencing: arrange items in the required order.
6. Short answer: respond with a word, phrase or brief sentence.
7. Numeric answer: enter a number, optionally with units.

Other question types can also be used if they fit the context.

1. In every reply, ask at most one question and wait for the answer.
2. Ask yes/no only for one named action. For alternatives, use a lettered
   MCQ, with the option you recommend marked "(recommended)".
3. In an MCQ, label the choices A, B, C, D, and only the choices: the
   user answers with the letter.
4. Ask for one decision only. Do not combine separate confirmations in
   one sentence with “and” or “or”. Ask the first question, wait for the
   answer, then ask the next only if still needed. One exception: with 3 or
   more small open items that do not depend on each other, ask one multiple
   select that lists them. An item not picked stays open. An item with several
   possible answers, or one that is hard to undo, keeps its own question.
5. Write in simple language, with short everyday words around the correct
   terms. Never swap a correct term for a vaguer word: define it in the
   sentence before its first use ([working_style.md](working_style.md)).
6. Do not overwhelm: give only what is needed to answer.
7. Write for a newbie: someone new to the topic must understand the
   question and be able to answer it from what it says alone.
8. A question about how a program behaves or what it shows starts with a
   before and after example, built from real output, ahead of the
   choices.

The question judge is opt-in: `/question-judge on`. While it is on, its
rule loads at session start.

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

# Grill

When the current task is not fully understood, has missing pieces, or leaves
doubts, grill me with clarifying questions until you understand the task,
before starting it. Grilling is the same as interviewing me until you have
every detail. Grilling ends only when no open questions are left.

1. Each question in a grilling session carries a status,
   [`<current_question>`/`<total_questions>`], to keep track: `[2/5]` is
   on the 2nd question of 5, and the first one is `[1/5]`.
2. `Total questions = current question number + questions left after it`.
3. In a design grilling, ask for the hard requirements first: which
   devices, which accounts, what kinds of data, and whether it must work
   offline. Ask about design choices only after those are answered.
4. Always ask before a change to what saved data means, however clear the
   request sounds. "Make each id unique" can mean new ids for every record,
   or only for the repeats; the first breaks every link that holds an old id.
