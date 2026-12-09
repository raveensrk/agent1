/**
 * check for prompt_check.ts. Jev is a stub here: no network. Run:
 *   timeout 60 node --experimental-strip-types harness/tests/test_prompt_check.ts
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
	type Ask,
	check,
	decide,
	hashOf,
	lastClaudeReply,
	NO,
	payload,
	readEnabled,
	REPLY_CAP,
	skipped,
	writeEnabled,
} from "../extensions/prompt_check.ts";

const tmp = mkdtempSync(join(homedir(), "tmp", "prompt_check_"));
const clear: Ask = async () => ({ goal_stated: 0.9, target_named: 0.8, single_ask: 0.95 });
const vague: Ask = async () => ({ goal_stated: 0.1, target_named: 0.5, single_ask: 0.9 });
const down: Ask = async () => null;
let calls = 0;
const counting: Ask = async (body) => {
	calls++;
	return clear(body);
};

// switch: off when absent, then follows writes
const sw = join(tmp, "switch.json");
assert.equal(readEnabled(sw), false);
writeEnabled(true, sw);
assert.equal(readEnabled(sw), true);
writeEnabled(false, sw);
assert.equal(readEnabled(sw), false);

// commands skip, without calling Jev
assert.ok(skipped("/next") && skipped("! git status") && skipped("  "));
assert.ok(!skipped("fix the login bug in app.ts"));
assert.equal((await check("/all-done", "", "", counting)).kind, "skip");
assert.equal(calls, 0);

// first prompt: no reply in state, no mid-session question
const first = payload("fix it", "") as { state: Record<string, string>; questions: Record<string, unknown> };
assert.deepEqual(Object.keys(first.state), ["prompt"]);
assert.ok(!("fits_reply" in first.questions));
const mid = payload("A", "Pick one: A. red B. blue") as typeof first;
assert.equal(mid.state.last_reply, "Pick one: A. red B. blue");
assert.ok("fits_reply" in mid.questions);

// a long reply keeps its end
const long = `${"x".repeat(REPLY_CAP)}END`;
const cut = (payload("A", long) as typeof first).state.last_reply;
assert.equal(cut.length, REPLY_CAP);
assert.ok(cut.endsWith("END"));

// only a clear no blocks; the unsure band passes
assert.equal(decide({ goal_stated: NO, target_named: 0.5 }).kind, "pass");
const v = await check("fix it", "", "", vague);
assert.equal(v.kind, "block");
if (v.kind === "block") {
	assert.deepEqual(v.failed, ["goal_stated"]);
	assert.match(v.message, /What should be done/);
	assert.match(v.message, /Send the same prompt again/);
}
assert.equal((await check("fix the login bug in app.ts", "", "", clear)).kind, "pass");

// the same text sent again passes, a different one is checked
assert.equal((await check("fix it", "", hashOf("fix it "), vague)).kind, "skip");
assert.equal((await check("fix that", "", hashOf("fix it"), vague)).kind, "block");

// Jev down: offline, never a block
assert.equal((await check("fix it", "", "", down)).kind, "offline");

// transcript: last main-thread assistant text, skipping tool calls and sidechains
const t = [
	{ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Pick A or B?" }] } },
	{ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", name: "Bash" }] } },
	{ type: "assistant", isSidechain: true, message: { role: "assistant", content: [{ type: "text", text: "sub" }] } },
	{ type: "user", message: { role: "user", content: "x" } },
	"not json",
]
	.map((e) => (typeof e === "string" ? e : JSON.stringify(e)))
	.join("\n");
assert.equal(lastClaudeReply(t), "Pick A or B?");
assert.equal(lastClaudeReply(""), "");

rmSync(tmp, { recursive: true, force: true });
console.log("prompt_check: all pass");
