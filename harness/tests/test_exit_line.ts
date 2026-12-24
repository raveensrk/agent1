/**
 * check for exit_line.ts. Run:
 *   node --experimental-strip-types harness/tests/test_exit_line.ts
 */
import assert from "node:assert/strict";
import { exitLineHint, saysSafe } from "../extensions/exit_line.ts";

const SAFE = "[All done - safe to exit.]{.go}";
const you = (text: string, extra = {}) => JSON.stringify({ type: "user", message: { content: text }, ...extra });
const run = (skill: string) => you(`<command-message>${skill}</command-message>\n<command-name>/${skill}</command-name>`);
const agent = (text: string) => JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } });
const tool = (skill: string) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Skill", input: { skill } }] } });
const STOP = you("[Request interrupted by user]");

for (const text of [SAFE, "Done.\n\n[Safe to exit - 2 saved as tasks.]{.go}", "All done - safe to exit.", "**Safe to exit**", "[Learned from session - safe to exit]{.go}"])
	assert.equal(saysSafe(text), true, text);
for (const text of ["Done.", "Not safe to exit - 1 left open.", "The line `[All done - safe to exit.]{.go}` is kept for /all-done.", `\`\`\`markdown\n${SAFE}\n\`\`\``, 'I wrote "safe to exit" 2 times.', "2. **\"Safe to exit\" check**: the hook"])
	assert.equal(saysSafe(text), false, text);

const good: Record<string, string[]> = {
	"right after the skill": [you("fix it"), agent("Done."), run("agents:all-done")],
	"after the user picked fixes": [run("agents:all-done"), agent("4 loose ends, which ones?"), you("all 4")],
	"the reply is already in the transcript": [run("all-done"), agent(SAFE)],
	"a hook sent the reply back": [run("all-done"), agent(SAFE), you("Stop hook feedback: x", { isMeta: true })],
	"the skill was called as a tool": [you("am I safe to exit?"), tool("agents:all-done")],
	"learn-from-session": [run("agents:learn-from-session"), agent("Which fixes?"), you("all")],
	"a second run": [run("all-done"), agent(SAFE), you("squash"), agent("Done."), run("all-done")],
};
const bad: Record<string, string[]> = {
	"no skill ran": [you("fix it")],
	"another skill": [run("agents:next")],
	"new work after the all-clear": [run("agents:all-done"), agent(SAFE), you("Squash all commits")],
	// 2026-12-24: the skill was stopped, then new work, then the line
	"the skill was interrupted": [run("agents:all-done"), agent(SAFE), run("agents:learn-from-session"), STOP, you("Squash all commits"), agent("Squash the older ones too?"), you("yes")],
	"a sub-agent ran it": [JSON.stringify({ ...JSON.parse(run("all-done")), isSidechain: true })],
	"empty transcript": [],
};
for (const [name, lines] of Object.entries(good)) assert.equal(exitLineHint(["not json", ...lines].join("\n"), SAFE), "", name);
for (const [name, lines] of Object.entries(bad)) {
	assert.match(exitLineHint(lines.join("\n"), SAFE), /without a fresh check/, name);
	assert.equal(exitLineHint(lines.join("\n"), "Done."), "", name);
}

console.log(`exit_line ok: ${Object.keys(good).length} allowed, ${Object.keys(bad).length} sent back`);
