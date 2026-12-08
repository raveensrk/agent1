/**
 * check for reply_width, and for `hook.ts width`. Run:
 *   node --experimental-strip-types harness/tests/test_reply_width.ts
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { judge, LIMIT, MAX_REWRITES, oneTokenOverflow, step, wideLines, width } from "../extensions/reply_width.ts";

const HOOK = join(dirname(fileURLToPath(import.meta.url)), "..", "hook.ts");
const long = (n: number) => Array.from({ length: n }, () => "word").join(" "); // 5n - 1 characters

// width counts characters, not bytes
assert.equal(width("naïve ✅"), 7);

// a line at the limit passes, one past it does not
assert.equal(wideLines("x".repeat(LIMIT)).length, 0);
assert.deepEqual(wideLines(`short\n${long(20)}`).map((w) => [w.line, w.width, w.kind]), [[2, 99, "prose"]]);

// a table row is named as a table
assert.equal(wideLines(`| a | ${long(20)} |`)[0].kind, "table");

// exempt: text shown as it is, in a fenced or an indented code block
assert.equal(wideLines(`\`\`\`text\n${long(30)}\n\`\`\`\n`).length, 0);
assert.equal(wideLines(`1. Step:\n\n   ~~~sh\n   ${long(30)}\n   ~~~\n`).length, 0);
assert.equal(wideLines(`Output:\n\n    ${long(30)}\n\nDone.`).length, 0);
assert.equal(wideLines(`\`\`\`\ncode\n\`\`\`\n${long(30)}`).length, 1, "a closed fence exempts nothing after it");
assert.equal(wideLines(`- item\n    - ${long(30)}`).length, 1, "a nested list item is not a code block");

// exempt: one unbreakable last token
const url = `https://example.com/${"a".repeat(90)}`;
assert.ok(oneTokenOverflow(`See ${url}`));
assert.ok(oneTokenOverflow(`${long(14)} /home/demo/${"dir/".repeat(8)}file.md`));
assert.ok(!oneTokenOverflow(long(20)), "an ordinary word can move to the next line");
assert.ok(!oneTokenOverflow(`${long(20)} ${url}`), "the text before the token is already too wide");

// judge: pass, then rewrite with the lines and the fix, then show
assert.deepEqual(judge("fine", 0), { kind: "pass" });
const sent = judge(`ok\n${long(20)}\n| a | ${long(20)} |`, 0);
assert.equal(sent.kind, "rewrite");
assert.match(sent.kind === "rewrite" ? sent.reason : "", /^reply width: 2 lines are over 80 characters\.\n- line 2, 99 characters, prose: word[\s\S]*- table: split it[\s\S]*fenced code block[\s\S]*send it again/);
assert.doesNotMatch((judge(long(20), 0) as { reason: string }).reason, /table/, "no table advice without a table");
assert.deepEqual(judge(long(20), MAX_REWRITES), { kind: "show", warning: "⚠️ width: 1 line is over 80 characters" });
assert.match((judge(Array.from({ length: 12 }, () => long(20)).join("\n"), 0) as { reason: string }).reason, /- and 4 more/);

// tablesOnly: wide prose is let through, a wide table is not
assert.deepEqual(judge(long(20), 0, true), { kind: "pass" });
const table = judge(`${long(20)}\n| a | ${long(20)} |`, 0, true) as { reason: string };
assert.match(table.reason, /^reply width: 1 line is over 80 characters\.\n- line 2, /);
assert.doesNotMatch(table.reason, /prose and list items/);

// step: the count rises on a rewrite and resets on anything else
assert.equal(step(long(20), 0).rewrites, 1);
assert.equal(step("fine", 2).rewrites, 0);
assert.equal(step(long(20), MAX_REWRITES).rewrites, 0);

// hook.ts width: blocks twice in a row, then shows; a good reply is quiet and resets the count
const dir = mkdtempSync(join(homedir(), "tmp", "reply-width-"));
const run = (reply: string | null) =>
	spawnSync("node", ["--experimental-strip-types", "--no-warnings", HOOK, "width"], {
		input: JSON.stringify({ session_id: "w", last_assistant_message: reply }),
		encoding: "utf8",
		env: { ...process.env, HOME: dir },
	});
try {
	assert.equal(run("fine").stdout, "");
	assert.equal(run(null).stdout, "");
	for (const turn of [1, 2]) assert.equal(JSON.parse(run(long(20)).stdout).decision, "block", `wide reply ${turn} goes back`);
	assert.equal(JSON.parse(run(long(20)).stdout).systemMessage, "⚠️ width: 1 line is over 80 characters");
	assert.equal(JSON.parse(run(long(20)).stdout).decision, "block", "the count starts again after a shown reply");
	assert.equal(run("fine").status, 0);
	assert.equal(JSON.parse(run(long(20)).stdout).decision, "block");
	// the painter installed and on: prose passes, a table still goes back; switched off: prose goes back again
	mkdirSync(join(dir, ".local/bin"), { recursive: true });
	writeFileSync(join(dir, ".local/bin/agent1-paint"), "");
	assert.equal(run(long(20)).stdout, "", "the painter wraps prose");
	assert.equal(JSON.parse(run(`| a | ${long(20)} |`).stdout).decision, "block", "a wide table goes back");
	mkdirSync(join(dir, ".local/state/agent1"), { recursive: true });
	writeFileSync(join(dir, ".local/state/agent1/paint.json"), '{"enabled": false}');
	assert.equal(JSON.parse(run(long(20)).stdout).decision, "block", "painter off: prose goes back");
} finally {
	rmSync(dir, { recursive: true, force: true });
}
console.log("reply_width: ok");
