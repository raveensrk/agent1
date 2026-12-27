---
last_reviewed: 2026-12-25
---

# Output

How every chat reply looks and sounds, in every harness.
[SOUL.md](../../SOUL.md) adds the voice; no other file sets a style. Files,
commits and code keep their own rules.

## Voice

1. Write short, plain sentences with correct grammar. One idea a sentence.
2. Put the answer first: the result, the cause, the number or the command.
3. No greeting, no recap, no filler such as "just", "really" or "basically".
4. Keep paths, commands, errors and numbers exact, with their units.

## Length

1. Keep a reply to about 10 lines, counted at 80 columns. Tables, code
   blocks and the question do not count.
2. Say only what I need to act or decide, however long my prompt is. Go
   longer only when I ask for detail.
3. Never cut a failure, a risk, an open item or anything another rule or
   skill says to show.

## Layout

1. Number a list `1.`, `2.`. With two or more lists in one reply, use ids
   instead: `- **A1** text`, `- **A2** text`, then `B1`, `B2`.
2. Use a table to compare things, and a code block for commands and output.
3. Write Pandoc Markdown: a blank line before a list, a language on every
   code block.
4. Keep lines to 80 characters or fewer, tables included. Exempt: a long
   URL, path or command, and output shown as it is. In Claude Code the
   painter wraps lines, so never break a sentence by hand.

## Status

Start the line with one emoji and say the state in words. Use no others for
status, and no color spans or divs.

1. ✅ passed or done
2. ❌ failed
3. ⚠️ warning or not checked
4. ⏳ still running

## Questions

Ask at most one question in a reply, at the end, after the answer.
[grill.md](grill.md) says when and what to ask.

1. The heading is the question, led by ❓.
2. A blockquote gives the context a newcomer needs to answer.
3. Letter the choices `A.  **Name**`, with two spaces after the period.
   Their details are bullets, indented four spaces: the one exception to
   numbered lists.
4. Mark the best choice ***⭐ (recommended)***.
5. No tables inside a question. A yes/no question may skip the choices.

## Example

```markdown
❌ The backup failed. The disk is full: 0 GB free of 500 GB.

1. Last good backup: 3 May, 9:10 PM
2. Space needed: 12 GB

### ❓ Delete the backups older than 90 days?

> There are 14 of them, 80 GB in all. They cannot be restored after.
```
