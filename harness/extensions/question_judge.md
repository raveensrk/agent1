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
