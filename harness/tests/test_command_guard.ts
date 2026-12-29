/**
 * check for command_guard.ts. Run:
 *   node --experimental-strip-types harness/tests/test_command_guard.ts
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attachedIn, commandBlock, executableText, guardHit, hiddenPilot, reusedScratch } from "../extensions/command_guard.ts";

const BLOCKED = [
	// the call that cost this session 111s
	'grep -rn "bookmarks.txt" ~/dot ~/repos --include="*" -l',
	"grep -R foo .",
	"grep --recursive foo .",
	"egrep -r foo /etc",
	"/usr/bin/grep -rn foo .",
	"cd ~/repos && grep -rln foo .",
	"history | grep -r foo",
	// the fetch that blocks forever on a dead host
	"curl -fsSL https://herdr.dev/install.sh | sh",
	"curl https://example.com",
	"wget https://example.com",
	"timeout 30 curl https://example.com",
	// an unbounded test run: 300s + 194s in one session
	"cd ~/repos/Main_Quest && swift test",
	"(swift test 2>&1 | tail -6)",
	"(mytimeout 5 swift test)",
	"python3 -m pytest tests/",
	"cargo test",
	"npm test",
	"NO_PROXY=1 python3 -m pytest",
	// the real shapes stay caught: a runner after a quoted argument, a bound
	// written inside quotes, and a real suite after a closed heredoc
	'python3 -m pytest "tests/unit" -q',
	'echo "timeout 900" && python3 -m pytest tests/',
	[
		"cat <<'EOF' > ~/tmp/notes.txt",
		"nothing to see here",
		"EOF",
		"python3 -m pytest tests/",
	].join("\n"),
	// BSD cat has no -A, and the flag aborts the call: one failed call, 2026-10-04
	"cat -A README.md",
	"sed -n '50,62p' README.md | cat -n | cat -A",
	"/bin/cat -vA file.txt",
	// BSD sed eats the script as a suffix: two lost edits, 2026-12-25
	...(process.platform === "darwin"
		? ["sed -i 's/a/b/' f.txt", "cd x; sed -i 's/a \"q\"/b/' f.rs; git diff", "sed -i -E 's/^ (x) $/\\1/' f.md", 'sed -i "s#a#b#g" f', "sed -E -i 's/a/b/' f", "ls && sed -i '3d' f", "for f in a b; do sed -i 's/a/b/' $f; done"]
		: []),
	// temp files belong under ~/tmp; one redirect to /tmp failed, 2026-10-04
	"echo hi > /tmp/notes.txt",
	"python3 scripts/scan.py 2>/tmp/scan.err",
	"ls >/tmp/list.txt",
	// ls with a suppressed error, chained to a print: the call exits 1 having
	// printed nothing, and the rest of the command is silently dropped. Measured
	// 2026-10-04 over 147 transcripts: 4 instances, every one this shape.
	"ls -d ~/tmp/a ~/tmp/b 2>/dev/null && echo 'PLAN'",
	"ls ~/repos/agent2/AGENTS.md 2>/dev/null && cat ~/repos/agent2/AGENTS.md",
	"cd ~ && ls -la helloapp_exe 2>/dev/null && echo done",
	"ls -la helloapp_exe 2> /dev/null && printf 'ok\\n'",
	"/bin/ls -d x 2>/dev/null && echo y",
	// a browser cookie database copied into a scratch path and left there: the
	// copy that put a live console session in ~/tmp for 50 minutes, 2026-10-04
	"cp ~/Library/Application Support/Firefox/Profiles/x/cookies.sqlite ~/tmp/ff_cookies.sqlite 2>/dev/null && sqlite3 ~/tmp/ff_cookies.sqlite 'select 1'",
	"cp ~/Library/Application Support/Google/Chrome/Default/Cookies ~/tmp/chrome_cookies.sqlite",
	'cp /Users/raveen/Library/Application Support/Firefox/Profiles/x/cookies.sqlite "/tmp/cookies.sqlite"',
	// a symlink: never create one (docs/rules/README.md); 8 installer links in dot, 2026-10-06
	"ln -s ~/repos/agent1/skills/x ~/.agents/skills/x",
	"ln -sf src dest",
	"ln -sfn src dest",
	"/bin/ln -s src dest",
	"ln --symbolic src dest",
	"cd ~/dot && ln -s a b",
	// mail: an agent saves a draft and never sends
	"himalaya message send < a.eml",
	"himalaya -a Work message send a.eml",
	"cat a.eml | himalaya msg send",
	"himalaya message compose --to a@shop.example --send",
	"RUST_LOG=error himalaya message add -m sent --send a.eml",
	"/opt/homebrew/bin/himalaya smtp send a.eml",
	"himalaya gmail messages send a.eml",
	"himalaya gmail request POST x",
	"cd /x && himalaya repl",
	"osascript -e 'tell application \"Mail\" to send newMessage'",
	// a full-screen picture shows whatever is open: private windows in the chat, twice
	"screencapture ~/tmp/a.png",
	"screencapture -x ~/tmp/a.png",
	"for i in 1 2 3 4; do screencapture -x -D $i mon$i.png 2>/dev/null; done",
	"cd ~/tmp && /usr/sbin/screencapture -x -t tiff a.tiff",
	"timeout 10 screencapture -xD2 a.png",
	"(screencapture -x a.png)",
	"screencapture -c",
	"screencapture -S -l 42 a.png",
	"SCREEN_OK=0 screencapture -x a.png",
	"SCREEN_OK=1 true; screencapture -x a.png",
	// a server on a taken port: the test opened the user's own app instead
	"python3 -m http.server 8791 --bind 127.0.0.1 -d site >server.log 2>&1 & SP=$!",
	"cd ~/tmp/x && python3 -m http.server",
	"D=site; (timeout 60 /usr/bin/python3 -m http.server $2 -d $D 2>log &)",
	"cat > ~/tmp/run.sh <<'E'\n#!/usr/bin/env bash\npython3 -m http.server $2 -d site 2>server.log & srv=$!\nE\nchmod +x ~/tmp/run.sh",
];

const ALLOWED = [
	"SCREEN_OK=1 screencapture -x ~/tmp/a.png",
	"for i in 1 2; do SCREEN_OK=1 screencapture -x -D $i mon$i.png; done",
	"screencapture -o -x -l 997 a.png",
	'screencapture -oxl "$ID" a.png',
	"screencapture -l$ID a.png",
	"screencapture -x -R0,0,400,300 a.png",
	"screencapture -i a.png",
	"screencapture -h",
	"python3 -m http.server 0 --bind 127.0.0.1",
	"python3 -m http.server --help",
	"rg -n http.server scripts",
	'pgrep -fl "python3 -m http.server"',
	"echo python3 -m http.server 8000",
	"cat > README.md <<'E'\npython3 -m http.server 8000\nE",
	"~/repos/agent1/scripts/serve_dir site",
	"man screencapture",
	"rg -n screencapture docs",
	"echo 'screencapture -x a.png'",
	"himalaya message compose --to a@shop.example --save drafts",
	"himalaya message send --help",
	"himalaya envelope search send",
	"himalaya envelope search smtp",
	"himalaya -a Work message read 12",
	"rg -n himalaya message send.md",
	"echo 'himalaya message send'",
	"osascript -e 'tell application \"Mail\" to get name of accounts'",
	'rg -n "bookmarks.txt" ~/repos',
	"sed -i '' 's/a/b/' f.txt",
	'sed -i "" -E "s/a/b/" f.txt',
	"sed -i.bak 's/a/b/' f.txt",
	"sed -i .bak 's/a/b/' f.txt",
	"sed -n '1,5p' f.txt",
	"echo \"sed -i 's/a/b/' f\"",
	"rg -n 'sed -i' docs",
	"ssh build-box \"sed -i 's/a/b/' f\"",
	["python3 - <<'E'", "sed -i 's/a/b/' f", "E"].join("\n"),
	"grep -n foo file.txt",
	"grep -c foo file.txt",
	'git grep -n "pattern"',
	"xargs -r grep foo",
	'echo "never run grep -rn over your home"',
	"rg --files | grep -c test",
	"curl --max-time 20 https://example.com",
	"curl -fsSL --connect-timeout 5 https://example.com",
	"curl -m 20 https://example.com",
	"wget --timeout=60 https://example.com",
	// bounded test runs, and things that merely contain the word test
	"timeout 180 python3 -m pytest tests/",
	"timeout 900 swift test",
	// bounded inside a subshell: refused twice in one session, wrongly
	"cd tool && (timeout 55 swift test 2>&1 | tail -6); ./x",
	"cd tool &&timeout 55 swift test",
	"scripts/test",
	"~/.agents/skills/todo/scripts/test",
	"rg -n test ~/repos",
	"grep -c test file.txt",
	"rm -rf .build/test-artifacts",
	// a quoted mention and a heredoc body are data, not commands. Both blocked
	// real work on 2026-10-04: a quoted echo, and a note written through a
	// heredoc. A script built inside a heredoc can still hide a run; that false
	// negative is the price of never blocking note text.
	"rg -n 'pytest' ~/repos/agent1/harness/tests/test_lint.py | head -5",
	"echo '=== pytest test names ==='",
	[
		"python3 - <<'PY'",
		"import subprocess",
		'subprocess.run(["pytest", "tests/"])',
		"PY",
	].join("\n"),
	[
		"cat <<'EOF' > ~/tmp/scratch.sh",
		"grep -rn foo ~/repos",
		"EOF",
		"chmod +x ~/tmp/scratch.sh",
	].join("\n"),
	"timeout 180 python3 -m pytest tests/",
	// the safe forms of both, and a read from /tmp, which the rule allows
	"cat -v -e README.md",
	"cat -n README.md",
	"sed -n l README.md",
	"echo hi > ~/tmp/notes.txt",
	"python3 scripts/scan.py 2> ~/tmp/scan.err",
	"rg -n pattern /tmp/leftover.txt",
	"cat /tmp/leftover.txt | head -3",
	"python3 scripts/scan.py 2>&1 | tail -3",
	// the safe forms of both new shapes
	"ls -d ~/tmp/a ~/tmp/b 2>/dev/null || true",
	"ls -d ~/tmp/a ~/tmp/b 2>/dev/null; echo 'PLAN'",
	"if [ -d ~/tmp/a ]; then cd ~/tmp/a; fi",
	"ls -la helloapp_exe 2>/dev/null && ./helloapp_exe",
	"ls -la helloapp_exe 2>/dev/null && make helloapp_exe",
	"ls ~/repos/agent2/AGENTS.md 2>/dev/null || echo missing",
	// the print does not end the chain, so skipping it is the point: a header
	// before a run, a label before a count, and a step guarded by existence
	"ls -la helloapp_exe 2>/dev/null && echo '--- run ---' && ./helloapp_exe",
	"ls -la ~/repos/agent1/ 2>/dev/null && echo '---' && wc -l ~/repos/agent1/*.md 2>/dev/null",
	// a || in the same segment means the missing path is handled
	'ls -d ~/.Trash/elpa 2>/dev/null && echo "target exists - abort" || { mv ~/.emacs.d/elpa ~/.Trash/elpa && echo moved; }',
	"cp ~/Library/Application Support/Firefox/Profiles/x/cookies.sqlite ~/tmp/ff.sqlite && sqlite3 ~/tmp/ff.sqlite 'select 1'; rm -f ~/tmp/ff.sqlite",
	"cp ~/Library/Application Support/Firefox/Profiles/x/cookies.sqlite ~/backup/cookies.sqlite",
	"cp ~/Library/Application Support/Firefox/Profiles/x/prefs.js ~/tmp/prefs.js",
	// a hard link is no symlink, and ln -s quoted in an echo never runs
	"ln src dest",
	"ln -f src dest",
	"echo 'ln -s a b'",
	"find ~/.pi -type l",
];

for (const command of BLOCKED) {
	assert.notEqual(guardHit(command), null, `should block: ${command}`);
}
for (const command of ALLOWED) {
	assert.equal(guardHit(command), null, `should allow: ${command}`);
}
const grep = guardHit(BLOCKED[0]);
const curl = guardHit(BLOCKED[8]);
assert.equal(grep?.name, "recursive grep", grep);
assert.equal(curl?.name, "curl or wget with no maximum time", curl);
assert.match(grep?.fix ?? "", /rg -n/);
assert.match(curl?.fix ?? "", /--max-time 60/);

// the text the patterns read: quoted spans and heredoc bodies are gone
assert.ok(!executableText("echo 'pytest'").includes("pytest"), "quoted spans must be dropped");
assert.match(executableText("cat <<'EOF' > f\nbody\nEOF\nls"), /^cat <<.* > f\nls$/, "body and terminator go, the tail stays");
assert.equal(executableText("cat <<'EOF' > f\nunclosed"), "cat <<'' > f", "an unterminated heredoc swallows the rest");

// The user's own Chrome: every step goes through browse, with its card on.
const LISTING = "### Browsers\n- shop:\n  - status: open\n  - browser-type: chrome (attached)\n- test:\n  - status: open\n  - browser-type: chrome\n";
assert.deepEqual(attachedIn(LISTING), ["shop"]);
const pilot = (command: string, list = LISTING) => hiddenPilot(command, () => attachedIn(list));
for (const command of [
	"playwright-cli -s=shop --raw snapshot > a.yml",
	"S=shop; P(){ timeout 12 playwright-cli -s=$S --raw \"$@\"; }; P snapshot",
	"cd x && timeout 8 playwright-cli -s=shop click e4",
	"/opt/homebrew/bin/playwright-cli -s=$S eval 1",
]) assert.equal(pilot(command), "bare", command);
for (const command of [
	"export PW_FX_MS=0; B=~/repos/agent1/skills/browser-pilot/scripts/browse; $B -s shop -w 'why' click e1",
	"PW_FX_MS=0 ~/repos/agent1/skills/browser-pilot/scripts/browse -s shop -w 'why' find x",
]) assert.equal(pilot(command), "quiet", command);
for (const command of [
	"playwright-cli list", "timeout 8 playwright-cli list | tail -3", "playwright-cli --help | head", "playwright-cli -s=shop detach --close-tabs",
	"playwright-cli -s=test click e4", "playwright-cli open http://localhost:1 --browser=chrome", "playwright-cli click e4",
	"PW_FX_MS=0 scripts/browse -s test -w 'why' click e1", "scripts/browse -s shop -w 'why it is done here' click e1",
	"echo 'playwright-cli -s=shop click e1'", "rg playwright-cli docs", "cat > x <<'E'\nplaywright-cli -s=shop click e1\nE",
	"rg 'PW_FX_MS=0' skills/browser-pilot/scripts/browse",
]) assert.equal(pilot(command), null, command);
assert.equal(pilot("playwright-cli -s=$S click e1", "### Browsers\n"), null, "nothing is attached");

console.log(`command_guard ok: ${BLOCKED.length} blocked, ${ALLOWED.length} allowed`);

// each block cites its own evidence: a pytest block once cited the grep and curl numbers
{
	const pytest = commandBlock("python3 -m pytest tests/") ?? "";
	assert.match(pytest, /test run hung/);
	assert.doesNotMatch(pytest, /grep|curl/);
	// the fix names the typed command, bounded, not only another runner's
	assert.match(pytest, /^  timeout 180 python3 -m pytest tests\/$/m);
	assert.match(pytest, /timeout 180 pytest harness\/tests\/test_lint\.py/);
	const grep = commandBlock("grep -rn foo .") ?? "";
	assert.match(grep, /111s/);
	assert.doesNotMatch(grep, /curl/);
	for (const command of BLOCKED) {
		assert.equal(Boolean(guardHit(command)?.measured), true, command);
	}
}
// git mv into a directory that does not exist: git refuses, a set -e batch stops
{
	const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
	const { join } = await import("node:path");
	const { homedir } = await import("node:os");
	const root = mkdtempSync(join(homedir(), "tmp", "gitmv-"));
	try {
		mkdirSync(join(root, "docs"));
		writeFileSync(join(root, "a.md"), "");
		const blocked = [
			"git mv a.md new/a.md",
			"git mv -f a.md new/deep/a.md",
			`git -C ${root} mv a.md new/a.md`,
			"git mv a.md b.md new/",
			"mkdir -p other && git mv a.md new/a.md",
		];
		const allowed = [
			"git mv a.md b.md",
			"git mv a.md docs/a.md",
			"git mv a.md docs",
			"mkdir -p new && git mv a.md new/a.md",
			"mkdir -p new/deep && git mv a.md new/deep/a.md",
			`cd ${root}/docs && git mv x.md ../docs/x.md`,
			'git mv a.md "new dir/a.md"',
			"git mv a.md $DEST/a.md",
			"git status",
		];
		for (const command of blocked) {
			const hit = guardHit(command, root);
			assert.match(hit?.name ?? "", /^git mv into /, command);
			assert.match(hit?.fix ?? "", /mkdir -p /, command);
		}
		for (const command of allowed) {
			assert.equal(guardHit(command, root), null, command);
		}
		assert.match(commandBlock("git mv a.md new/a.md", root) ?? "", /mkdir -p new && git mv SRC new\/a\.md/);
		console.log(`git mv guard ok: ${blocked.length} blocked, ${allowed.length} allowed`);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

// a wildcard removal in ~/tmp, which every session shares
{
	const blocked = [
		"trash ~/tmp/sample.*",
		"/usr/bin/trash ~/tmp/sample.* 2>&1; rm -f ~/tmp/t1.txt",
		"rm -rf $HOME/tmp/run*",
		'rm -rf "$HOME"/tmp/run*/',
		"rm -f ~/tmp/*.txt",
		"cd ~/repos/x && sudo rm -r /Users/demo/tmp/a?",
		"if true; then rm -r ~/tmp/[ab]; fi",
	];
	const allowed = [
		"trash ~/tmp/sample.Ab12",
		"rm -f ~/tmp/run1/*.png",
		"rm -rf target/*",
		"ls -ld ~/tmp/sample.*",
		"rg -n trash ~/tmp/notes*",
		"echo 'rm -rf ~/tmp/*'",
		"cp ~/tmp/a* ~/tmp/run1/",
	];
	for (const command of blocked) {
		const hit = guardHit(command);
		assert.match(hit?.name ?? "", /^a wildcard removal/, command);
		assert.match(hit?.fix ?? "", /ls -ld .*tmp\//, command);
	}
	for (const command of allowed) assert.equal(guardHit(command), null, command);
	console.log(`tmp wildcard guard ok: ${blocked.length} blocked, ${allowed.length} allowed`);
}

// environment values: printed once, a secret stays in the transcript
{
	const blocked = [
		'env | rg -i "session|claude|codex|^pi_"',
		"env",
		"/usr/bin/env",
		"env | sort",
		"env 2>/dev/null",
		"env 2>&1 | head -5",
		"env > ~/tmp/env.txt",
		"env -u FOO",
		"env FOO=1",
		"FOO=1 env",
		"env # show it",
		"cd ~/x && env|grep TOKEN",
		"(env)",
		"sudo env",
		"env |\n  sort",
		"env | cut -d= -f2",
		"env | cut -d= -f1,2",
		"env | cut -d' ' -f1",
		"env | cut -d= -f1; env",
		"printenv",
		"printenv | rg PATH",
		"set",
		"set | rg BW",
		"printenv BW_SESSION",
		"printenv PATH GITHUB_TOKEN",
		"printenv DEMO_API_KEY | cut -d= -f1",
	];
	const allowed = [
		"env | cut -s -d= -f1 | rg -i session",
		"env | cut -d= -f1",
		"env | cut -d '=' -f 1 | sort",
		"env | rg -i session | cut -d= -f1",
		"env |\n  cut -d= -f1",
		"env | wc -l",
		"if env | rg -q '^FOO='; then echo yes; fi",
		"env >/dev/null",
		"env VAR=x cmd",
		'env VAR="a b" cmd --flag',
		"env -u FOO python3 x.py",
		"env \\\n  FOO=1 cmd",
		"env -i",
		"env -i PATH=/usr/bin cmd",
		"env --help",
		"printenv PATH",
		"printenv CLAUDE_CODE_SESSION_ID",
		"printenv BW_SESSION >/dev/null && echo set",
		"printenv BW_SESSION | wc -c",
		"set -e",
		"set -euo pipefail; ls",
		"set -- a b",
		"rg -n env docs",
		"echo 'env | sort'",
		"cat .env.example",
		'if [ -n "$BW_SESSION" ]; then echo set; else echo unset; fi',
	];
	for (const command of blocked) {
		const hit = guardHit(command);
		assert.match(hit?.name ?? "", /^(a listing of environment values|printing the secret)/, command);
		// the steer itself must pass the guard
		for (const line of (hit?.fix ?? "").split("\n").slice(1)) assert.equal(guardHit(line), null, line);
	}
	for (const command of allowed) assert.equal(guardHit(command), null, command);
	console.log(`environment guard ok: ${blocked.length} blocked, ${allowed.length} allowed`);
}

// A plugin test session must not load the user's real rules and data.
{
	const blocked = [
		'claude --plugin-dir ~/demo/mod "make 3 tasks"',
		"claude --model haiku --plugin-dir=~/demo/mod",
		"cd ~/tmp/x && claude -p hi --plugin-dir ~/demo/mod",
		"rex run --focus=false --json -- claude --model haiku --plugin-dir ~/demo/mod",
		'J=$(rex run -c ~/tmp/x -- claude --plugin-dir ~/demo/mod "hi"); echo "$J"',
		"J=$(claude -p hi --plugin-dir ~/demo/mod)",
		"timeout 50 claude -p hi --plugin-dir ~/demo/mod",
		"FOO=1 /opt/homebrew/bin/claude --plugin-dir ~/demo/mod",
		"claude --model haiku \\\n  --plugin-dir ~/demo/mod",
	];
	const allowed = [
		"claude --restricted --strict-mcp-config --plugin-dir ~/demo/mod",
		"claude --plugin-dir ~/demo/mod --restricted",
		"claude",
		'claude --model haiku "hi"',
		"claude plugin test ~/demo/mod",
		"claude plugin validate ~/demo/mod",
		"claude --help | rg -- --plugin-dir",
		"rg -n claude --plugin-dir docs",
		"echo 'claude --plugin-dir ~/demo/mod'",
		"cat > note.md <<'E'\nclaude --plugin-dir ~/demo/mod\nE",
	];
	for (const command of blocked) {
		const hit = guardHit(command);
		assert.match(hit?.name ?? "", /^a plugin test session/, command);
		assert.equal(guardHit((hit?.fix ?? "").split("\n")[1]), null, command);
	}
	for (const command of allowed) assert.equal(guardHit(command), null, command);
	console.log(`plugin test guard ok: ${blocked.length} blocked, ${allowed.length} allowed`);
}

// mkdir -p joins a folder in ~/tmp that was there before the session, and the
// cleanup at the end then takes files the session never made.
{
	const dir = mkdtempSync(join(tmpdir(), "guard-"));
	for (const name of ["ts", "empty", "keep", "mine"]) mkdirSync(join(dir, name));
	for (const name of ["ts", "keep", "mine"]) writeFileSync(join(dir, name, "a.md"), "x");
	const before = ["empty", "gone", "keep", "ts"]; // `mine` came after the start
	const blocked = [
		"mkdir -p ~/tmp/ts; python3 x.py > ~/tmp/ts/t.txt",
		"cd ~/repos/demo && mkdir -p $HOME/tmp/ts",
		"mkdir -p ~/tmp/ts/run1",
		"mkdir -m 700 --parents ~/tmp/new ~/tmp/ts",
		"D=~/tmp/ts; mkdir -p $D; cd $D",
		'D=$HOME/tmp/ts\nmkdir -p "$D"',
		"L=~/tmp/ts && mkdir -p ${L}/out",
	];
	const allowed = [
		"mkdir -p ~/tmp/mine",
		"mkdir -p ~/tmp/new",
		"mkdir -p ~/tmp/empty",
		"mkdir -p ~/tmp/gone",
		"mkdir -p ~/tmp/keep/x",
		"mkdir -p ~/tmp",
		"mkdir ~/tmp/ts", // fails by itself when the folder is there
		"mkdir -p ~/repos/demo/tmp/ts",
		"D=$(mktemp -d ~/tmp/ts.XXXX); mkdir -p $D/out",
		"echo 'mkdir -p ~/tmp/ts'",
		"ls ~/tmp/ts",
		"cat > a.md <<'E'\nmkdir -p ~/tmp/ts\nE",
	];
	for (const command of blocked) assert.equal(reusedScratch(command, before, dir), "ts", command);
	for (const command of allowed) assert.equal(reusedScratch(command, before, dir), null, command);
	rmSync(dir, { recursive: true });
	console.log(`scratch folder guard ok: ${blocked.length} blocked, ${allowed.length} allowed`);
}

// macOS sed has no \b: the edit matches nothing and still exits 0.
if (process.platform === "darwin") {
	const blocked = [
		// the call that left 3 task notes unchanged
		'for i in a b; do show $i | sed -E "s/\\b(52e3dec|fe1c460)\\b/$new/g" > $i.new; done',
		"sed -i '' -E 's/\\bhalf\\b/extent/g; s/x/y/' a.wgsl",
		"cd x && /usr/bin/sed 's/\\bin//' f",
		"fd -e md | xargs sed -n '/\\bfoo/p'",
	];
	const allowed = [
		"sed -E 's/[[:<:]]word[[:>:]]/new/g' FILE",
		"gsed -E 's/\\bword\\b/new/g' FILE",
		"sed -n 1,50p a.py; rg -n '\\bfoo' a.py",
		"sed -n 1,50p a.py | rg '\\bfoo'",
		"rg -n 'sed \\bfoo' docs",
		"ssh build-box \"sed 's/\\bfoo//' f\"",
		"cat > n.md <<'E'\nsed 's/\\bfoo//' f\nE",
	];
	for (const command of blocked) {
		const hit = guardHit(command);
		assert.match(hit?.name ?? "", /^sed with/, command);
		for (const line of (hit?.fix ?? "").split("\n").slice(1)) assert.equal(guardHit(line), null, line);
	}
	for (const command of allowed) assert.equal(guardHit(command), null, command);
	console.log(`sed guard ok: ${blocked.length} blocked, ${allowed.length} allowed`);
}

// rg, cat and wc wait for ever on a stdin that nobody writes to.
{
	const blocked = [
		// the call that hung for 58 minutes, and the 120 s one
		'browse snap; f=$(ls -t .pages/*.yml|head -1); echo $f; wc -l $f; rg -n x $f | head',
		"rg -n PATTERN --no-heading | rg foo",
		"cd ~/repos/shop && rg -i -g '*.md' foo",
		"rg -e foo -e bar",
		"f=$(fd notes | tail -1); cat ${f}",
		"timeout 20 rg foo; echo done",
		"cat > notes.txt",
		"wc -l",
	];
	const allowed = [
		"cmd | rg foo", "rg foo src", "rg foo .", "rg --files | wc -l", "rg -e foo src", "rg -A 3 -g '*.md' foo docs", "rg --type-list",
		"cat <<'E' > a.md\nrg foo\nE", "wc -l < a.md", "cat a.md | wc -l", 'f=$(ls | head -1); wc -l "$f"', 'f=$(ls | head -1); [ -n "$f" ] && wc -l $f',
		"D=$(mktemp); cat $D", "F=$(find src -name '*.py'); rg -n foo $F", "f=a.md; cat $f", "ls | while read f; do cat; done", "(cd x; cat) < a.md", "echo 'rg foo'", "xargs rg foo < list",
		"r(){ cat; }; ls | r", "cat *.md", "n=$(rg -c foo a.md); echo $n", "rg foo a.md 2>&1 | head", "rg foo a.md & rg bar b.md & wait", "# rg foo\nls",
	];
	for (const command of blocked) {
		const hit = guardHit(command);
		assert.match(hit?.name ?? "", /for ever/, command);
		assert.equal(guardHit((hit?.fix ?? "").split("\n")[1]), null, "the fix itself must pass");
	}
	for (const command of allowed) assert.equal(guardHit(command), null, command);
	console.log(`waiting for input guard ok: ${blocked.length} blocked, ${allowed.length} allowed`);
}

// Arcadia's live database is read through its CLI; a copy may be opened.
{
	const live = "~/.local/share/arcadia/arcadia.db";
	const blocked = [
		`python3 - <<'E'\nimport sqlite3,os\nd=sqlite3.connect("file:"+os.path.expanduser("${live}")+"?mode=ro",uri=True)\nE`,
		`cat > ~/tmp/tr.py <<'E'\nimport sqlite3,os\np = os.path.expanduser("${live}")\nd = sqlite3.connect(p)\nE\npython3 ~/tmp/tr.py`,
		`sqlite3 ${live} .tables`,
		`cd ~/tmp && timeout 20 sqlite3 -readonly "$HOME/.local/share/arcadia/arcadia.db" 'select 1'`,
		`F=${live}; sqlite3 "$F" .schema`,
	];
	const allowed = [
		`ls -la ${live}`, "arcadia --json list prospects", `cp ${live} ~/tmp/a.db; sqlite3 ~/tmp/a.db .tables`,
		`D=$(mktemp -d ~/tmp/x.XXXX) && cp ${live} "$D"/a.db && sqlite3 "$D"/a.db .tables`,
		`sqlite3 ~/tmp/keep/arcadia-2026-12-24.db .tables; ls ${live}`, `sqlite3 ${live}.bak .tables`,
		`python3 - <<'E'\nimport sqlite3\nd=sqlite3.connect("t.db")\nprint("${live}")\nE`,
		`rg -n 'sqlite3 ${live}' docs`, `cat > n.md <<'E'\nsqlite3 ${live}\nE`,
		"sqlite3 ~/.local/share/task-router-2/shared.db .tables",
	];
	for (const command of blocked) {
		const hit = guardHit(command);
		assert.match(hit?.name ?? "", /Arcadia/, command);
		for (const line of (hit?.fix ?? "").split("\n").filter((l) => l.startsWith("  "))) assert.equal(guardHit(line), null, line);
	}
	for (const command of allowed) assert.equal(guardHit(command), null, command);
	console.log(`arcadia database guard ok: ${blocked.length} blocked, ${allowed.length} allowed`);
}
