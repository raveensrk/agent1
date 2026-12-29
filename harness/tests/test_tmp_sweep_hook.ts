/**
 * check for hook.ts tmp-start and tmp-sweep, run as a child process with HOME
 * in a temp folder and no TYPESAFE_API_KEY, so Jev never answers and nothing
 * is trashed (trashing is covered in test_tmp_sweep.ts). Run:
 *   timeout 60 node --experimental-strip-types harness/tests/test_tmp_sweep_hook.ts
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const HOOK = new URL("../hook.ts", import.meta.url).pathname;
const home = mkdtempSync(join(homedir(), "tmp", "tmp_sweep_hook_test_"));
const tmp = join(home, "tmp");
mkdirSync(tmp);
const env = { ...process.env, HOME: home };
delete env.TYPESAFE_API_KEY;
const state = join(home, ".local/state/agent1");

function run(command: string, stdin: string) {
	const r = spawnSync("node", ["--experimental-strip-types", "--no-warnings", HOOK, command], {
		input: stdin,
		env,
		encoding: "utf8",
		timeout: 20000,
	});
	return { code: r.status, out: r.stdout };
}

// tmp-start twice keeps the first snapshot
writeFileSync(join(tmp, "before.txt"), "x");
const start = JSON.stringify({ session_id: "s1", hook_event_name: "SessionStart" });
assert.equal(run("tmp-start", start).code, 0);
const snap = join(state, "sessions/s1.tmp.json");
assert.deepEqual(JSON.parse(readFileSync(snap, "utf8")).before, ["before.txt"]);
writeFileSync(join(tmp, "made.txt"), "x");
assert.equal(run("tmp-start", start).code, 0);
assert.deepEqual(JSON.parse(readFileSync(snap, "utf8")).before, ["before.txt"]);

// the guard refuses a mkdir -p into a folder from before the start, not into one made since
mkdirSync(join(tmp, "old"));
writeFileSync(join(tmp, "old", "a.md"), "x");
assert.equal(run("tmp-start", JSON.stringify({ session_id: "s3" })).code, 0);
mkdirSync(join(tmp, "new"));
writeFileSync(join(tmp, "new", "a.md"), "x");
const mkdirCall = (session: string, name: string) =>
	run("guard", JSON.stringify({ session_id: session, tool_name: "Bash", cwd: home, tool_input: { command: `mkdir -p ~/tmp/${name}` } })).code;
assert.equal(mkdirCall("s3", "old"), 2);
assert.equal(mkdirCall("s3", "new"), 0);
assert.equal(mkdirCall("no-start", "old"), 0);

// tmp-sweep with garbage stdin, no snapshot, or a missing transcript exits 0
const transcript = join(home, "t.jsonl");
assert.equal(run("tmp-sweep", "not json").code, 0);
assert.equal(run("tmp-sweep", JSON.stringify({ session_id: "nosnap", transcript_path: transcript })).code, 0);
assert.equal(run("tmp-sweep", JSON.stringify({ session_id: "s1", transcript_path: join(home, "gone.jsonl") })).code, 0);
assert.equal(existsSync(join(state, "tmp_sweep.jsonl")), false);

// no key: everything is kept and logged as "no answer"
const call = { type: "assistant", message: { content: [{ type: "tool_use", input: { command: "touch ~/tmp/made.txt" } }] } };
writeFileSync(transcript, `${JSON.stringify(call)}\n`);
assert.equal(run("tmp-sweep", JSON.stringify({ session_id: "s1", transcript_path: transcript })).code, 0);
assert.ok(existsSync(join(tmp, "made.txt")));
assert.match(run("tmp-list", "").out, /kept: made\.txt \(no answer\)/);

// the notice: another session's sweep that trashed some, shown once and only once
const log = join(state, "tmp_sweep.jsonl");
const entry = { date: "2026-12-17T00:00:00Z", session: "s1", decisions: [{ name: "spike", p: 0.97, trashed: true }] };
writeFileSync(log, `${JSON.stringify(entry)}\n`);
assert.equal(run("tmp-start", start).out, "");
const first = run("tmp-start", JSON.stringify({ session_id: "s2" })).out;
const ctx = JSON.parse(first).hookSpecificOutput;
assert.equal(ctx.hookEventName, "SessionStart");
assert.equal(ctx.additionalContext.split("\n").length, 1);
assert.match(ctx.additionalContext, /^Last session's tmp sweep moved 1 to the Trash: spike \(/);
assert.equal(run("tmp-start", JSON.stringify({ session_id: "s2" })).out, "");
assert.equal(run("tmp-start", JSON.stringify({ session_id: "s3" })).out, "");

rmSync(home, { recursive: true, force: true });
console.log("tmp_sweep hook: all checks pass");
