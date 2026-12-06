# Definition of done

The redesign is done when every box for the app's kind is ticked.

## Every kind

- [ ] The UI matches the approved mockups.
- [ ] Every state is designed: empty, loading, error.
- [ ] Every screen or output uses the shared grid, spacing scale and
  components, with no hardcoded spacing or color values in the code.
- [ ] Every workflow works on macOS and Linux, with the keyboard alone.
- [ ] Help works inside the app, offline, and covers every feature.
- [ ] `docs/interface-contract.md` matches the final code, and the contract
  tests pass.
- [ ] Every new library is listed with a one-line reason.
- [ ] `docs/` holds the design brief, the final mockups, the interface
  contract and a short design system note: tokens, grid, components,
  terminology, and the Laws of UX applied.

## GUI

- [ ] All 8 themes are implemented.
- [ ] Every interactive element has all its states, with no visual glitches.
- [ ] Animations match `docs/motion-spec.md`, run smoothly on both
  platforms, never block input, and respect reduce motion and the in-app
  setting.
- [ ] Layouts are comfortable and meet the minimum control sizes.
- [ ] Multiple windows and tabs work fully, moving tabs and restoring
  sessions included.
- [ ] Works on Wayland and X11.
- [ ] The automated keyboard tests pass and the keyboard checklist is
  complete. `docs/` holds the keyboard map, checklist and motion spec.
- [ ] Text stays readable and the layout holds at the largest font size and
  at 200% scaling.

## TUI

- [ ] The one dark look is implemented, with 256 and 16 color fallbacks and
  `NO_COLOR`.
- [ ] The layout holds from 80x24 up, and through resizing.
- [ ] Motion matches `docs/motion-spec.md`, never blocks a key, and the
  setting turns it off.
- [ ] The key sheet lists every key. The automated key tests pass.
  `docs/` holds the keyboard map and motion spec.
- [ ] Two instances on the same data stay correct.

## CLI

- [ ] Verbs, options, exit codes and machine output are unchanged, or each
  change is listed and approved.
- [ ] Output is plain when piped and under `NO_COLOR`.
- [ ] Every verb has `--help` with an example. Every error says what to try.
