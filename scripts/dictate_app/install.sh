#!/usr/bin/env bash
# install.sh - build Dictate.app from the Swift files here and install it.
#
# Dry run by default: prints what it would do and writes nothing. With
# --apply it builds, replaces the bundle in place, signs it and starts
# it. Default folder: ~/Applications/My_Apps/Others; give a folder to override.
# Signs with the first Apple Development identity, or DICTATE_SIGN_ID, so
# permissions stick; with none, ad hoc, and macOS asks again each build.
# Exit codes: 0 ok, 1 failure.
set -euo pipefail

usage() { echo "usage: install.sh [--apply] [DIR]"; }
apply=0 dest="$HOME/Applications/My_Apps/Others"
for a in "$@"; do
	case $a in
	-h | --help) usage; echo "Build and install Dictate.app (dry run unless --apply)."; exit 0 ;;
	help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; usage; exit 0 ;;
	--apply) apply=1 ;;
	-*) echo "install.sh: '$a' is not an option, see 'install.sh --help'" >&2; exit 1 ;;
	*) dest=$a ;;
	esac
done

src=$(cd "$(dirname "$0")" && pwd)
app="$dest/Dictate.app"
if ((!apply)); then
	echo "would build $src/*.swift"
	echo "would install $app (and start it)"
	exit 0
fi

build=$(mktemp -d "$HOME/tmp/dictate-build.XXXX")
swiftc -O -o "$build/Dictate" "$src"/*.swift
mkdir -p "$app/Contents/MacOS"
cp "$src/Info.plist" "$app/Contents/Info.plist"
cp "$build/Dictate" "$app/Contents/MacOS/Dictate" # replace in place, never move the bundle
rm -rf "$build"
# A fixed identity keeps Microphone and Accessibility granted across builds;
# ad hoc signing (the fallback) changes every build, so macOS asks again.
id=$(security find-identity -v -p codesigning | awk -F'"' '/Apple Development/ {print $2; exit}')
codesign --force --sign "${DICTATE_SIGN_ID:-${id:--}}" "$app"
pkill -x Dictate || true
for _ in {1..50}; do pgrep -x Dictate >/dev/null || break; sleep 0.1; done # open fails while the old one still closes
open "$app"
echo "installed: $app"
