/**
 * check for tmp_sweep.ts, on a fake tmp folder. Jev and the Trash are stubs:
 * no network, nothing moved. Run:
 *   timeout 60 node --experimental-strip-types harness/tests/test_tmp_sweep.ts
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
	type Ask,
	candidates,
	CHUNK,
	list,
	mentions,
	notice,
	snapshot,
	sweep,
	toolInputs,
	TRASH_AT,
	writes,
} from "../extensions/tmp_sweep.ts";

const root = mkdtempSync(join(homedir(), "tmp", "tmp_sweep_test_"));
const dir = join(root, "tmp");
mkdirSync(dir);
const log = join(root, "log.jsonl");
const H = homedir();

// before the session: an old file another session also uses
writeFileSync(join(dir, "old.txt"), "x");
const before = snapshot(dir);

// during: this session makes some, another session makes one
for (const f of ["spike", "notes-copy", "keep", "wt", "backup.rec", "probe.sh", "other-session.txt", "nojev.txt", "read-only.txt", "mk.a1B2c3", "newdir"]) {
	if (f.includes(".")) writeFileSync(join(dir, f), "x");
	else mkdirSync(join(dir, f));
}
mkdirSync(join(dir, "wt", ".git"));
writeFileSync(join(dir, "notes"), "x"); // a prefix of notes-copy, never named

const call = (input: object) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", input }] } });
const transcript = [
	call({ command: "mkdir -p ~/tmp/spike && cd ~/tmp/spike && zig build" }),
	call({ command: `git clone ~/repos/notes ${H}/tmp/notes-copy` }),
	call({ command: "cp data.rec ~/tmp/keep/data.rec" }),
	call({ command: "git worktree add ~/tmp/wt" }),
	call({ command: "cd ~/tmp && cp ~/repos/x/data.rec backup.rec" }),
	call({ file_path: `${H}/tmp/probe.sh`, content: "echo hi" }),
	call({ command: "cat $HOME/tmp/old.txt" }),
	call({ command: "touch ~/tmp/nojev.txt" }),
	call({ command: "cd ~/tmp && cat read-only.txt 2>/dev/null" }),
	call({ command: "mktemp -d ~/tmp/mk.XXXXXX" }),
	call({ file_path: `${H}/tmp/newdir/a.txt`, old_string: "a", new_string: "b" }),
	JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: `ls ~/tmp: other-session.txt notes` }] } }),
	"not json",
].join("\n");

// tool inputs: only the assistant's calls
const inputs = toolInputs(transcript);
assert.equal(inputs.length, 11);

// mentions: by path, by $HOME, and by bare name beside ~/tmp; a prefix is not a match
assert.equal(mentions(inputs, "spike").length, 1);
assert.equal(mentions(inputs, "old.txt").length, 1);
assert.equal(mentions(inputs, "backup.rec").length, 1);
assert.equal(mentions(inputs, "notes").length, 0);
assert.equal(mentions(inputs, "other-session.txt").length, 0);

// candidates: new, named, not kept, no .git
const cands = candidates(before, snapshot(dir), inputs, dir).sort();
// read-only.txt is named only by a read: not a candidate
assert.deepEqual(cands, ["backup.rec", "mk.a1B2c3", "newdir", "nojev.txt", "notes-copy", "probe.sh", "spike"]);

// writes: Write/Edit and write signs; a read, or 2>/dev/null alone, is not
assert.equal(writes(JSON.stringify({ command: "cat ~/tmp/a 2>/dev/null" })), false);
assert.equal(writes(JSON.stringify({ command: "ls ~/tmp >&2" })), false);
assert.equal(writes(JSON.stringify({ file_path: "/x" })), false);
for (const c of ["echo > ~/tmp/a", "curl -o ~/tmp/a u", "tar -xzf f -C ~/tmp/a", "tar xf f", "rsync a ~/tmp/b", "git clone u ~/tmp/c"])
	assert.equal(writes(JSON.stringify({ command: c })), true, c);

// mktemp templates: 3+ X match the same count of letters or digits
const tpl = [JSON.stringify({ command: "mktemp -d ~/tmp/run.XXXXXX" }), JSON.stringify({ command: "cd ~/tmp && mktemp fooXXXX" })];
assert.equal(mentions(tpl, "run.a1B2c3").length, 1);
assert.equal(mentions(tpl, "run.a1B2c").length, 0);
assert.equal(mentions(tpl, "run.a1B2c3d").length, 0);
assert.equal(mentions(tpl, "run.a1-2c3").length, 0);
assert.equal(mentions(tpl, "foo9Zq1").length, 1);
assert.equal(mentions([JSON.stringify({ command: "touch ~/tmp/aXX" })], "abc").length, 0);

// sweep: Jev says scratch for spike, notes-copy and probe.sh; keep for the backup; no answer for nojev
const order: string[] = [];
const ask: Ask = async (body) => {
	const state = (body as { state: Record<string, string> }).state;
	const out: Record<string, number> = {};
	for (const [k, v] of Object.entries(state)) {
		const name = v.split("\n")[0].replace(/^(file|folder) ~\/tmp\//, "");
		order.push(name);
		if (name === "nojev.txt") continue;
		out[k] = name === "backup.rec" ? 0.2 : name === "probe.sh" ? TRASH_AT : name === "spike" || name === "notes-copy" ? 0.97 : 0.1;
	}
	return out;
};
const trashed: string[] = [];
const decisions = await sweep("s1", before, transcript, { dir, ask, trash: (ps) => (trashed.push(...ps), ps), log });
assert.deepEqual(trashed.map((p) => p.slice(dir.length + 1)).sort(), ["notes-copy", "probe.sh", "spike"]);
const byName = Object.fromEntries(decisions.map((d) => [d.name, d]));
assert.equal(byName["backup.rec"].trashed, false);
assert.equal(byName["nojev.txt"].p, null);
assert.equal(byName["nojev.txt"].trashed, false);
assert.match(readFileSync(log, "utf8"), /"session":"s1"/);
assert.match(list(5, log), /trashed: .*spike/);
assert.match(list(5, log), /kept: .*backup\.rec \(0\.20\)/);

// Jev down: nothing is trashed
const none: string[] = [];
await sweep("s2", before, transcript, { dir, ask: async () => null, trash: (ps) => (none.push(...ps), ps), log });
assert.equal(none.length, 0);

// a failed trash is reported as kept
const failed = await sweep("s3", before, transcript, { dir, ask, trash: () => [], log });
assert.equal(failed.filter((d) => d.trashed).length, 0);

// a partial trash: only the paths returned count as trashed
const part = await sweep("s3b", before, transcript, { dir, ask, trash: (ps) => ps.filter((p) => p.endsWith("spike")), log });
assert.deepEqual(part.filter((d) => d.trashed).map((d) => d.name), ["spike"]);

// chunks: 120 candidates make 3 requests, asked in parallel; a chunk with no answer keeps its files
const big = join(root, "big");
mkdirSync(big);
const many = Array.from({ length: 120 }, (_, i) => `f${i}.txt`);
for (const f of many) writeFileSync(join(big, f), "x");
const bigT = many.map((f) => call({ command: `touch ~/tmp/${f}` })).join("\n");
let calls = 0;
let inFlight = 0;
let maxInFlight = 0;
const chunked: Ask = async (body) => {
	const n = ++calls;
	inFlight++;
	maxInFlight = Math.max(maxInFlight, inFlight);
	await new Promise((r) => setTimeout(r, 20));
	inFlight--;
	if (n === 2) return null;
	const keys = Object.keys((body as { state: object }).state);
	assert.ok(keys.length <= CHUNK);
	return Object.fromEntries(keys.map((k) => [k, 0.99]));
};
let trashCalls = 0;
const bigD = await sweep("s5", [], bigT, { dir: big, ask: chunked, trash: (ps) => (trashCalls++, ps), log });
assert.equal(calls, 3);
assert.equal(maxInFlight, 3);
assert.equal(trashCalls, 1);
assert.equal(bigD.filter((d) => d.trashed).length, 120 - CHUNK);
assert.equal(bigD.filter((d) => d.p === null).length, CHUNK);

// notice: the last sweep, another session's, shown once; never for its own session
const nlog = join(root, "n.jsonl");
const shown = join(root, "shown");
writeFileSync(nlog, `${JSON.stringify({ date: "d1", session: "old", decisions: [{ name: "a", p: 0.95, trashed: true }, { name: "b", p: 0.1, trashed: false }] })}\n`);
assert.equal(notice("old", nlog, shown), null);
assert.match(notice("new", nlog, shown) ?? "", /moved 1 to the Trash: a \(/);
assert.equal(notice("new2", nlog, shown), null);
writeFileSync(nlog, `${JSON.stringify({ date: "d2", session: "x", decisions: [{ name: "b", p: 0.1, trashed: false }] })}\n`);
assert.equal(notice("new3", nlog, shown), null);
const twelve = Array.from({ length: 12 }, (_, i) => ({ name: `f${i}`, p: 0.95, trashed: true }));
writeFileSync(nlog, `${JSON.stringify({ date: "d3", session: "y", decisions: twelve })}\n`);
assert.match(notice("new4", nlog, shown) ?? "", /moved 12 to the Trash: f0, f1, f2, f3, f4, and 7 more \(/);

// nothing new: no log line
const lines = readFileSync(log, "utf8").trim().split("\n").length;
await sweep("s4", snapshot(dir), transcript, { dir, ask, log });
assert.equal(readFileSync(log, "utf8").trim().split("\n").length, lines);

rmSync(root, { recursive: true, force: true });
console.log("tmp_sweep: all checks pass");
