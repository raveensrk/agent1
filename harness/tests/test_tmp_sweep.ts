/**
 * check for tmp_sweep.ts, on a fake tmp folder. Jev and the Trash are stubs:
 * no network, nothing moved. Run:
 *   timeout 60 node --experimental-strip-types harness/tests/test_tmp_sweep.ts
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Ask, candidates, list, mentions, snapshot, sweep, toolInputs, TRASH_AT } from "../extensions/tmp_sweep.ts";

const root = mkdtempSync(join(homedir(), "tmp", "tmp_sweep_test_"));
const dir = join(root, "tmp");
mkdirSync(dir);
const log = join(root, "log.jsonl");
const H = homedir();

// before the session: an old file another session also uses
writeFileSync(join(dir, "old.txt"), "x");
const before = snapshot(dir);

// during: this session makes some, another session makes one
for (const f of ["spike", "notes-copy", "keep", "wt", "backup.rec", "probe.sh", "other-session.txt", "nojev.txt"]) {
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
	JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: `ls ~/tmp: other-session.txt notes` }] } }),
	"not json",
].join("\n");

// tool inputs: only the assistant's calls
const inputs = toolInputs(transcript);
assert.equal(inputs.length, 8);

// mentions: by path, by $HOME, and by bare name beside ~/tmp; a prefix is not a match
assert.equal(mentions(inputs, "spike").length, 1);
assert.equal(mentions(inputs, "old.txt").length, 1);
assert.equal(mentions(inputs, "backup.rec").length, 1);
assert.equal(mentions(inputs, "notes").length, 0);
assert.equal(mentions(inputs, "other-session.txt").length, 0);

// candidates: new, named, not kept, no .git
const cands = candidates(before, snapshot(dir), inputs, dir).sort();
assert.deepEqual(cands, ["backup.rec", "nojev.txt", "notes-copy", "probe.sh", "spike"]);

// sweep: Jev says scratch for spike, notes-copy and probe.sh; keep for the backup; no answer for nojev
const order: string[] = [];
const ask: Ask = async (body) => {
	const state = (body as { state: Record<string, string> }).state;
	const out: Record<string, number> = {};
	for (const [k, v] of Object.entries(state)) {
		const name = v.split("\n")[0].replace(/^(file|folder) ~\/tmp\//, "");
		order.push(name);
		if (name === "nojev.txt") continue;
		out[k] = name === "backup.rec" ? 0.2 : name === "probe.sh" ? TRASH_AT : 0.97;
	}
	return out;
};
const trashed: string[] = [];
const decisions = await sweep("s1", before, transcript, { dir, ask, trash: (p) => (trashed.push(p), true), log });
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
await sweep("s2", before, transcript, { dir, ask: async () => null, trash: (p) => (none.push(p), true), log });
assert.equal(none.length, 0);

// a failed trash is reported as kept
const failed = await sweep("s3", before, transcript, { dir, ask, trash: () => false, log });
assert.equal(failed.filter((d) => d.trashed).length, 0);

// nothing new: no log line
const lines = readFileSync(log, "utf8").trim().split("\n").length;
await sweep("s4", snapshot(dir), transcript, { dir, ask, log });
assert.equal(readFileSync(log, "utf8").trim().split("\n").length, lines);

rmSync(root, { recursive: true, force: true });
console.log("tmp_sweep: all checks pass");
