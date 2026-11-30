---
name: redesign-ui
metadata:
  scope: global
description: Redesign an app's UI from scratch - a desktop GUI, a terminal TUI or a CLI's output - in four gated phases - discovery interview and design brief, SVG mockup review loop, frontend-backend contract, then frontend, backend and verification - with the Laws of UX, keyboard-only use and built-in help, on macOS and Linux. Requirements differ by kind. GUI gets 8 themes, windows and tabs; TUI gets one dark look on the cell grid; CLI gets output, help and errors. Improves itself from user feedback, after a yes. Use when the user says redesign the GUI, TUI, CLI or UI, give this app a new design, make this a proper GUI app, or runs /redesign-ui. Interviews first; writes no UI code until the mockups and the contract are approved.
argument-hint: "[phase: discovery | mockups | contract | frontend | backend | verify]"
---

# Redesign a UI

Redesign the app's UI from scratch. Keep nothing of the current layout or
visual style. Full creative freedom, within
[references/requirements.md](references/requirements.md). The result looks
modern, feels polished and comfortable, and comes alive with smooth
animations. Consistency and alignment come first.

## Kind

Before anything else, read the code and name the app's kind. It picks the
requirements file and shapes every phase:

| Kind | What it is                | Requirements                        |
| ---- | ------------------------- | ----------------------------------- |
| GUI  | Desktop app with windows  | [GUI](references/requirements-gui.md) |
| TUI  | Full-screen terminal app  | [TUI](references/requirements-tui.md) |
| CLI  | Commands that print, exit | [CLI](references/requirements-cli.md) |

An app with more than one kind: ask which part to redesign. Say the kind in
the first reply. Where a step below names windows, themes, font scaling or
menus, it applies to a GUI; for a TUI or CLI follow that kind's file
instead.

## Gates

Four approvals. Never pass one without the user's explicit yes:

1. The design brief, `docs/design-brief.md`.
2. The mockups: the user says they are satisfied.
3. The interface contract, `docs/interface-contract.md`.
4. The finished frontend, before the stub layer is replaced.

## Resume

The work spans many sessions. Find the phase before doing anything:

1. An argument such as `/redesign-ui mockups` names the phase.
2. Otherwise read `docs/` in the target repo and the git log of the redesign
   branch. The furthest approved deliverable sets the phase:

| Found                                 | Phase               |
| ------------------------------------- | ------------------- |
| Nothing                               | 1, discovery        |
| `docs/design-brief.md`, approved      | 2, mockups          |
| Mockups approved                      | 3, step 1, contract |
| `docs/interface-contract.md` approved | 3, step 2, frontend |
| Frontend approved                     | 3, step 3, backend  |
| Contract tests pass on the real one   | 3, step 4, verify   |

When an approval is not on record, ask; never assume one.

## Ground rules

1. Stack: keep the app's language, UI framework and main libraries. Add
   libraries on top when they help (theming, icons, layout, tabs). Never
   switch framework alone: when another one would be clearly better, give
   the benefits, migration cost and risks, and ask.
2. The stack runs on macOS and Linux. When it cannot meet a requirement on
   one of them, say so before working around it.
3. Work on a new branch. Commit at the end of each phase.
4. Existing user settings and data keep working, or migrate automatically.
5. When the repo follows agent1's requirements, read
   [agent1.md](../../docs/rules/agent1.md) sections GUI, Window and Component
   too (CLI for a CLI). Where they and this skill disagree, ask which wins.
6. Talk plainly. Explain a term the first time it is used, and never ask
   the user to choose between options they have not had explained.

## Laws of UX

Before designing anything, read https://lawsofux.com/ in full: the main page
and every law's page it links to. Apply the laws to every design decision.
Name the laws behind the main decisions in the brief and in every mockup
round.

## Phase 1: Discovery

Interview before designing anything.

1. Read the codebase: what the app does, its current UI, its stack, what the
   backend can do.
2. Ask a few questions at a time (Claude Code: `AskUserQuestion`), about:
    1. Who uses it.
    2. The main tasks and workflows.
    3. Pain points with the current UI.
    4. How people would use multiple windows and tabs.
    5. Designs they like or dislike, and apps they find modern.
3. Challenge assumptions. Point out contradictions.
4. When the user asks to see something first, draw 2 or 3 rough concept
   sketches of the main screen before the brief. They feed the interview;
   they are not the gated mockups.
5. Write a short brief to `docs/design-brief.md`: kind, goals, users, key
   screens, window and tab model, constraints, stack decisions, guiding Laws
   of UX.
6. Gate 1. Commit.

## Phase 2: SVG mockup review loop

1. Mockups go in `docs/mockups/`, one SVG per screen or state, named like
   `01-main-window-dark.svg`. Version them (`-v2`, `-v3`); never overwrite.
   Mockups and their generators are kept in git, so a later session can
   build from them. Ignore only generated caches.
2. Show every mockup on one page, `docs/mockups/index.html`, newest round
   first, and open it for the user. Each mockup has a caption, and a legend
   for every symbol and mark it uses.
3. Start with 2 or 3 clearly different directions for the main screen. Let
   the user pick one before going into detail.
4. Themes:
    1. GUI: draw detailed screens in one dark and one light theme only. Add
       one theme preview sheet showing all 8 themes, with the 5 proposed
       themes marked for approval.
    2. TUI: dark only, on the cell grid. No theme sheet.
    3. CLI: before and after transcripts, per
       [requirements-cli.md](references/requirements-cli.md).
5. Draw on the same layout grid and spacing scale as the final app.
6. The mockups also show:
    1. The visible keyboard focus state.
    2. The in-app help screen.
    3. Every view or tab, and each overlay.
    4. GUI: a window with several tabs open, and two windows side by side.
       TUI: two instances side by side, and the smallest size, 80x24.
    5. GUI: one screen on macOS and on Linux, so window controls, menu bar
       and shortcut labels differ visibly.
7. Write `docs/keyboard-map.md`: per screen, the tab order, focus groups and
   shortcuts, in macOS and Linux versions.
8. Write `docs/motion-spec.md`: every animation, with what moves, trigger,
   duration and easing. Key animations also get a before/after frame
   sequence in the mockups.
9. Each round:
    1. Show the mockups.
    2. Say what changed and why, with the Laws of UX behind it.
    3. Check alignment and component use across every screen. Name each
       intentional exception.
    4. Ask for specific feedback: layout, hierarchy, comfort, modern look,
       color, typography, animation, keyboard flow.
10. Iterate until the user says they are satisfied. Gate 2. Commit.

## Phase 3: Implementation

### Step 1: Contract

Before any UI code:

1. List everything the backend can do: functions, data models, events,
   errors, long-running operations.
2. Map each approved screen to the calls and data it needs.
3. Include what multiple windows and tabs need: shared state between
   windows, concurrent requests, saving and restoring sessions.
4. Write `docs/interface-contract.md`. Per call: name, inputs, outputs, error
   cases, sync or async, progress and cancel behavior where relevant.
5. Mark each call *existing*, *changed* or *new*. Flag every changed or new
   call that looks risky or expensive.
6. Gate 3. Commit.

### Step 2: Frontend first

1. Build the design tokens, motion tokens included, and the shared
   components with their animations built in. Build every screen only from
   those.
2. Build the window and tab system next; every screen lives inside it.
3. Build the full UI to the approved mockups and keyboard map: all themes,
   font scaling, multiple windows and tabs, the help system.
4. The UI talks to the backend only through the contract. No calls into
   backend internals.
5. Implement the contract as a stub layer returning realistic data,
   including errors, empty results and slow responses, so every UI state
   can be tested.
6. When the UI needs something the contract lacks, stop and propose a
   contract change. Never work around it.
7. Gate 4: show the finished frontend. Commit.

### Step 3: Backend second

1. Implement or adapt the backend to fulfill the contract exactly.
2. Write contract tests that run the same checks against the stub and the
   real backend.
3. Replace the stubs once the tests pass. Commit.

### Step 4: Verify

01. Write automated UI tests that drive every workflow with simulated key
    presses only, wherever the framework allows.
02. What cannot be automated goes in `docs/keyboard-checklist.md`, one entry
    per workflow. Run through it.
03. Run tests and checklist on macOS and Linux.
04. Test windows and tabs: many tabs, moving tabs between windows, closing
    with unsaved work, restoring after restart.
05. Check the layout at the largest font size and at 200% OS scaling.
06. Check animations on both platforms: no dropped frames, never blocking
    input, matching `docs/motion-spec.md`, reduced when reduce motion is on.
07. Consistency and polish pass: compare all screens side by side. Fix
    misaligned elements, off-scale spacing, duplicate component variants,
    missing interaction states, crowded areas, inconsistent labels and terms.
08. Keep existing functionality. List anything removed or changed.
09. Confirm existing settings and data load or migrate, and no stub code is
    left in the production path.
10. Tick every item in [references/done.md](references/done.md). Commit.

## Improve this skill

When: each time the user gives feedback as the work goes on. Afterwards,
carry on with the task.

Signals: feedback that is a rule for every redesign of its kind. Feedback
about this app only is no signal; it goes in that app's
`docs/design-brief.md`. One suggestion per rule.

Every suggestion takes these steps:

1. Show what went wrong, the evidence from this run, and the exact edit as a
   diff: which file, what changes.
2. Ask with the question tool. Change nothing without a yes.
3. On a yes, make the edit and commit it in this skill's repo. No push.
4. Change or replace a line before adding one. Never record a one-off
   preference as a rule.

Where it goes: the file for the rule's kind. Only a rule true for GUI, TUI
and CLI goes in the shared file or here.

## Rules

1. Write no UI code before gates 2 and 3.
2. Every requirement in
   [references/requirements.md](references/requirements.md) applies to the
   mockups and the code alike.
3. Spacing, sizes, colors and motion come only from tokens.
4. Report a failed test or skipped check as it is; never call a phase done
   with one open.
