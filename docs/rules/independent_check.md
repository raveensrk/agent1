---
last_reviewed: 2026-12-02
---

# Independent check for saved data

Adds to [Parallel sessions](parallel_sessions.md), section Briefing an
agent.

## The rule

Work by a subagent that changes saved data is accepted only after a check
the subagent did not write. The parent writes that check itself, before it
reads the subagent's report, and runs it on a copy of real data, never on
the real file.

1. The check compares the file from before with the file after, record by
   record: the same records, the same fields, and every link still pointing
   at the same record.
2. The subagent's own tests do not count as this check. One mind can make
   the same mistake in the code and in its tests.
3. The check prints counts and field names only, never a field's text.
4. A failed check goes back to the subagent with the failing line. The
   parent does not patch the data by hand.
5. The real file changes only after the user says yes, and the same check
   then runs again on the real file against its backup.

On 02 Dec 2026 three subagents changed the ids in three data files, in
parallel. Each reported "all pass". A separate checker, written by the
parent alone, upgraded copies of the real files and compared 579 records
old against new; it also showed that one tracker's own `check` error came
from the copy missing a folder, not from the upgrade.

## In plain words

A helper that writes both the code and its tests marks its own exam. This
rule adds a second marker with a separate answer key, and lets that second
marker try the change on a copy first.

## An example

The task: change every dose record's id in `data.rec` from a number to
8 random letters. A subagent builds it.

What the subagent reports:

```text
67 tests passed. Migration done. All checks pass.
```

What the parent does next, without trusting that line:

1. Copies the real file. The real one is not touched.

   ```sh
   cp ~/data/pillbox/data.rec ~/tmp/check/before.rec
   cp ~/tmp/check/before.rec ~/tmp/check/data.rec
   ```

2. Runs the subagent's upgrade on the copy.

   ```sh
   pillbox --file ~/tmp/check/data.rec migrate
   ```

3. Runs its own checker, old file against new.

   ```sh
   verify_migration.py ~/tmp/check/before.rec ~/tmp/check/data.rec
   ```

A good result:

```text
pass  same record types and counts  Med 2, Take 34
pass  every field kept, apart from ids and links  97 fields same
      link Take.Med -> Med: 34 rewritten
pass  new ids unique in the whole file  46 ids, 0 repeats
pass  recfix --check passes on the new file
```

A bad result, the kind the subagent's own tests can miss:

```text
pass  same record types and counts  Med 2, Take 34
FAIL  every field kept, apart from ids and links
      Take #12: field Med changed and is not a link to a record
```

Here one dose now points at no medicine. The record count is right and the
subagent's tests pass, because they were written with the same blind spot.
The parent sends that one failing line back to the subagent, and nothing
reaches the real file.

## What it costs

1. One small checking script per data change, written by the parent.
2. One extra run on a copy of the real data.

## What it does not cover

1. Changes that touch no saved data: code, docs, help text.
2. Checks on the meaning of the data. It proves nothing was lost or
   rewired, not that the new format is a good one.
