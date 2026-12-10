#!/usr/bin/env bash
# ignite.sh - list every AGENTS.md under ~/repos and ~/dot.
#
# Plain: one absolute path per line. With --map: the machine map, every git
# repo under ~/repos and ~/dot and every ~/icloud folder with a purpose.txt,
# each with the lines of its purpose.txt (5 lines, 80 columns at most), under
# a header that says the list is an index and where to read more. The agent1
# SessionStart hook injects the map, so a session knows where every repo is
# and what it is for, and reads a repo's rules only when it works there.
# harness/checks/repo_purpose.py lints purpose.txt and the CLAUDE.md import.
# Read only: writes nothing.

set -euo pipefail

usage() {
	cat <<'USAGE'
Usage: ignite.sh [--map|-m]
List every AGENTS.md under ~/repos and ~/dot.

Options:
  -m, --map   The machine map: every repo and its purpose.txt
  -h, --help  Show this help
  help        Show long help

Example: ignite.sh --map
USAGE
}

map=0
case "${1:-}" in
-h | --help) usage; exit 0 ;;
help)
	usage
	printf '\nSkips .git, node_modules, target, zig-pkg, .build, .venv.\n'
	printf 'Reads no env vars, writes no files. Exit 0 on success, 1 on a bad argument.\n'
	exit 0
	;;
-m | --map) map=1 ;;
"") ;;
*) echo "ignite.sh: '$1' is not an option, see 'ignite.sh --help'" >&2; exit 1 ;;
esac

roots=()
for d in "$HOME/repos" "$HOME/dot"; do
	[[ -d $d ]] && roots+=("$d")
done
[[ ${#roots[@]} -eq 0 ]] && exit 0

files=$(find "${roots[@]}" \( -name .git -o -name node_modules -o -name target \
	-o -name zig-pkg -o -name .build -o -name .venv \) -prune \
	-o -type f -name AGENTS.md -print | sort)

if [[ $map -eq 0 ]]; then
	printf '%s\n' "$files"
	exit 0
fi

# Map: every git repo under ~/repos and ~/dot, and every folder under
# ~/icloud (3 levels deep) that holds a purpose.txt.
dirs=$(
	find "${roots[@]}" \( -name node_modules -o -name target -o -name zig-pkg \
		-o -name .build -o -name .venv -o -name _deps \) -prune -o -name .git -prune -print |
		sed 's#/\.git$##'
	[[ -d $HOME/icloud ]] && find "$HOME/icloud/" -maxdepth 3 -name purpose.txt \
		-not -path '*/.Trash/*' 2>/dev/null | sed 's#//*purpose\.txt$##; s#icloud//#icloud/#'
)

echo "## Machine map"
echo
echo "Index only: do not read these files now. Each folder below is described by"
echo "its purpose.txt. To know more about a folder, read its AGENTS.md; in Claude"
echo "Code, read its CLAUDE.md, which imports AGENTS.md."
echo
while IFS= read -r d; do
	[[ -n $d ]] || continue
	echo "- ${d/#$HOME/\~}"
	if [[ -f $d/purpose.txt ]]; then
		sed 's/^/    /' "$d/purpose.txt"
	else
		echo "    (no purpose.txt)"
	fi
done < <(printf '%s\n' "$dirs" | sort -u)
