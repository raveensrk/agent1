/**
 * check for question_judge.ts. Jev is a stub here: no network. Run:
 *   timeout 180 node --experimental-strip-types harness/tests/test_question_judge.ts
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
	type Ask,
	formatFindings,
	judge,
	lastReply,
	LIMITS,
	MAX_REWRITES,
	payload,
	questionOf,
	record,
	scoreOf,
} from "../extensions/question_judge.ts";

const MARK = "\u2753";
const GOOD = [
	`## ${MARK} Which color should the button be?`,
	"",
	"> The button is the first thing people see.",
	"",
	"A.  ***Green (recommended)***",
	"    - Easy to see on a dark page.",
	"",
	"B.  **Blue**",
	"    - Matches the logo.",
	"",
	"Answer with the letter.",
].join("\n");
const rules = (text: string) => formatFindings(text).map((f) => f.rule);

// what is a question: a marked heading, outside code
assert.equal(questionOf("Done. All checks pass?"), null, "a plain reply is not judged");
assert.equal(questionOf(`\`\`\`text\n## ${MARK} example\n\`\`\`\nDone.`), null, "a heading inside a code block is an example");
assert.equal(questionOf(`Summary first.\n\n${GOOD}`), GOOD, "the question starts at its heading");

// format: a well-formed question is clean; each rule fires alone
assert.deepEqual(rules(GOOD), []);
assert.deepEqual(rules(`${GOOD}\n\n## ${MARK} And the size?\n\n> Also needed.`), ["one_question"]);
assert.deepEqual(rules(GOOD.replace("button be?", "button be? And how big?")), ["one_question"]);
assert.deepEqual(rules(GOOD.replace("> The button is the first thing people see.\n", "")), ["context"]);
assert.deepEqual(rules(GOOD.replace("> The", "> One.\n> Two.\n> Three.\n> The")), ["context_size"]);
assert.deepEqual(rules(GOOD.replace("B.  **Blue**", "B. **Blue**")), ["choice_marker"]);
assert.deepEqual(rules(GOOD.replace("B.  **Blue**", "B.  Blue")), ["choice_bold"]);
assert.deepEqual(rules(GOOD.replace("B.  **Blue**", "C.  **Blue**")), ["choice_letters"]);
assert.deepEqual(rules(`${GOOD}\n\nC.  **Red**\n\nD.  **Pink**\n\nE.  **Grey**`), ["choice_count"]);
assert.deepEqual(rules(GOOD.replace("    - Matches the logo.", "    - One.\n    - Two.\n    - Three.\n    - Four.")), ["detail_count"]);
assert.deepEqual(rules(GOOD.replace("    - Matches the logo.", "  - Matches the logo.")), ["detail_indent"]);
assert.deepEqual(rules(`${GOOD}\n\n| a | b |\n| --- | --- |\n| 1 | 2 |`), ["no_table"]);
assert.deepEqual(rules(GOOD.replace("Blue", "\u{1D5EF}lue")), ["plain_letters"]);
assert.deepEqual(rules(`${GOOD}\n\n${"word ".repeat(LIMITS.words)}`), ["word_count"]);
assert.ok(formatFindings(GOOD.replace("B.  **Blue**", "B. **Blue**"))[0].message.includes("`A.  **Name**`"), "a finding carries its fix");

// the score: weighted mean out of 10; choices question only when there are choices
const all = { plain_words: { type: "score", score: 2 }, clear_ask: { type: "noul", noul: 1 }, newbie: { type: "score", score: 2 }, only_needed: { type: "score", score: 2 }, distinct_choices: { type: "noul", noul: 1 } };
assert.equal(scoreOf(all)?.score, 10);
assert.equal(scoreOf({ ...all, plain_words: { type: "score", score: 0 } })?.score, 8, "hard words cost their share, rounded down");
assert.equal(scoreOf({ ...all, distinct_choices: { type: "noul", noul: 0.1 } })?.score, 8, "one part at nothing never passes");
assert.equal(scoreOf({ ...all, clear_ask: { type: "noul", noul: 0.75 } })?.score, 10, "a settled yes counts in full");
assert.equal(scoreOf({ plain_words: all.plain_words, clear_ask: all.clear_ask, newbie: all.newbie, only_needed: all.only_needed })?.score, 10, "a missing part is left out, not counted as zero");
assert.equal(scoreOf({}), null);
assert.equal(scoreOf({ ...all, clear_ask: { type: "noul" } }), null, "a bad answer is no score, never a low one");
const sent = payload(GOOD, false) as { state: { question: string }; questions: Record<string, unknown> };
assert.equal(sent.state.question, GOOD);
assert.ok(!("distinct_choices" in sent.questions) && "distinct_choices" in (payload(GOOD, true) as typeof sent).questions);

// the verdict
const jev = (score: number): Ask => async () => ({ score, parts: { plain_words: 0.5, clear_ask: 1 } });
let asked = 0;
const counting: Ask = async () => (asked++, { score: 10, parts: {} });
assert.deepEqual(await judge("No question here.", 0, counting), { kind: "none" });
const bad = GOOD.replace("B.  **Blue**", "B. **Blue**");
const format = await judge(bad, 0, counting);
assert.equal(format.kind, "rewrite");
assert.equal(asked, 0, "a format failure never reaches Jev");
assert.deepEqual(await judge(GOOD, 0, jev(9)), { kind: "pass", score: 9 });
const low = await judge(GOOD, 0, jev(8));
assert.ok(low.kind === "rewrite" && low.score === 8 && /8\/10/.test(low.reason) && /everyday words/.test(low.reason), JSON.stringify(low));
assert.deepEqual(low.kind === "rewrite" && low.failed, ["plain_words"]);
const shown = await judge(GOOD, MAX_REWRITES, jev(7));
assert.ok(shown.kind === "show" && shown.warning === "\u26a0\ufe0f judge: 7/10", JSON.stringify(shown));
const stuck = await judge(bad, MAX_REWRITES, counting);
assert.ok(stuck.kind === "show" && /format, choice_marker/.test(stuck.warning), "the last draft is shown, never looped");
const offline = await judge(GOOD, 0, async () => null);
assert.ok(offline.kind === "show" && offline.offline && offline.warning === "\u26a0\ufe0f judge offline, format only");

// the log: numbers and rule names, never the text
const log = join(mkdtempSync(join(homedir(), "tmp/question-judge-test-")), "log.jsonl");
record("claude", { kind: "none" }, 0, log);
record("claude", low, 1, log);
const rows = readFileSync(log, "utf8").trim().split("\n");
assert.equal(rows.length, 1, "a reply with no question is not logged");
const row = JSON.parse(rows[0]);
assert.deepEqual([row.agent, row.result, row.score, row.rewrites, row.failed, row.offline], ["claude", "rewrite", 8, 1, ["plain_words"], false]);
assert.ok(!rows[0].includes("button"), "no question text in the log");

// pi: the last assistant message's text
assert.equal(lastReply([{ type: "message", message: { role: "assistant", content: [{ type: "text", text: "old" }] } }, { type: "message", message: { role: "user", content: "hi" } }, { type: "message", message: { role: "assistant", content: [{ type: "thinking" }, { type: "text", text: "new" }] } }]), "new");
assert.equal(lastReply([]), "");

console.log("ok question_judge");
