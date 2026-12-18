#!/usr/bin/env bash
# shellcheck disable=SC2034 # vars are read inside eval in ok()
# Runs inside the clear-history test container; start it with run_docker.
case "${1:-}" in -h|--help|help) echo "usage: run_tests.sh  (inside the container; see run_docker)"; exit 0;; esac
# Invented data only. CLEAR_HISTORY_NO_APPS=1: no macOS apps in Linux.
export CLEAR_HISTORY_NO_APPS=1
S=/t/clear_history; pass=0; failn=0
ok() { if eval "$2"; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1"; failn=$((failn+1)); fi; }
mkhome() {
  HOME=$(mktemp -d); export HOME; L="$HOME/Library/Application Support"
  sf="$L/com.apple.sharedfilelist"; mkdir -p "$sf/com.apple.LSSharedFileList.ApplicationRecentDocuments"
  for n in RecentDocuments RecentApplications RecentServers FavoriteItems; do echo x > "$sf/com.apple.LSSharedFileList.$n.sfl4"; done
  echo x > "$sf/com.apple.LSSharedFileList.ApplicationRecentDocuments/com.demo.editor.sfl4"
  for p in Default "Profile 1"; do mkdir -p "$L/Google/Chrome/$p"
    d="$L/Google/Chrome/$p"; echo x > "$d/Shortcuts"; echo x > "$d/Top Sites"; echo x > "$d/Top Sites-journal"
    sqlite3 "$d/History" "create table urls(id integer primary key,url,title);create table visits(id integer primary key,url);create table segments(id,name);create table visit_source(id,source);create table keyword_search_terms(keyword_id,url_id,term);insert into urls values(1,'https://demo.example/a','A'),(2,'https://demo.example/b','B');insert into visits values(1,1);insert into segments values(1,'demo');insert into visit_source values(1,0);insert into keyword_search_terms values(1,1,'demo');"
    sqlite3 "$d/Login Data" "create table logins(origin_url);insert into logins values('https://demo.example'),('https://x.example');"
    sqlite3 "$d/Web Data" "create table keywords(short_name);insert into keywords values('Demo');create table autofill(name,value);insert into autofill values('n','v');create table credit_cards(id);insert into credit_cards values(1);"
    for f in Cookies Cookies-journal "Login Data-journal" "Login Data For Account" "Login Data For Account-journal" "Visited Links" Favicons Favicons-journal Bookmarks Preferences; do echo x > "$d/$f"; done
    for f in "Local Storage" "Session Storage" IndexedDB "Service Worker" Network Extensions/demo Sessions; do mkdir -p "$d/$f"; echo x > "$d/$f/x"; done
    mv "$d/Network/x" "$d/Network/Cookies"; done
  mkdir -p "$L/Google/Chrome/System Profile" "$HOME/Library/Caches/Google/Chrome/Default" "$HOME/Library/Caches/Firefox/p" "$HOME/Library/Caches/com.apple.Safari" "$HOME/Library/Safari"
  echo x > "$L/Google/Chrome/Local State"; echo x > "$HOME/Library/Caches/Google/Chrome/Default/c"; echo x > "$HOME/Library/Caches/Firefox/p/c"
  echo x > "$HOME/Library/Caches/com.apple.Safari/Cache.db"; for f in Downloads.plist Bookmarks.plist; do echo x > "$HOME/Library/Safari/$f"; done
  ff="$L/Firefox/Profiles/demo.default"; mkdir -p "$ff"
  sqlite3 "$ff/places.sqlite" "create table moz_origins(id integer primary key,host);create table moz_places(id integer primary key,url,origin_id);create table moz_historyvisits(id,place_id);create table moz_inputhistory(place_id,input);create table moz_bookmarks(fk);insert into moz_origins values(1,'a.example'),(2,'b.example'),(3,'c.example');insert into moz_places values(1,'https://a.example/',1),(2,'https://b.example/',2),(3,'https://c.example/',3);insert into moz_historyvisits values(1,1),(2,3);insert into moz_inputhistory values(1,'a');insert into moz_bookmarks values(2),(NULL);"
  for f in cookies.sqlite cookies.sqlite-wal cookies.sqlite-shm formhistory.sqlite logins-backup.json webappsstore.sqlite favicons.sqlite key4.db prefs.js sessionstore.jsonlz4; do echo x > "$ff/$f"; done
  echo '{"logins":[{"hostname":"https://demo.example"},{"hostname":"https://x.example"},{"hostname":"https://y.example"}]}' > "$ff/logins.json"
  mkdir -p "$ff/storage/default/demo" "$ff/storage/permanent" "$ff/extensions"; echo x > "$ff/storage/default/demo/x"; echo x > "$ff/extensions/demo.xpi"
}
q() { sqlite3 "$1" "$2"; }
sum() { find "$HOME" -type f -exec md5sum {} + | sort; }

echo "== happy path: dry run"
mkhome; before=$(sum); out=$($S); rc=$?
ok "dry run exit 0" "[ $rc = 0 ]"
ok "dry run changes nothing" '[ "$before" = "$(sum)" ]'
ok "plan counts 2 chrome, 1 firefox, 4 sfl" 'grep -q "Chrome: 2" <<<"$out" && grep -q "Firefox: 1" <<<"$out" && grep -q "Recent items: 4" <<<"$out"'
ok "plan login counts: chrome 4, firefox 3" 'grep -q "Saved logins: Chrome 4, Firefox 3" <<<"$out"'
ok "plan prints no login text" '! grep -q "example" <<<"$out"'
ok "login count copy removed" '[ -z "$(ls "${TMPDIR:-/tmp}" | grep clear_history)" ]'
echo "== happy path: --yes"
$S --yes >/dev/null; rc=$?
ok "--yes exit 0" "[ $rc = 0 ]"
ok "chrome Default empty" '[ "$(q "$L/Google/Chrome/Default/History" "select count(*) from urls")$(q "$L/Google/Chrome/Default/History" "select count(*) from visits")" = 00 ]'
ok "chrome Profile 1 empty" '[ "$(q "$L/Google/Chrome/Profile 1/History" "select (select count(*) from keyword_search_terms)+(select count(*) from segments)+(select count(*) from visit_source)")" = 0 ]'
ok "chrome Shortcuts and Top Sites trashed" '! ls "$L/Google/Chrome/Default" | grep -qE "Shortcuts|Top Sites"'
ok "firefox inputhistory empty" '[ "$(q "$ff/places.sqlite" "select count(*) from moz_inputhistory")" = 0 ]'
ok "firefox only bookmark origin kept" '[ "$(q "$ff/places.sqlite" "select group_concat(host) from moz_origins")" = b.example ]'
ok "firefox visits gone" '[ "$(q "$ff/places.sqlite" "select count(*) from moz_historyvisits")" = 0 ]'
ok "firefox bookmarked place kept" '[ "$(q "$ff/places.sqlite" "select group_concat(id) from moz_places")" = 2 ]'
D="$L/Google/Chrome/Default"; P="$L/Google/Chrome/Profile 1"
for f in Cookies Cookies-journal "Login Data" "Login Data-journal" "Login Data For Account" "Login Data For Account-journal" "Local Storage" "Session Storage" IndexedDB "Service Worker" "Visited Links" Favicons Favicons-journal Network/Cookies; do
  ok "chrome $f trashed (both profiles)" '[ ! -e "$D/$f" ] && [ ! -e "$P/$f" ]'; done
for f in Bookmarks Preferences Extensions/demo/x Sessions/x "Web Data"; do ok "chrome $f kept" '[ -e "$D/$f" ]'; done
ok "chrome Local State and System Profile kept" '[ -f "$L/Google/Chrome/Local State" ] && [ -d "$L/Google/Chrome/System Profile" ]'
ok "chrome Web Data autofill, cards emptied" '[ "$(q "$P/Web Data" "select (select count(*) from autofill)+(select count(*) from credit_cards)")" = 0 ]'
ok "chrome Web Data keywords kept" '[ "$(q "$D/Web Data" "select short_name from keywords")" = Demo ]'
ok "chrome cache emptied, folder kept" '[ -d "$HOME/Library/Caches/Google/Chrome" ] && [ -z "$(ls "$HOME/Library/Caches/Google/Chrome")" ]'
for f in cookies.sqlite cookies.sqlite-wal cookies.sqlite-shm formhistory.sqlite logins.json logins-backup.json webappsstore.sqlite storage/default favicons.sqlite; do ok "firefox $f trashed" '[ ! -e "$ff/$f" ]'; done
for f in key4.db prefs.js sessionstore.jsonlz4 extensions/demo.xpi storage/permanent places.sqlite; do ok "firefox $f kept" '[ -e "$ff/$f" ]'; done
ok "firefox cache emptied" '[ -z "$(ls "$HOME/Library/Caches/Firefox")" ]'
ok "safari cache emptied" '[ -z "$(ls "$HOME/Library/Caches/com.apple.Safari")" ]'
ok "safari Downloads.plist trashed, Bookmarks.plist kept" '[ ! -e "$HOME/Library/Safari/Downloads.plist" ] && [ -f "$HOME/Library/Safari/Bookmarks.plist" ]'
ok "trashed files are in the Trash" '[ -n "$(find "$HOME/.Trash" -name "Login Data")" ] && [ -n "$(find "$HOME/.Trash" -name logins.json)" ]'
ok "favorites sfl kept" '[ -f "$sf/com.apple.LSSharedFileList.FavoriteItems.sfl4" ]'
ok "recent sfl in Trash, not deleted" '[ "$(find "$HOME/.Trash" -name "*.sfl4" | wc -l)" = 4 ]'
ok "second run is a no-op success" '$S -y >/dev/null'

echo "== adversarial"
HOME=$(mktemp -d); export HOME; out=$($S -y); rc=$?
ok "empty home: exit 0, zero counts" '[ $rc = 0 ] && grep -q "Chrome: 0" <<<"$out"'
$S --bogus 2>/dev/null; ok "bad option exit 1" "[ $? = 1 ]"
err=$($S -y nope 2>&1 >/dev/null); ok "bad option after --yes refused before writing" 'grep -q "not an option" <<<"$err"'
$S -h | grep -q '^usage:'; ok "-h prints usage" '[ $? = 0 ]'
$S help | grep -q 'Firefox'; ok "help prints long help" '[ $? = 0 ]'
mkhome; echo "not a database" > "$L/Google/Chrome/Default/History"
$S -y >/dev/null 2>&1; rc=$?
ok "corrupt chrome db: exit 1" "[ $rc = 1 ]"
ok "corrupt db: other profile still cleared" '[ "$(q "$L/Google/Chrome/Profile 1/History" "select count(*) from urls")" = 0 ]'
ok "corrupt db: firefox still cleared" '[ "$(q "$ff/places.sqlite" "select count(*) from moz_historyvisits")" = 0 ]'
mkhome; sqlite3 "$ff/places.sqlite" "with recursive c(x) as (select 4 union all select x+1 from c where x<200000) insert into moz_places select x,null,null from c; insert into moz_historyvisits select id,id from moz_places;"
t0=$(date +%s); $S -y >/dev/null; rc=$?; t=$(( $(date +%s)-t0 ))
ok "200k-row firefox db: exit 0 in ${t}s" "[ $rc = 0 ] && [ $t -lt 30 ]"
ok "200k: only bookmark left" '[ "$(q "$ff/places.sqlite" "select count(*) from moz_places")" = 1 ]'
mkhome; chmod 444 "$L/Google/Chrome/Default/History"; chmod 555 "$L/Google/Chrome/Default"
$S -y >/dev/null 2>&1; rc=$?
ok "read-only chrome db: exit 1 reported" "[ $rc = 1 ]"
mkhome; mkdir -p "$HOME/.Trash"; chmod 555 "$HOME/.Trash"
$S -y >/dev/null 2>&1; rc=$?
ok "trash fails: exit 1, sfl still there" '[ $rc = 1 ] && [ -f "$sf/com.apple.LSSharedFileList.RecentDocuments.sfl4" ]'
ok "trash fails: logins still there" '[ -f "$ff/logins.json" ] && [ -f "$L/Google/Chrome/Default/Login Data" ]'
mkhome; sqlite3 "$L/Google/Chrome/Default/Web Data" "drop table credit_cards"; rm "$L/Google/Chrome/Profile 1/Web Data"
$S -y >/dev/null 2>&1; rc=$?
ok "Web Data missing table or file: exit 0, autofill emptied" '[ $rc = 0 ] && [ "$(q "$L/Google/Chrome/Default/Web Data" "select count(*) from autofill")" = 0 ]'
mkhome; echo "not a database" > "$L/Google/Chrome/Default/Login Data"; out=$($S); rc=$?
ok "corrupt Login Data: dry run exit 0, counts the rest" '[ $rc = 0 ] && grep -q "Saved logins: Chrome 2," <<<"$out"'
echo "== browser that will not quit (stubs, container only)"
mkhome; stub=$(mktemp -d)
printf '#!/bin/sh\nexit 0\n' > "$stub/pgrep"
for c in osascript defaults killall open; do printf '#!/bin/sh\ncat >/dev/null 2>&1 <&0 & exit 0\n' > "$stub/$c"; done
chmod +x "$stub"/*; before=$(md5sum "$L/Google/Chrome/Default/History")
err=$(PATH="$stub:$PATH" CLEAR_HISTORY_NO_APPS=0 $S -y 2>&1 >/dev/null); rc=$?
ok "stuck chrome: exit 1" "[ $rc = 1 ]"
ok "stuck chrome: db unchanged" '[ "$before" = "$(md5sum "$L/Google/Chrome/Default/History")" ]'
ok "stuck chrome: says skipped" 'grep -q "Chrome skipped" <<<"$err"'
echo "== missing dependency"
mkhome; nod=$(mktemp -d); for c in bash sqlite3 find dirname sed cat seq sleep mktemp cp rm grep wc tr; do printf '#!/bin/sh\nexec %s "$@"\n' "$(command -v $c)" > "$nod/$c"; done; chmod +x "$nod"/*
out=$(PATH="$nod" $S 2>&1); rc=$?
ok "dry run lists missing trash, exit 0" '[ $rc = 0 ] && grep -q "Missing: trash" <<<"$out"'
err=$(PATH="$nod" $S -y 2>&1 >/dev/null); rc=$?
ok "--yes refuses on missing trash" '[ $rc = 1 ] && grep -q "missing trash (brew install trash)" <<<"$err"'
ok "missing dep: nothing written" '[ "$(q "$ff/places.sqlite" "select count(*) from moz_historyvisits")" = 2 ]'

echo "== --profiles"
mkhome; mkdir -p "$L/Google/Chrome/Profile 10" "$L/Firefox/Profiles/b.Profile 1"
before=$(sum); out=$($S --profiles); rc=$?
ok "--profiles exit 0, changes nothing" '[ $rc = 0 ] && [ "$before" = "$(sum)" ]'
ok "--profiles lists 3 chrome profiles" '[ "$(grep -c "^chrome" <<<"$out")" = 3 ]'
ok "--profiles lists 2 firefox profiles" '[ "$(grep -c "^firefox" <<<"$out")" = 2 ]'
ok "--profiles quotes folders with spaces" 'grep -q -- "--profile-directory=\"Profile 10\"" <<<"$out"'

echo "== look (offline: --dry-run, size check)"
L2=/t/look
python3 -c "import struct,zlib;w=h=300;raw=b''.join(b'\\x00'+b'\\x80'*w*3 for _ in range(h));c=lambda t,d:struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d));open('/tmp/ok.png','wb').write(b'\\x89PNG\\r\\n\\x1a\\n'+c(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+c(b'IDAT',zlib.compress(raw))+c(b'IEND',b''))"
out=$($L2 /tmp/ok.png --dry-run password_page ticked:Skills "find:Delete data button" 2>&1); rc=$?
ok "look --dry-run exit 0" "[ $rc = 0 ]"
ok "look asks present with ticked and find" 'grep -q "present:Skills" <<<"$out" && grep -q "present:Delete data button" <<<"$out"'
ok "look dry run sends no image bytes" 'grep -q "<.* bytes>" <<<"$out"'
$L2 /tmp/ok.png bogus --dry-run >/dev/null 2>&1; ok "look unknown check exit 1" "[ $? = 1 ]"
env -u TYPESAFE_API_KEY $L2 /tmp/ok.png password_page >/dev/null 2>&1; ok "look without key exit 1" "[ $? = 1 ]"
echo "== $pass passed, $failn failed"; [ $failn = 0 ]
