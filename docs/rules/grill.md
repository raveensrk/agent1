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

1. Ask one question at a time.
2. Prefer an MCQ, with the option you recommend marked "(recommended)".
3. In an MCQ, label the choices A, B, C, D, and only the choices: the
   user answers with the letter.
4. Never put more than one question on a line; split them into separate
   questions.
5. Write in simple language, with short everyday words around the correct
   terms. Never swap a correct term for a vaguer word: define it in the
   sentence before its first use ([working_style.md](working_style.md)).
6. Do not overwhelm: give only what is needed to answer.
7. Write for a newbie: someone new to the topic must understand the
   question and be able to answer it from what it says alone.

In Claude Code, judge a question before you print it, so the user sees one
copy. The question judge is the program that checks a question's format and
readability.

1. Send the draft to it on standard input:
   `~/repos/agent1/harness/hook.ts judge-draft <<'DRAFT'`, the draft from
   its ❓ heading to its last line, then `DRAFT`.
2. When it names fixes, rewrite the draft and run it again. Never print a
   draft.
3. When it says to print, print that text unchanged, as the end of the
   reply. A note line it gives, such as `⚠️ judge: 8/10`, goes above the
   heading.
4. The Stop hook skips a question cleared this way. A changed or skipped
   one meets the painter's gate: the gate judges it before it is shown, and
   one that fails is sent back unseen. With the painter off, the Stop hook
   judges it after it is printed.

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
   [`<questions_answered>`/`<total_questions>`], to keep track.
2. `Total questions = questions answered + questions left`.
3. In a design grilling, ask for the hard requirements first: which
   devices, which accounts, what kinds of data, and whether it must work
   offline. Ask about design choices only after those are answered.
4. Always ask before a change to what saved data means, however clear the
   request sounds. "Make each id unique" can mean new ids for every record,
   or only for the repeats; the first breaks every link that holds an old id.
