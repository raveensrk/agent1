/**
 * check for triggered_rules.ts and `hook.ts triggered`. Run:
 *   node --experimental-strip-types harness/tests/test_triggered_rules.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { contextFor, isAgentRuleFile, loadRules, RULES_DIR, touchedPaths, triggerOf } from "../extensions/triggered_rules.ts";

// Calls that touch a .md file: reads, creates, edits, in every harness's shape.
const TOUCH: [string, Record<string, unknown>][] = [
	["claude Read", { file_path: "notes.md" }],
	["claude Write", { file_path: "docs/README.md", content: "# hi" }],
	["claude Edit", { file_path: "a.MD", old_string: "a", new_string: "b" }],
	["pi read", { path: "notes.md" }],
	["pi edit", { path: "docs/guide.markdown", edits: [] }],
	["bash cat", { command: "cat docs/notes.md" }],
	["bash head", { command: "head -20 README.md | cat -n" }],
	["bash sed -i", { command: "sed -i '' 's/a/b/' notes.md" }],
	["bash redirect", { command: "echo hi > notes.md" }],
	["bash append", { command: "echo hi >>notes.md" }],
	["bash mv", { command: "mv a.md b.md" }],
	["bash quoted", { command: 'cat "docs/my notes.md"' }],
	["bash after rm", { command: "rm old.md && cat new.md" }],
	["codex shell array", { command: ["bash", "-lc", "cat notes.md"] }],
	["codex patch add", { input: "*** Begin Patch\n*** Add File: docs/new.md\n+# New\n*** End Patch" }],
	["codex patch update", { patch: "*** Begin Patch\n*** Update File: README.md\n@@\n-a\n+b\n*** End Patch" }],
];

// Calls that do not: other files, deletes, and a read that failed.
const SKIP: [string, Record<string, unknown>][] = [
	["claude Read py", { file_path: "/x/app.py" }],
	["bash ls", { command: "ls docs" }],
	["bash rm", { command: "rm notes.md" }],
	["bash rm -f", { command: "rm -f a.md b.md" }],
	["bash git rm", { command: "git rm docs/old.md" }],
	["bash trash", { command: "trash notes.md" }],
	["codex patch delete", { input: "*** Begin Patch\n*** Delete File: old.md\n*** End Patch" }],
	["md in a name only", { command: "echo mdfile" }],
	["empty", {}],
	["failed read", { command: "cat missing.md" }],
	["failed Read", { file_path: "docs/missing.md" }],
	["agent rule file in agent1", { command: "cat ~/repos/agent1/docs/triggered_rules/README.md" }],
	["AGENTS.md anywhere", { file_path: "AGENTS.md" }],
	["CLAUDE.md anywhere", { command: "cat docs/CLAUDE.md" }],
];

// The files the TOUCH calls leave behind: a path counts only when it exists.
const work = mkdtempSync(join(homedir(), "tmp", "trigwork-"));
mkdirSync(join(work, "docs"));
for (const name of ["AGENTS.md", "docs/CLAUDE.md", "notes.md", "a.MD", "b.md", "new.md", "README.md", "app.py", "docs/README.md", "docs/guide.markdown", "docs/notes.md", "docs/new.md", "docs/my notes.md"]) {
	writeFileSync(join(work, name), "");
}

// The real folder: markdown.md is the one triggered rule, and its README has no trigger.
const real = loadRules();
assert.deepEqual(real.map((rule) => rule.name), ["markdown.md"], `rules in ${RULES_DIR}`);
assert.doesNotMatch(real[0].body, /last_reviewed|trigger:/, "frontmatter is stripped");
assert.match(real[0].body, /80 columns/);

for (const [name, input] of TOUCH) {
	assert.match(contextFor(input, new Set(), undefined, work), /^## Triggered rules: markdown\.md/, `should load: ${name}`);
}
for (const [name, input] of SKIP) assert.equal(contextFor(input, new Set(), undefined, work), "", `should skip: ${name}`);
assert.deepEqual(touchedPaths(undefined), []);

// Agent rule files: the folders and the two names, nothing else.
assert.ok(isAgentRuleFile(join(homedir(), ".codex/AGENTS.md")));
assert.ok(isAgentRuleFile(join(homedir(), "repos/agent2/email.md")));
assert.ok(isAgentRuleFile(join(homedir(), ".pi/agent/notes.md")));
assert.ok(isAgentRuleFile("/any/where/CLAUDE.md"));
assert.ok(!isAgentRuleFile(join(homedir(), "repos/agent1/README.md")), "agent1 outside docs/ is ordinary work");
assert.ok(!isAgentRuleFile(join(homedir(), "repos/agent10/notes.md")), "a prefix is a folder, not a name start");
assert.ok(!isAgentRuleFile("/x/notes.md"));

// Loaded once: the set remembers it.
const loaded = new Set<string>();
assert.notEqual(contextFor({ file_path: "notes.md" }, loaded, undefined, work), "");
assert.equal(contextFor({ file_path: "b.md" }, loaded, undefined, work), "");
assert.ok(contextFor({ file_path: "notes.md" }, new Set(), undefined, work).length < 10_000, "over 10,000 characters Claude Code cuts it to a preview");

// Triggers: globs, quotes, none.
assert.equal(triggerOf('---\ntrigger: "*.md, *.markdown"\n---\n# x').length, 2);
assert.ok(triggerOf("---\ntrigger: *.tui.ts\n---\n")[0].test("app.tui.ts"));
assert.equal(triggerOf("---\nlast_reviewed: 2026-01-01\n---\n# x").length, 0);
assert.equal(triggerOf("# no frontmatter").length, 0);

// A second rule in a folder of its own: each loads for its own files, both in one call.
const dir = mkdtempSync(join(homedir(), "tmp", "trig-"));
try {
	writeFileSync(join(dir, "md.md"), '---\ntrigger: "*.md"\n---\nMD RULES');
	writeFileSync(join(dir, "sh.md"), '---\ntrigger: "*.sh, ?akefile"\n---\nSH RULES');
	writeFileSync(join(dir, "README.md"), "# no trigger");
	const seen = new Set<string>();
	writeFileSync(join(dir, "run.sh"), "");
	writeFileSync(join(dir, "Makefile"), "");
	assert.match(contextFor({ command: "cat run.sh" }, seen, dir, dir), /SH RULES/);
	assert.doesNotMatch(contextFor({ command: "cat run.sh" }, seen, dir, dir), /SH RULES/);
	const both = contextFor({ command: "cat md.md Makefile" }, new Set(), dir, dir);
	assert.match(both, /MD RULES/);
	assert.match(both, /SH RULES/);
	assert.doesNotMatch(both, /no trigger/);
} finally {
	rmSync(dir, { recursive: true, force: true });
}

// hook.ts triggered: context on the first .md call, nothing after, nothing for other files.
const hook = join(import.meta.dirname, "..", "hook.ts");
const home = mkdtempSync(join(homedir(), "tmp", "trighook-"));
mkdirSync(join(home, "repos", "agent1", "docs"), { recursive: true });
execFileSync("cp", ["-R", join(import.meta.dirname, "..", "..", "docs", "triggered_rules"), join(home, "repos", "agent1", "docs")]);
function run(input: Record<string, unknown>, session = "s1"): string {
	const event = { session_id: session, cwd: work, hook_event_name: "PostToolUse", tool_name: "Read", tool_input: input };
	return execFileSync("node", ["--experimental-strip-types", "--no-warnings", hook, "triggered"], {
		input: JSON.stringify(event),
		env: { ...process.env, HOME: home },
		encoding: "utf8",
	});
}
try {
	assert.equal(run({ file_path: "app.py" }), "", "a .py file adds nothing");
	assert.equal(run({ command: "cat missing.md" }), "", "a failed read adds nothing");
	const first = JSON.parse(run({ file_path: "notes.md" }));
	assert.equal(first.hookSpecificOutput.hookEventName, "PostToolUse");
	assert.match(first.hookSpecificOutput.additionalContext, /^## Triggered rules: markdown\.md/);
	assert.match(first.hookSpecificOutput.additionalContext, /80 columns/);
	assert.equal(run({ file_path: "b.md" }), "", "loaded once per session");
	assert.notEqual(run({ file_path: "b.md" }, "s2"), "", "a new session loads it again");
} finally {
	rmSync(home, { recursive: true, force: true });
	rmSync(work, { recursive: true, force: true });
}

console.log(`triggered_rules ok: ${TOUCH.length} touch, ${SKIP.length} skip, once per session, two rules, hook`);
