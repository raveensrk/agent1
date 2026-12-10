---
last_reviewed: 2026-12-10
---

# macOS

- I use ghostty

- iTerm2: to open a tab that runs a command, create a plain tab, then `write text "cd DIR && cmd"`. `create tab with default profile command "..."` skips the login shell, so PATH misses `/opt/homebrew/bin` and the tab dies. While pi is open, address the bash window by `id`, never `current window`: `current window` is the pi TUI and the text becomes a user message. Do not `write text` into a tab that is waiting at a password prompt, and never redirect that prompt's stderr; the tab looks hung and the first characters are eaten as the answer.

- `zcat` fails on `.gz` files (BSD `zcat` expects `.Z`). Use `gunzip -c` or `gzip -dc`.

- BSD `sed` fails with `parentheses not balanced` when `|` is both the delimiter and an alternation (`s|(a|b)|x|`). Use another delimiter, for example `#`.

- BSD `cat` has no `-A`. Use `cat -v -e`, or `sed -n l` to show line ends and tabs.
  The guard refuses `cat -A` and prints both forms.

- `pgrep` on macOS has no `-c`. Count with `pgrep ... | wc -l`.

- Plain `stat` is GNU `stat` here: Homebrew's comes first on `PATH`, so the BSD
  form `stat -f %z FILE` prints filesystem info and errors, not a size. For a
  file size use `wc -c < FILE`, or call `/usr/bin/stat -f %z FILE`.

- `defaults write` cannot take a preference key containing spaces or parentheses, which is every pbs.plist service entry. Use `/usr/libexec/PlistBuddy` for those.

- A screenshot path under `/var/folders/.../TemporaryItems/NSIRD_screencaptureui_*` is deleted within minutes. Copy it into `~/tmp` before referring to it.

- Dock: when the user asks to add, remove or list Dock items, use `dockutil`
  (for example `dockutil --remove Sync2`), not hand edits to
  `com.apple.dock.plist`. It is in `~/dot/packages/macos.sh`.

- A hung process names its own wait: `sample <pid> 2` prints its stack. When
  that is a prompt nobody can answer, bound the run instead.

## Apps from `~/repos`

Every app a project in `~/repos` builds and installs goes in a category
folder under `~/Applications/My_Apps`, its installer's default, and the
installer takes a path to install elsewhere. Not `~/Applications` itself and not `/Applications`.

- `~/Applications/My_Apps/Journals`: ai journal, arcadia, diet tracker, elimination
  tracker, Library ImGui, medicine tracker, My Journal, symptoms tracker.
- `~/Applications/My_Apps/Tools`: bookmark2, DrGraph, find_link, sync2, task-router-2.
- `~/Applications/My_Apps/Media_Editor`: Tatami.
- `~/Applications/My_Apps/Others`: every other app.

One exception: Felis goes in `~/Applications/MosaixDesign_Apps/Felis`.
This covers the installer and any code that launches or looks up the app by
its path.

An app repo's installer builds and installs its apps, with no tests, from
any clean copy of the repo, and prints one `installed: PATH` line per app it
installed. The installer is `install.sh` or `install.py` at the repo's top
folder, with its exec bit, never both. It does a dry run unless given
`--apply`: it prints what it would install and writes nothing.
[installer_apply.py](../../harness/checks/installer_apply.py) checks that it
handles `--apply`. An installer that saves its own repo's path in config
carries the line `# install-in-place`, so it runs in the repo, not a copy.
No git hook builds or installs ([git.md](git.md): Git hooks lint only).
`~/dot/script/install_all_my_apps_from_repos.sh` runs every app repo's
installer whose last commit changed since its last install; a running app is
quit and reopened.

No installer touches the Dock: no pinning, no repointing, no `killall Dock`,
and on Linux no GNOME favourites. The user pins an app by hand if they want it
there.

[app_install_dir.py](../../harness/checks/app_install_dir.py) decides the folder and
the Dock half. What it cannot see: an install replaces the bundle at its own
path - rsync over it in place, or build beside it and swap the new one in after
deleting the old one. It never moves the old bundle somewhere else first, such
as the Trash, because macOS follows a moved app: anything that holds the
bundle's path (a pinned tile, an alias, Open With) then follows the old copy.
