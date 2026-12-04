"""Install the Pi shell-tool timeout label patch.

Pi's `pi` binary does not load dist/core/tools/renderers/bash.js. It loads a
minified copy inside dist/bundle/chunks/. This script patches every copy it
finds, then drops Node's compile cache so the next Pi process reads the edit.

Re-run after `brew upgrade` of pi. Already-patched files are left alone.
Dry-run by default; pass --apply to write. ~/repos/agent1/install.py runs it, and so
can you after an upgrade:

  python3 ~/repos/agent1/scripts/pi_timeout_label.py            show the plan
  python3 ~/repos/agent1/scripts/pi_timeout_label.py --apply    patch pi
  python3 ~/repos/agent1/scripts/pi_timeout_label.py -h, --help short help; `help` long help
"""

from __future__ import annotations

import argparse
import shutil
import sys
import tempfile
from pathlib import Path

# Above 60s the label is minutes and seconds, and hours once that passes 60m.
# 100 -> "1m 40s". 60000 -> "16h 40m 0s".
FN_PRETTY = """function formatTimeout(timeout) {
    if (!(timeout > 60))
        return `${timeout}s`;
    const total = Math.floor(timeout);
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    if (minutes < 60)
        return `${minutes}m ${seconds}s`;
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m ${seconds}s`;
}
"""

FN_MIN = (
    "function formatTimeout(timeout){"
    "if(!(timeout>60))return `${timeout}s`;"
    "let total=Math.floor(timeout),minutes=Math.floor(total/60),seconds=total%60;"
    "return minutes<60?`${minutes}m ${seconds}s`:"
    "`${Math.floor(minutes/60)}h ${minutes%60}m ${seconds}s`}"
)

CALL_OLD = "(timeout ${timeout}s)"
CALL_NEW = "(timeout ${formatTimeout(timeout)})"
ANCHOR = "function formatShellCall"


def apply(text: str) -> str:
    """Return text with the label patch. Unchanged when already applied or absent."""
    if CALL_OLD not in text:
        return text
    if ANCHOR not in text:
        return text

    out = text.replace(CALL_OLD, CALL_NEW, 1)
    if "function formatTimeout(" in out:
        return out

    fn = FN_MIN if "function formatShellCall(" in out else FN_PRETTY
    return out.replace(ANCHOR, fn + ANCHOR, 1)


def pi_root() -> Path | str:
    """The Homebrew pi package dir, or why there is none to patch."""
    exe = shutil.which("pi")
    if not exe:
        return "pi not on PATH"
    path = Path(exe).resolve()
    # Homebrew pi -> .../pi-coding-agent/dist/bundle/cli.js
    if path.parent.name == "bundle" and path.parent.parent.name == "dist":
        return path.parent.parent.parent
    return f"pi is not the Homebrew package layout: {path}"


def targets(root: Path) -> list[Path]:
    dist = root / "dist"
    found = []
    # The package itself lives under Homebrew's node_modules. Only skip a
    # nested node_modules inside dist, not the install prefix.
    for path in dist.rglob("*.js"):
        if "node_modules" in path.relative_to(dist).parts:
            continue
        found.append(path)
    return found


def clear_cache() -> None:
    cache = Path(tempfile.gettempdir()) / "node-compile-cache"
    if cache.is_dir():
        shutil.rmtree(cache)


def install(root: Path, write: bool) -> int:
    changed = 0
    already = 0
    for path in targets(root):
        text = path.read_text()
        if CALL_NEW in text and "function formatTimeout(" in text:
            already += 1
            continue
        out = apply(text)
        if out == text:
            continue
        changed += 1
        if not write:
            print(f"would patch {path}")
            continue
        path.write_text(out)
        print(f"patched {path}")

    if changed == 0 and already == 0:
        print(f"no shell timeout label in {root}", file=sys.stderr)
        return 1

    if not write:
        print(f"dry run: {changed} to patch, already {already}; pass --apply to write")
        return 0
    clear_cache()
    print(f"patched {changed}, already {already}")
    return 0


def main(argv: list[str] | None = None) -> None:
    argv = sys.argv[1:] if argv is None else argv
    if argv == ["help"]:
        print(__doc__)
        raise SystemExit(0)
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("-a", "--apply", action="store_true", help="patch pi")
    opts = parser.parse_args(argv)
    root = pi_root()
    if isinstance(root, str):
        # Nothing to patch is not a failure: install.sh runs this on every machine.
        print(f"skip: {root}")
        raise SystemExit(0)
    raise SystemExit(install(root, opts.apply))


if __name__ == "__main__":
    main()
