---
name: screen-pilot
metadata:
  scope: global
description: Drive the Mac's screen from the terminal with the pilot CLI - windows, menus, clicks, drags, keys, shapes on a canvas - and the iPhone Simulator and Android emulator too, with no hand on the mouse. Finds things through accessibility, checks each step by reading the result back as text, and takes one screenshot at the end. Use when the user asks to operate, drive, click through or automate an app on screen, draw in Freeform, tap or pinch in a simulator, or runs /screen-pilot. For web pages, use browser-pilot. `/screen-pilot calibrate` draws a test diagram in Freeform, has a judge score it and learns from the result.
argument-hint: "[calibrate | what to do on screen]"
---

# Screen pilot

Operate apps on the user's Mac, the iPhone Simulator and the Android
emulator with [pilot](tool/README.md). Accuracy comes first, then speed.

Usage of every command is in `pilot help`; read it once per session. If
`pilot -h` fails, build it: `swift build -c release --package-path tool`
in this folder, and run `tool/.build/release/pilot`.

## 1. Rules

1. **Observe before acting.** Complete the full workspace survey in
   section 2 before any task action, including `place` or `grid`.
   Keep the target app in front, on the display that does not hold the
   terminal. After the survey, use `pilot place APP` (a
   simulator or emulator window: `pilot place APP --keep-size`; several
   apps side by side: `pilot grid PRESET APP...`). Never
   work in a hidden or covered window. `pilot run` refuses a steps file
   that touches the screen before a `place`.
2. **Ask before** anything that sends, deletes, pays or signs in. `pilot
   type` refuses a password field; `--allow-secure` only after a yes.
3. **Only what was asked.** Do not open, read or change anything on the
   Mac that the task does not need.
4. **Nothing is done until it is read back.** A step you could not check
   is reported as not checked, never as done. For a split on the current
   screen, use `pilot grid halves Rex Preview --screen main` (left app
   first), not two `place` calls. Exit full screen first if necessary.
   If a grid fails, do not report a split. Read back both windows and
   verify that their edges meet, with no gap or overlap.

5. **The user can always stop you.** `pilot` shows every action in yellow,
   and `pilot help` (stopping) says how it pauses and stops.
    - After Esc twice every command refuses. Stop the whole job, tell the
      user what is done and what is half done, and ask. Run `pilot resume`
      only after their yes, never on your own.
    - When a command says that the user took the mouse, or that another app
      is in front, look again (`pilot windows`, `pilot tree`) before you
      repeat it.
    - Never work around a stop with another tool.

## 2. Before a run

1. Read [learned.md](learned.md): what past runs found out about each
   app.
2. Survey the whole workspace before touching the target. Run
   `pilot screens`, `pilot windows` and `pilot spaces`: together they list
   every display, each window on screen, and every macOS desktop (Space),
   hidden and full-screen ones too. Take no picture for the survey; it
   would show private content. Do not move, open, close or edit task
   windows while surveying. Only if `pilot spaces` fails, look in Mission
   Control and restore the original Space afterward; if that fails too,
   stop and report what is missing before taking any task action.
3. Record the starting layout: active display and Space, front app,
   target window and other window positions. Inspect only layout and
   relevant controls; do not read or save unrelated private content.
4. Now place the target if needed, then read `pilot tree APP` before
   acting. Size windows to fill the usable screen when needed; never
   enter macOS full-screen mode. For an unfamiliar app, use `pilot
   menu APP --list` or `pilot inspect --el ...` on the target controls.
5. Recheck the target after any focus, window or Space change and before
   using coordinates. Repeat the survey if the layout changed unexpectedly.

## 3. Choosing how to act

Take the first that works; each is more exact than the next.

1. A menu item: `pilot menu APP "A>B>C"`. A key: `pilot key cmd+a`.
2. An element's own action or value: `pilot act`, `pilot set`. No mouse.
3. A click on an element: `pilot click --el QUERY --app APP`.
4. A click or drag at a point, taken from a frame `pilot tree` printed.
5. A point read off a screenshot: last resort. `pilot shot` saves one
   pixel per screen point, so the picture's position is the click's.

Simulators: Android goes through `pilot android` (adb); its screen reads
as text with `pilot android tree`. iOS: `pilot ios` taps, swipes and
zooms in device points; the app inside is not readable as elements, so
check it with `pilot ios shot` and `pilot pixel`.

## 4. Running

1. Batch each approved sequence with `pilot run FILE`, or a short one with
   `pilot run -` and the lines on standard input. It checks every line
   before the first one runs. After a failure, go on with `--from LINE`.
   Keep steps files under `~/tmp`. Stop at approval boundaries. For
   repeats and choices, call `pilot` from a Bash script and end it when a
   command fails (`|| exit 1`). `--json` gives answers a script can read.
2. For repeated operations, validate the first instance, then reuse
   its sequence with different inputs. Read back every result.
   See [form parameters and page captures](tool/README.md).
3. Record verified checkpoints. After interruption, confirm the
   active app, page and last completed operation before resuming.
   Never repeat a successful creation or submission.
4. Put a check after each step that changes something: the frame from
   `pilot set` (it fails by itself when the result differs), `pilot wait
   --el`, `pilot pixel X Y --expect RRGGBB`.
5. Wait for a condition (`pilot wait --el`, `--pixel`), not a fixed
   time.
6. When a step fails, read its message, look with `pilot tree`, fix the
   file, and run again from a clean state. Do not patch by hand-clicking.
7. End with one `pilot shot` and look at it. The workspace survey is
   separate. Take a mid-run screenshot only where nothing can be read back.
8. Close every app, simulator and emulator the run opened, unless the
   user wants it left open. Then run `pilot done`: the yellow edge goes.

## 5. Calibrate

`/screen-pilot calibrate` measures the skill and teaches it.

1. Pick one diagram at random from [diagrams.md](diagrams.md):
   `shuf -n 1` over its headings.
2. `pilot place Freeform`, then a new board (`File>New Board`). Note the
   board's title.
3. Lay the parts out yourself, write the steps file, run it. Record the
   seconds `pilot run` prints. A failed run is fixed and rerun on the
   same board before judging; its time counts.
4. `pilot shot --rect ... --out ~/tmp/pilot/calibrate_N.png`, cropped to
   the drawing.
5. **Judge.** Start a fresh subagent that has not seen this run. Give it
   only the screenshot, the diagram's name and part list, and this
   rubric. If the harness has no subagent, say so and stop: never score
   your own drawing.

    | Point       | 2                        | 1             | 0            |
    | ----------- | ------------------------ | ------------- | ------------ |
    | Recognised  | at a glance              | with the name | not          |
    | Parts       | all there                | one missing   | more missing |
    | Placement   | all where expected       | one off       | more off     |
    | Proportions | natural                  | one odd       | distorted    |
    | Clean       | no strays, colours right | one flaw      | more flaws   |

   It returns a score out of 10 and one line per fault.
6. Above 8 passes. Otherwise write each fault's lesson to `learned.md`,
   change the layout or the steps, and try again on a new board. Three
   tries at most.
7. Append one line per try to [calibrate.jsonl](calibrate.jsonl):
   `{"date", "diagram", "try", "score", "seconds", "steps", "faults"}`.
8. Keep the best board. Delete the other boards this run made, and only
   those: check each title against the ones noted in step 2.
9. Report: diagram, score and seconds per try, what was learned.

### Gemini Live (opt-in)

[gemini/](gemini/) holds `gemini_live`, which streams a window to the
Gemini Live API and answers questions about it, and `calibrate`, which
measures its aim in Freeform and draws a house with it. Both need
`GEMINI_API_KEY` and send the screen to Google: run them only after the
user says yes for that run, with `-w APP`. A Gemini answer is advice,
never a read-back (rule 4). `./gemini/calibrate --help` has the steps.

## 6. Learned data

`learned.md` and `calibrate.jsonl` are written during a run without
asking. They are in a public repo:

1. One dated line per fact, under the app's heading. A fact is something
   a later run can use: how an element is named, what must be selected
   first, a wait that was needed, a timing that worked.
2. Nothing from the user's machine or life: no window or board title, no
   file name, no person, no text read off the screen.
3. Correct or delete a line that turned out wrong; do not add a second
   one that disagrees.
4. Commit both files when the run ends; never push.

## 7. Improve this skill

When: after every run and every calibrate try, before the final reply.
Judge this skill and the tool, not the task.

Signals, from this run only:

1. A read-back that did not match, or a step that had to be retried.
2. A fault the judge named.
3. A correction from the user, or something the user could not see.
4. A step that needed a screenshot because nothing could be read back.
5. A pilot command that was missing, or an answer from it that was not
   exact.

A fact about one app goes straight into `learned.md` (section 6). A
change to this file or to the tool's code is a suggestion: it follows
[skill_improvement.md](../../docs/rules/skill_improvement.md) - show the
diff, ask, change nothing without a yes. One suggestion a run.

Where it goes: app facts in `learned.md`; rules here; behaviour every
app shares in [tool/](tool/README.md), with a test.
