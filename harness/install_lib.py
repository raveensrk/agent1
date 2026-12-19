"""Register a repo with every agent harness, without symlinks.

A repo that ships skills, prompts, commands or hooks is loaded in place, from
its checkout, through each harness's own load path:

  pi      ~/.pi/agent/settings.json `packages` lists the repo; its package.json
          `pi` key declares the skills, prompts and extensions.
  claude  `claude plugin marketplace add REPO` registers the repo's
          .claude-plugin marketplace as a directory source, and
          `claude plugin install` enables its plugins at user scope. Claude
          reads a directory plugin live from the checkout (`claude plugin
          list --json` shows readFromFolder); an edit loads at the next
          session start or /reload-plugins, with no update step. Install also
          copies the plugin root, minus .git, to
          ~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/. That
          copy is not what loads and goes stale: only a version bump plus
          `claude plugin update` writes a new one. It still costs disk, so
          keep a plugin root small (~/repos/notes roots its plugin at
          ./.agents). Measured with claude 2.1.293 and 2.1.294, 2026-10-09.
          Needs the claude CLI on PATH (or CLAUDE_BIN); the state is read from
          ~/.claude/plugins/*.json, so a dry run and --check need no CLI.
  codex   config/codex/hooks.json, when the repo has one, is merged into
          ~/.codex/hooks.json with ${REPO} replaced by the checkout path. An
          entry is ours when a command names the checkout; every other entry
          is kept. Codex asks once to trust a new or changed hook.
          A repo with .agents/plugins/marketplace.json is also added as a
          Codex marketplace (`codex plugin marketplace add REPO`, `codex
          plugin add`). Codex loads a plugin only from its own copy in
          ~/.codex/plugins/cache/<marketplace>/<plugin>/<version>/, so the
          plugin is added again whenever that copy differs from the checkout,
          and --check reports a stale copy as drift. Measured with codex-cli
          0.173.0, 2026-12-09.

A repo may also name skills that live in someone else's GitHub repo (`skills=`
in `main`). Each is copied, at one pinned commit, into ~/.agents/skills/NAME
(pi, Codex and the rest) and ~/.claude/skills/NAME (Claude Code): real files,
never a link. A marker file beside the copy holds the commit, so a new pin
updates it and uninstall removes only our own copies. A skill of the same name
that carries no marker is someone else's and is left alone.

A harness whose home directory is missing is skipped. `git pull` in the repo
updates every harness on its next start.

Only the keys this repo owns are touched; every other key in a settings file,
including what the harness writes at runtime, is left alone. A settings file
that is still a symlink is never written through - it belongs to the dotfiles
installer.

Older installers linked skills and commands into the harness directories.
Those links, when they point into the repo, are moved to the Trash.

Usage from a repo's install.py:

    sys.path.insert(0, os.path.expanduser("~/repos/agent1/harness"))
    import install_lib
    sys.exit(install_lib.main(REPO, sys.argv[1:]))
"""
from __future__ import annotations

import argparse
import filecmp
import json
import re
import os
import shutil
import subprocess
import sys
import time
import tomllib
import urllib.request

HOME = os.path.expanduser("~")
TRASH = os.path.join(HOME, ".Trash")

PI_HOME = os.path.join(HOME, ".pi")
PI_SETTINGS = os.path.join(HOME, ".pi", "agent", "settings.json")
CLAUDE_HOME = os.path.join(HOME, ".claude")
CLAUDE_SETTINGS = os.path.join(HOME, ".claude", "settings.json")
CLAUDE_KNOWN = os.path.join(HOME, ".claude", "plugins", "known_marketplaces.json")
CLAUDE_INSTALLED = os.path.join(HOME, ".claude", "plugins", "installed_plugins.json")
CLAUDE_INSTALL = "curl -fsSL --max-time 60 https://claude.ai/install.sh | bash"
CODEX_HOME = os.path.join(HOME, ".codex")
CODEX_HOOKS = os.path.join(CODEX_HOME, "hooks.json")
CODEX_CONFIG = os.path.join(CODEX_HOME, "config.toml")
CODEX_CACHE = os.path.join(CODEX_HOME, "plugins", "cache")
BUILD_CACHE = os.path.join(HOME, ".cache", "agent1", "build")

# Where a skill from another repo is copied: (skills folder, harness home).
SKILL_DIRS = [("~/.agents/skills", "~/.agents"), ("~/.claude/skills", "~/.claude")]
SKILL_MARKER = ".installed_by_install_lib"
RAW = "https://raw.githubusercontent.com/%s/%s/%s/%s"

# Directories older installers filled with links back into a repo.
LEGACY_DIRS = [
    "~/.agents/skills",
    "~/.claude/skills",
    "~/.claude/commands",
    "~/.codex/skills",
    "~/.pi/agent/prompts",
    "~/.pi/agent/extensions",
]


def tilde(path: str) -> str:
    """~/repos/agent1 for /Users/me/repos/agent1; Pi settings use this form."""
    return "~" + path[len(HOME):] if path.startswith(HOME + os.sep) else path


def load(path: str) -> dict:
    try:
        with open(path) as handle:
            return json.load(handle)
    except FileNotFoundError:
        return {}


def save(path: str, data: dict) -> None:
    """Write DATA as JSON, atomically, keeping the old file's mode (~/.claude.json is 0600)."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    mode = os.stat(path).st_mode & 0o777 if os.path.exists(path) else 0o644
    tmp = path + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(fd, "w") as handle:
        json.dump(data, handle, indent=2)
        handle.write("\n")
    os.chmod(tmp, mode)
    os.replace(tmp, path)


class Run:
    """Collects actions, prints them, and writes only when applying."""

    def __init__(self, apply: bool):
        self.apply, self.changes, self.conflicts = apply, 0, 0

    def say(self, action: str, path: str, note: str = "") -> None:
        print("%-9s %s%s" % (action, tilde(path), "  " + note if note else ""))

    def write(self, path: str, data: dict, note: str) -> None:
        # Never write through a symlinked settings file: it points somewhere else.
        if os.path.islink(path):
            self.conflicts += 1
            return self.say("conflict", path,
                            "symlink; replace it with a real file, then rerun")
        self.changes += 1
        self.say("update", path, note)
        if self.apply:
            save(path, data)

    def claude(self, *args: str) -> None:
        """Run one `claude` CLI command, or name it in a dry run."""
        self.cli("claude", os.environ.get("CLAUDE_BIN") or shutil.which("claude"),
                 "install it, then rerun:\n  " + CLAUDE_INSTALL, args)

    def codex(self, *args: str) -> None:
        """Run one `codex` CLI command, or name it in a dry run."""
        self.cli("codex", os.environ.get("CODEX_BIN") or shutil.which("codex"),
                 "install it, then rerun", args)

    def cli(self, name: str, path: str | None, fix: str, args: tuple) -> None:
        self.changes += 1
        self.say("run", name + " " + " ".join(tilde(a) for a in args))
        if not self.apply:
            return
        if not path:
            self.conflicts += 1
            return self.say("conflict", name, "CLI not on PATH; " + fix)
        done = subprocess.run([path, *args], capture_output=True, text=True)
        if done.returncode:
            self.conflicts += 1
            self.say("error", name + " " + args[1], (done.stderr or done.stdout).strip())

    def trash(self, path: str, note: str) -> None:
        self.changes += 1
        self.say("trash", path, note)
        if not self.apply:
            return
        dest = os.path.join(TRASH, os.path.basename(path))
        if os.path.lexists(dest):
            dest += time.strftime(" %H.%M.%S")
        os.rename(path, dest)


def pi_spec(entry) -> str:
    """A `packages` entry is a source string or an object with `source`."""
    return entry.get("source", "") if isinstance(entry, dict) else entry


def pi(run: Run, repo: str, remove: bool) -> None:
    if not os.path.isdir(PI_HOME):
        return run.say("skip", PI_SETTINGS, "pi not installed")
    if "pi" not in load(os.path.join(repo, "package.json")):
        return run.say("skip", PI_SETTINGS, "repo has no package.json `pi` key")

    settings = load(PI_SETTINGS)
    packages = settings.get("packages", [])
    source = tilde(repo)
    present = [p for p in packages if os.path.expanduser(pi_spec(p)) == repo]

    if remove and present:
        settings["packages"] = [p for p in packages if p not in present]
        return run.write(PI_SETTINGS, settings, "packages -= %s" % source)
    if remove or present:
        return run.say("ok", PI_SETTINGS, "packages: %s" % source)
    settings["packages"] = packages + [source]
    run.write(PI_SETTINGS, settings, "packages += %s" % source)


def claude(run: Run, repo: str, remove: bool) -> None:
    if not os.path.isdir(CLAUDE_HOME):
        return run.say("skip", CLAUDE_HOME, "claude not installed")
    market = load(os.path.join(repo, ".claude-plugin", "marketplace.json"))
    if not market.get("name"):
        return run.say("skip", CLAUDE_HOME, "repo has no .claude-plugin/marketplace.json")

    name = market["name"]
    plugins = ["%s@%s" % (p["name"], name) for p in market.get("plugins", [])]
    known = load(CLAUDE_KNOWN)
    installed = load(CLAUDE_INSTALLED).get("plugins", {})
    enabled = load(CLAUDE_SETTINGS).get("enabledPlugins", {})
    before = run.changes

    if remove:
        for plugin in plugins:
            if plugin in installed:
                run.claude("plugin", "uninstall", plugin, "--scope", "user")
        if name in known:
            run.claude("plugin", "marketplace", "remove", name)
    else:
        if known.get(name, {}).get("source", {}).get("path") != repo:
            run.claude("plugin", "marketplace", "add", repo)
        for plugin in plugins:
            if plugin not in installed:
                run.claude("plugin", "install", plugin, "--scope", "user")
            elif enabled.get(plugin) is not True:
                run.claude("plugin", "enable", plugin, "--scope", "user")

    if run.changes == before:
        run.say("ok", CLAUDE_HOME, "plugins: %s" % ", ".join(plugins))


def ours(entry: dict, repo: str) -> bool:
    """A hooks.json entry that runs a command from REPO."""
    return any(repo in str(hook.get("command", "")) for hook in entry.get("hooks", []))


def codex_hooks(current: dict, wanted: dict, repo: str) -> dict:
    """CURRENT hooks.json with REPO's entries replaced by WANTED's."""
    merged = {k: v for k, v in current.items() if k != "hooks"}
    events = {}
    for event, entries in current.get("hooks", {}).items():
        kept = [e for e in entries if not ours(e, repo)]
        if kept:
            events[event] = kept
    for event, entries in wanted.get("hooks", {}).items():
        events[event] = events.get(event, []) + entries
    merged["hooks"] = events
    return merged


def codex(run: Run, repo: str, remove: bool) -> None:
    if not os.path.isdir(CODEX_HOME):
        return run.say("skip", CODEX_HOME, "codex not installed")
    source = os.path.join(repo, "config", "codex", "hooks.json")
    if not os.path.isfile(source):
        return run.say("skip", CODEX_HOOKS, "repo has no config/codex/hooks.json")
    with open(source) as handle:
        wanted = json.loads(handle.read().replace("${REPO}", repo))
    current = load(CODEX_HOOKS)
    merged = codex_hooks(current, {} if remove else wanted, repo)
    if merged == current or (remove and not current):
        return run.say("ok", CODEX_HOOKS, "hooks from %s" % tilde(repo))
    run.write(CODEX_HOOKS, merged, "%s hooks from %s" % ("-=" if remove else "+=", tilde(repo)))


def versions(run: Run, repo: str) -> None:
    """A conflict when package.json and the plugin manifests name different versions."""
    found = {}
    files = [os.path.join(repo, "package.json")]
    for market, key in ((".claude-plugin/marketplace.json", None),
                        (".agents/plugins/marketplace.json", "path")):
        for entry in load(os.path.join(repo, market)).get("plugins", []):
            source = entry.get("source", "./")
            root = os.path.join(repo, source.get(key, "./") if key else source)
            files += [os.path.join(root, ".claude-plugin", "plugin.json"),
                      os.path.join(root, ".codex-plugin", "plugin.json")]
    for path in files:
        version = load(path).get("version")
        if version:
            found[tilde(os.path.normpath(path))] = version
    if len(set(found.values())) > 1:
        run.conflicts += 1
        run.say("conflict", repo, "versions differ; set one version in every file:\n" +
                "\n".join("  %s  %s" % (v, f) for f, v in sorted(found.items())))


def same_tree(a: str, b: str) -> bool:
    """True when folders A and B hold the same files with the same bytes."""
    def files(root):
        out = {}
        for top, dirs, names in os.walk(root):
            dirs[:] = [d for d in dirs if d != ".git"]
            for n in names:
                path = os.path.join(top, n)
                with open(path, "rb") as handle:
                    out[os.path.relpath(path, root)] = handle.read()
        return out
    return os.path.isdir(a) and os.path.isdir(b) and files(a) == files(b)


def codex_plugin(run: Run, repo: str, remove: bool) -> None:
    if not os.path.isdir(CODEX_HOME):
        return
    market = load(os.path.join(repo, ".agents", "plugins", "marketplace.json"))
    if not market.get("name"):
        return run.say("skip", CODEX_CONFIG, "repo has no .agents/plugins/marketplace.json")

    name = market["name"]
    try:
        with open(CODEX_CONFIG, "rb") as handle:
            config = tomllib.load(handle)
    except FileNotFoundError:
        config = {}
    known = config.get("marketplaces", {}).get(name, {}).get("source") == repo
    enabled = config.get("plugins", {})
    before = run.changes

    plugins = []
    for entry in market.get("plugins", []):
        root = os.path.join(repo, entry.get("source", {}).get("path", "./"))
        meta = load(os.path.join(root, ".codex-plugin", "plugin.json"))
        skills = os.path.join(root, meta.get("skills", "skills"))
        cache = os.path.join(CODEX_CACHE, name, entry["name"], meta.get("version", ""),
                             os.path.relpath(skills, root))
        plugins.append(("%s@%s" % (entry["name"], name), skills, cache))

    if remove:
        for plugin, _skills, _cache in plugins:
            if plugin in enabled:
                run.codex("plugin", "remove", plugin)
        if known:
            run.codex("plugin", "marketplace", "remove", name)
    else:
        if not known:
            run.codex("plugin", "marketplace", "add", repo)
        for plugin, skills, cache in plugins:
            if plugin not in enabled or not same_tree(skills, cache):
                run.codex("plugin", "add", plugin)

    if run.changes == before:
        run.say("ok", CODEX_CONFIG, "plugins: %s" % ", ".join(p for p, _, _ in plugins))


def fetch(url: str) -> bytes:
    with urllib.request.urlopen(url, timeout=60) as reply:
        return reply.read()


def skill(run: Run, spec: dict, remove: bool) -> None:
    """Copy one skill from another GitHub repo, or take our copy away.

    SPEC: name, repo ("owner/name"), commit (full sha), path (folder in that
    repo) and files (names in that folder).
    """
    stamp = "%s@%s\n" % (spec["repo"], spec["commit"])
    for folder, home in SKILL_DIRS:
        dest = os.path.join(HOME, folder[2:], spec["name"])
        if not os.path.isdir(os.path.join(HOME, home[2:])):
            run.say("skip", dest, "%s missing" % home)
            continue
        marker = os.path.join(dest, SKILL_MARKER)
        found = None
        if os.path.isfile(marker):
            with open(marker) as handle:
                found = handle.read()
        if os.path.lexists(dest) and found is None:
            run.say("skip", dest, "not installed by this script; left alone")
            continue
        if remove:
            if found is not None:
                run.trash(dest, "skill from %s" % spec["repo"])
            continue
        if found == stamp:
            run.say("ok", dest, "skill %s" % stamp.strip())
            continue
        run.changes += 1
        run.say("update" if found else "install", dest, "skill %s" % stamp.strip())
        if not run.apply:
            continue
        try:
            files = {name: fetch(RAW % (spec["repo"], spec["commit"], spec["path"], name))
                     for name in spec["files"]}
        except OSError as error:
            run.conflicts += 1
            run.say("error", dest, "fetch failed: %s" % error)
            continue
        os.makedirs(dest, exist_ok=True)
        for name, data in files.items():
            with open(os.path.join(dest, name), "wb") as handle:
                handle.write(data)
        with open(marker, "w") as handle:
            handle.write(stamp)


def legacy(run: Run, repo: str) -> None:
    """Trash links an older installer made into this repo."""
    for folder in LEGACY_DIRS:
        folder = os.path.expanduser(folder)
        if not os.path.isdir(folder):
            continue
        for name in sorted(os.listdir(folder)):
            path = os.path.join(folder, name)
            if not os.path.islink(path):
                continue
            target = os.path.realpath(path)
            if target == repo or target.startswith(repo + os.sep):
                run.trash(path, "legacy link -> %s" % tilde(target))


# --- Harness config: files a repo copies or merges into the harness homes ---
#
# A repo's install.py may pass these to main():
#   merges  (source, target, harness home, expand ~/) - JSON keys laid over the
#           live file: a dict merges key by key, a list gains the items it
#           lacks, anything else is replaced. Keys the harness writes stay.
#   copies  (source, target, harness home) - a real file. A line
#           `<!-- include: NAME -->` is replaced by the file NAME beside the
#           source, so one section can be shared by several files.
#   builds  (Go or Rust source dir, installed binary) - rebuilt when a source
#           file is newer than the binary.
#   retired path prefixes; a merged list item that names one is dropped, so a
#           hook or package moved out of an old repo leaves no dead entry.
# A target whose harness home is missing is skipped.

INCLUDE = re.compile(r"^<!-- include: (\S+) -->\n", re.M)


def expand(value):
    """Every "~/..." string in VALUE made absolute."""
    if isinstance(value, str) and value.startswith("~/"):
        return os.path.join(HOME, value[2:])
    if isinstance(value, dict):
        return {k: expand(v) for k, v in value.items()}
    if isinstance(value, list):
        return [expand(v) for v in value]
    return value


def merge(live, source):
    """LIVE with SOURCE's keys laid over it; see the merge rule above."""
    if isinstance(live, dict) and isinstance(source, dict):
        out = dict(live)
        for key, value in source.items():
            out[key] = merge(live[key], value) if key in live else value
        return out
    if isinstance(live, list) and isinstance(source, list):
        return live + [item for item in source if item not in live]
    return source


def scrub(value, retired):
    """VALUE without list items that name a RETIRED path prefix."""
    if isinstance(value, dict):
        return {k: scrub(v, retired) for k, v in value.items()}
    if isinstance(value, list):
        return [scrub(v, retired) for v in value
                if not any(r in json.dumps(v) for r in retired)]
    return value


def render(src: str) -> bytes:
    """SRC's bytes with each include line replaced by the named file."""
    with open(src) as handle:
        text = handle.read()

    def body(match):
        with open(os.path.join(os.path.dirname(src), match.group(1))) as handle:
            return handle.read()
    return INCLUDE.sub(body, text).encode()


def merge_step(run: Run, repo: str, src: str, dest: str, home: str, absolute: bool,
               retired: list[str]) -> None:
    dest, home = os.path.expanduser(dest), os.path.expanduser(home)
    if not os.path.isdir(home):
        return run.say("skip", dest, "%s not installed" % tilde(home))
    source = load(os.path.join(repo, src))
    if absolute:
        source = expand(source)
    live = load(dest)
    gone = retired + [os.path.expanduser(r) for r in retired]
    merged = merge(scrub(live, gone) if retired else live, source)
    if merged == live:
        return run.say("ok", dest)
    changed = sorted(k for k in set(source) | set(live) if merged.get(k) != live.get(k))
    run.write(dest, merged, "keys: %s" % ", ".join(changed))


def copy_step(run: Run, repo: str, src: str, dest: str, home: str) -> None:
    src = os.path.join(repo, src)
    dest, home = os.path.expanduser(dest), os.path.expanduser(home)
    if not os.path.isdir(home):
        return run.say("skip", dest, "%s not installed" % tilde(home))
    data = render(src)
    if not os.path.islink(dest) and os.path.isfile(dest):
        with open(dest, "rb") as handle:
            if handle.read() == data:
                return run.say("ok", dest)
    run.changes += 1
    run.say("copy", dest, "from %s" % tilde(src))
    if run.apply:
        if os.path.islink(dest):
            os.unlink(dest)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, "wb") as handle:
            handle.write(data)
        shutil.copymode(src, dest)  # a script stays executable


def uncopy_step(run: Run, repo: str, src: str, dest: str) -> None:
    """Trash DEST when it still matches its source; keep an edited copy."""
    src, dest = os.path.join(repo, src), os.path.expanduser(dest)
    if not os.path.isfile(dest):
        return
    with open(dest, "rb") as handle:
        same = handle.read() == render(src)
    if same:
        run.trash(dest, "copy of %s" % tilde(src))
    else:
        run.say("keep", dest, "edited since install; differs from %s" % tilde(src))


def build_sources(src: str) -> list[str]:
    """Source files of a Go program, a Rust crate (Cargo.toml present) or a
    Swift package (Package.swift present)."""
    if os.path.isfile(os.path.join(src, "Cargo.toml")):
        found = [os.path.join(src, name) for name in ("Cargo.toml", "Cargo.lock")]
        for root, _, names in os.walk(os.path.join(src, "src")):
            found += [os.path.join(root, name) for name in names if name.endswith(".rs")]
        return [path for path in found if os.path.isfile(path)]
    if os.path.isfile(os.path.join(src, "Package.swift")):
        found = [os.path.join(src, "Package.swift")]
        for root, _, names in os.walk(os.path.join(src, "Sources")):
            found += [os.path.join(root, name) for name in names if name.endswith(".swift")]
        return found
    found = [os.path.join(src, name) for name in os.listdir(src)
             if name.endswith(".go") or name in ("go.mod", "go.sum")]
    for root, _, names in os.walk(src):          # files a Go program embeds
        if root != src:
            found += [os.path.join(root, name) for name in names]
    return found


def build_step(run: Run, repo: str, src: str, dest: str) -> None:
    """Build a Go program, Rust crate or Swift package into DEST when it is
    missing or older than its source. A Swift package builds the product
    named like DEST."""
    src, dest = os.path.join(repo, src), os.path.expanduser(dest)
    rust = os.path.isfile(os.path.join(src, "Cargo.toml"))
    swift = os.path.isfile(os.path.join(src, "Package.swift"))
    tool = "cargo build --release" if rust else "swift build -c release" if swift else "go build"
    built = os.path.getmtime(dest) if os.path.isfile(dest) else 0
    if max(os.path.getmtime(path) for path in build_sources(src)) <= built:
        return run.say("ok", dest)
    if not shutil.which(tool.split()[0]):
        return run.say("skip", dest, "%s missing: install it (brew install %s), then run this again"
                       % (tool.split()[0], {"cargo": "rust", "swift": "swift"}.get(tool.split()[0], "go")))
    run.changes += 1
    run.say("build", dest, "%s from %s" % (tool, tilde(src)))
    if not run.apply:
        return
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if rust or swift:
        if rust:
            with open(os.path.join(src, "Cargo.toml"), "rb") as handle:
                name = tomllib.load(handle)["package"]["name"]
            command, made = ["cargo", "build", "--release", "--locked"], os.path.join("target", "release", name)
        else:
            # Build outside the checkout: a .build folder inside skills/ would
            # be copied into Codex's plugin cache with the skills.
            name = os.path.basename(dest)
            scratch = os.path.join(BUILD_CACHE, name)
            command = ["swift", "build", "-c", "release", "--product", name, "--scratch-path", scratch]
            made = os.path.join(scratch, "release", name)
        ok = not subprocess.run(command, cwd=src).returncode
        if ok:
            # Copy, then rename: replacing a running binary in place can crash it.
            tmp = dest + ".tmp"
            shutil.copy2(os.path.join(src, made), tmp)
            os.replace(tmp, dest)
    else:
        ok = not subprocess.run(["go", "build", "-o", dest, "."], cwd=src).returncode
    if not ok:
        run.conflicts += 1
        run.say("conflict", dest, "%s failed" % tool)


# How each install way runs: (tool that must be on PATH, command before the argument).
WAYS = {
    "brew": ("brew", ["brew", "install"]),
    "cargo": ("cargo", ["cargo", "install"]),
    "npm": ("npm", ["npm", "install", "-g"]),
    "pip": ("pip3", ["pip3", "install", "--user"]),
    "pipx": ("pipx", ["pipx", "install"]),
    "go": ("go", ["go", "install"]),
}


def bin_dir(kind: str) -> str:
    """Where a cargo, go, pip or pipx install puts its program."""
    home = os.path.expanduser("~")
    if kind == "cargo":
        return os.path.join(os.environ.get("CARGO_HOME") or os.path.join(home, ".cargo"), "bin")
    if kind == "go":
        return os.environ.get("GOBIN") or os.path.join(os.environ.get("GOPATH") or os.path.join(home, "go"), "bin")
    if kind == "pip":
        import site
        return os.path.join(site.getuserbase(), "bin")
    return os.path.join(home, ".local", "bin")


def host_os() -> str:
    """macos or ubuntu (Debian too); AGENT1_OS overrides it, for tests."""
    return os.environ.get("AGENT1_OS") or ("macos" if sys.platform == "darwin" else "ubuntu")


def deps_step(run: Run, path: str) -> int:
    """Install the programs listed in PATH (config/deps.toml) that are missing
    from PATH, by the first install way whose tool exists. apt and sudo ways
    are never run: they are printed as one command for the user. Returns the
    count of required programs still missing."""
    with open(path, "rb") as handle:
        deps = tomllib.load(handle)["dep"]
    system, missing, apt, sudo = host_os(), 0, [], []
    print("\n== programs (%s)" % system, flush=True)
    for dep in deps:
        name, ways = dep["name"], dep.get(system)
        if ways is None:
            continue
        if shutil.which(dep["check"]):
            run.say("ok", name)
            continue
        kind, _, arg = next((way.partition(":") for way in ways
                             if way.split(":")[0] in ("apt", "sudo", "note")
                             or shutil.which(WAYS[way.split(":")[0]][0])), (None, "", ""))
        if kind in ("apt", "sudo"):
            (apt if kind == "apt" else sudo).append(arg)
            run.say("missing", name, "%s; needs sudo, see the line below" % dep["feature"])
            ok = False
        elif kind in WAYS:
            command = WAYS[kind][1] + arg.split()
            run.say("install", name, "via %s: %s" % (kind, " ".join(command)))
            ok = run.apply and not subprocess.run(command, stdin=subprocess.DEVNULL).returncode
            if run.apply and not ok:
                run.say("skip" if not dep["required"] else "conflict", name,
                        "%s failed" % " ".join(command))
            elif ok and kind not in ("brew", "npm") and not shutil.which(dep["check"]):
                folder = bin_dir(kind)
                run.say("warn", name, "installed in %s, which is not on PATH; add to your shell "
                        "config: export PATH=\"%s:$PATH\"" % (folder, folder))
                ok = False
        else:
            run.say("missing", name, "%s; %s" % (dep["feature"], arg if kind == "note"
                                                 else "no install way found: " + ", ".join(ways)))
            ok = False
        missing += dep["required"] and not ok
    if apt:
        sudo.insert(0, "sudo apt install -y " + " ".join(apt))
    for line in sudo:
        print("run this yourself:  " + line)
    return missing


def main(repo: str, argv: list[str] | None = None, skills: list[dict] | None = None,
         merges: list[tuple] = (), copies: list[tuple] = (), builds: list[tuple] = (),
         retired: list[str] = (), plugins: list[str] = (), after=None,
         deps: str | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Register %s with pi, Claude Code and Codex (dry-run by default)."
                    % tilde(repo))
    parser.add_argument("-a", "--apply", action="store_true", help="make the changes")
    parser.add_argument("-u", "--uninstall", action="store_true",
                        help="unregister the repo instead")
    parser.add_argument("-c", "--check", action="store_true",
                        help="exit 1 when anything would change (drift)")
    opts = parser.parse_args(argv)

    repo = os.path.realpath(repo)
    needed = 0
    run = Run(opts.apply and not opts.check)
    if not run.apply:
        print("dry run: nothing will change; pass --apply to write")

    if opts.uninstall:
        for folder in plugins:  # unregister first: the CLI reads the files trashed below
            claude(run, os.path.expanduser(folder), True)
        for src, dest, _home in copies:
            uncopy_step(run, repo, src, dest)
    else:
        # Programs first, so a go or swift installed now serves the builds.
        if deps and not os.environ.get("AGENT1_NO_DEPS"):
            needed = deps_step(run, deps)
            print()
        for src, dest, home, absolute in merges:
            merge_step(run, repo, src, dest, home, absolute, list(retired))
        for src, dest, home in copies:
            copy_step(run, repo, src, dest, home)
        for src, dest in builds:
            build_step(run, repo, src, dest)
        for folder in plugins:
            claude(run, os.path.expanduser(folder), False)
    versions(run, repo)
    if run.conflicts:  # register nothing while the versions disagree
        print("\n%d conflict(s); see the lines above." % run.conflicts)
        return 1
    for step in (pi, claude, codex, codex_plugin):
        step(run, repo, opts.uninstall)
    for spec in skills or []:
        skill(run, spec, opts.uninstall)
    legacy(run, repo)
    if after:
        after(run, opts)
    if needed:  # counted last, so a missing program never blocks registration
        run.conflicts += needed
        print("\n%d required program(s) missing; everything else finished. Install them "
              "(see programs above), then run ./install.py --check." % needed)

    if run.conflicts:
        print("\n%d conflict(s); see the lines above." % run.conflicts)
        return 1
    if opts.check and run.changes:
        return 1
    if run.apply and run.changes:
        print("\nrestart pi and Claude Code to load the changes")
    return 0
