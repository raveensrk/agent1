# Install and uninstall

Install registers the clone with every harness installed on the machine;
uninstall reverses it. Both are dry runs by default and print the plan; an
apply flag writes it, and a check flag exits 1 when the harnesses drifted from
the repo.

## What install does

First the harness config this repo owns, for each harness whose home folder
exists:

- **Instruction files.** The global instruction file is copied to Claude
  Code's `CLAUDE.md` and to pi's and Codex's `AGENTS.md`; the machine-wide one
  to `AGENTS.md` in the home folder. Both pull in one shared Startup reading
  section through an include line, so it is written once. Private rules are
  not copied: these files link to the private repo's `AGENTS.md`.
- **Settings.** Claude Code's and pi's settings sources are merged key by key
  into the live files: a dict merges per key, a list gains the items it lacks,
  anything else is replaced, and keys the harness writes stay. A list item
  that still names a retired path (the old dotfiles config folder) is dropped.
- **Plugin manifests and theme.** The manifests that make `~/.agents/skills` a
  Claude plugin are copied and registered; pi's footer theme is copied.
- **playwright-cli.** Its global config is copied to `~/.playwright`. It loads a
  script from the clone that draws each action in a visible browser window, and
  writes failed downloads to the page's console.
- **Builds.** A Go or Rust tool is built into `~/.local/bin` when its source is
  newer than the binary.

Then, for each harness, in order:

- **pi.** Skipped when pi's home folder is missing, or the repo has no `pi` key.
  Otherwise the clone's path, written with `~`, is added to `packages` in pi's
  settings if no entry already resolves to it.
- **Claude Code.** Skipped when Claude's home folder is missing, or the repo has
  no marketplace manifest. Otherwise the marketplace is added (or re-added when
  it points elsewhere) with the Claude CLI, and each plugin is installed at user
  scope, or enabled if installed but off. State is read from Claude's plugin
  files, so a dry run and the check need no CLI.
- **Codex.** Skipped when Codex has no home folder. Otherwise the repo's hooks
  are merged into Codex's own, and the repo is added as a Codex marketplace with
  its skills as one plugin. Codex loads its own copy of the skills, so the
  installer adds the plugin again whenever that copy differs from the clone.

Then each skill the repo lists from another GitHub repo is copied at its pinned
commit into `~/.agents/skills` and `~/.claude/skills`, with a marker file that
holds the commit. A copy at that commit is left as it is, a copy at an older
pin is updated, and a skill of the same name with no marker is someone else's
and is never touched. Uninstall moves only the marked copies to the Trash.

Then links that the older symlink installer made into this repo, from the
harnesses' skill and command folders, are moved to the Trash. Last, pi's
timeout label patch runs.

Uninstall unregisters the plugins, then moves each copied file to the Trash
when it still matches its source; an edited copy stays and is reported. Merged
settings keys and built tools stay.

## Rules it keeps

- Idempotent: a second run changes nothing.
- Touches only the keys this repo owns; every other key, including what a
  harness writes at runtime, is left alone.
- Never writes through a settings file that is still a symlink. Such a file
  is a conflict, and install exits 1.
- A `git pull` in the clone updates every harness at its next start.
- After an apply that changed something it says to restart pi and Claude Code.

## Shared with other repos

The mechanics are one library that every repo shipping skills calls from its own
small install entry point, passing its repo path and arguments. Uninstall is the
same call with an uninstall flag.

## What install does not do

It does not set the global git hooks path ([Git hooks](05_git_hooks.md)), and it
does not add the rules import to a project's instruction file. Both are one-time
steps in the [manual](../manual/01_install.md).

______________________________________________________________________

[Previous: The plugin and the pi package](06_plugin_and_pi_package.md) · [Next: Publishing](08_publishing.md)
