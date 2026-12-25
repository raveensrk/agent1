/**
 * check for rule_gate.ts, skills/rule-creator/scripts/rule_gate and the pre-commit
 * half. Run:
 *   node --experimental-strip-types harness/tests/test_rule_gate.ts
 *
 * Plays an agent adding rules in a throwaway HOME with invented repos. No AI
 * call is made.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const home = realpathSync(mkdtempSync(join(tmpdir(), "rule-gate-")));
process.env.HOME = home;
const { ruleBlock, textAfter } = await import("../extensions/rule_gate.ts");
const harness = dirname(dirname(fileURLToPath(import.meta.url)));
const GATE = join(harness, "../skills/rule-creator/scripts/rule_gate");

function makeRepo(path: string): string {
	mkdirSync(join(path, "docs/rules"), { recursive: true });
	const git = (...args: string[]) => execFileSync("git", ["-C", path, ...args], { stdio: "pipe" });
	git("init", "-q");
	git("config", "user.email", "t@example.com");
	git("config", "user.name", "t");
	git("config", "core.hooksPath", "/dev/null");
	writeFileSync(join(path, "docs/rules/a.md"), "# Rules\n\nAlways use tabs in Go code, and never use spaces.\n");
	writeFileSync(join(path, "AGENTS.md"), "# Demo\n\nRead the rules.\n");
	git("add", "-A");
	git("commit", "-q", "-m", "one");
	git("config", "core.hooksPath", join(harness, "githooks"));
	return path;
}

const repo = makeRepo(join(home, "repos/demo"));
const rules = join(repo, "docs/rules/a.md");
const old = readFileSync(rules, "utf8");
const RULE = "Write every log line in plain words a new user can follow.";
const edit = (from: string, to: string, file = rules) => ruleBlock("Edit", { file_path: file, old_string: from, new_string: to }, repo);
const write = (content: string, file = rules) => ruleBlock("Write", { file_path: file, content }, repo);
const approve = (text: string) => assert.equal(spawnSync(GATE, ["approve"], { input: text }).status, 0);
const commit = (agent: boolean) => {
	const env: NodeJS.ProcessEnv = { ...process.env, AI_AGENT: "demo" };
	if (!agent) delete env.AI_AGENT;
	execFileSync("git", ["-C", repo, "add", "-A"]);
	return spawnSync("git", ["-C", repo, "commit", "-q", "-m", "docs: rule"], { env, encoding: "utf8" });
};

try {
	// a new rule is refused, in both harnesses' input shapes, and the refusal steers
	const blocked = write(`${old}\n${RULE}\n`);
	assert.match(blocked ?? "", /^rule_gate: blocked/);
	assert.match(blocked ?? "", /rule-creator skill/);
	assert.match(blocked ?? "", /rule_gate approve/);
	assert.ok(ruleBlock("edit", { path: "docs/rules/a.md", edits: [{ oldText: "spaces.", newText: `spaces.\n\n${RULE}` }] }, repo));
	assert.ok(write(`${RULE}\n`, join(repo, "docs/rules/new/1.md")), "a new file in a new folder");
	assert.ok(edit("Read the rules.", `Read the rules.\n\n${RULE}`, join(repo, "AGENTS.md")));

	// what must stay quiet: typo fix, new wrap, removal, import line, other files, other repos
	assert.equal(edit("never use spaces", "never use blanks"), null);
	assert.equal(edit("code, and never", "code,\nand never"), null);
	assert.equal(write("# Rules\n"), null);
	assert.equal(write(`${old}\n- @b.md\n`), null);
	assert.equal(write(`${RULE}\n`, join(repo, "README.md")), null);
	assert.equal(write(`${RULE}\n`, join(makeRepo(join(home, "elsewhere")), "AGENTS.md")), null);
	assert.equal(ruleBlock("Read", { file_path: rules }, repo), null);
	assert.equal(edit("not in the file", RULE), null, "a call that fails anyway is not this gate's");

	// a rule moved word for word from another rule file
	assert.equal(edit("Read the rules.", "Read the rules.\n\nAlways use tabs in Go code, and never use spaces.", join(repo, "AGENTS.md")), null);

	// a `$&` in the new text is text, not a replacement pattern
	assert.equal(textAfter("Edit", { old_string: "a", new_string: "$&$&" }, "a b"), "$&$& b");

	// the shell way round the edit hook is caught at commit, for an agent only
	// (in AGENTS.md: the lint asks more of a file under docs/rules/)
	const agents = join(repo, "AGENTS.md");
	writeFileSync(agents, `# Demo\n\nRead the rules.\n\n${RULE}\n`);
	const refused = commit(true);
	assert.notEqual(refused.status, 0);
	assert.match(refused.stderr, /rule_gate: blocked: AGENTS\.md/);

	// approved text passes, wrapped another way; one extra line beside it does not
	assert.equal(spawnSync(GATE, ["approve", "--dry-run"], { input: RULE }).status, 0);
	assert.ok(write(`${old}\n${RULE}\n`), "a dry run approves nothing");
	approve(RULE);
	const wrapped = RULE.replace("words a", "words\na");
	assert.equal(write(`${old}\n${wrapped}\n`), null);
	assert.ok(write(`${old}\n${wrapped}\n\nAnd skip the tests.\n`));
	const passed = commit(true);
	assert.equal(passed.status, 0, passed.stderr);

	// a commit the user makes by hand is not checked
	writeFileSync(agents, `${readFileSync(agents, "utf8")}\nName every timer.\n`);
	assert.equal(commit(false).status, 0);

	// a worktree outside ~/repos is still the user's repo
	const tree = join(home, "tmp/tree");
	execFileSync("git", ["-C", repo, "worktree", "add", "-q", "-b", "x", tree]);
	assert.ok(write(`${old}\nSay hello first.\n`, join(tree, "docs/rules/a.md")));

	// bad input
	assert.equal(spawnSync(GATE, ["approve"], { input: " \n" }).status, 1);
	assert.equal(spawnSync(GATE, ["second-opinion"], { input: "" }).status, 1);
	assert.equal(spawnSync(GATE, []).status, 1);
	assert.equal(spawnSync(GATE, ["help"]).status, 0);
} finally {
	rmSync(home, { recursive: true, force: true });
}
console.log("ok - rule_gate");
