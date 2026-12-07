/**
 * check for markdown_rules.ts and `hook.ts markdown`. Run:
 *   node --experimental-strip-types harness/tests/test_markdown_rules.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { mdPaths, rulesText } from "../extensions/markdown_rules.ts";

// Calls that touch a .md file: reads, creates, edits, in every harness's shape.
const TOUCH: [string, Record<string, unknown>][] = [
	["claude Read", { file_path: "/x/notes.md" }],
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

// Calls that do not: other files, and deletes.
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
];

for (const [name, input] of TOUCH) assert.ok(mdPaths(input).length > 0, `should touch: ${name}`);
for (const [name, input] of SKIP) assert.deepEqual(mdPaths(input), [], `should skip: ${name}`);
assert.deepEqual(mdPaths(undefined), []);

// The text: frontmatter gone, the rules there, the trigger named.
const text = rulesText(undefined, ["notes.md"]);
assert.match(text, /^## Markdown rules \(loaded from .*markdown\.md \(this session touched notes\.md\)\)/);
assert.match(text, /80 columns/);
assert.doesNotMatch(text, /last_reviewed/);
assert.match(rulesText("/no/such/file.md"), /is missing/);
assert.ok(text.length < 10_000, "over 10,000 characters Claude Code cuts it to a preview");

// hook.ts markdown: context on the first .md call, nothing after, nothing for other files.
const hook = join(import.meta.dirname, "..", "hook.ts");
const home = mkdtempSync(join(homedir(), "tmp", "mdrules-"));
function run(input: Record<string, unknown>, session = "s1"): string {
	const event = { session_id: session, hook_event_name: "PostToolUse", tool_name: "Read", tool_input: input };
	return execFileSync("node", ["--experimental-strip-types", "--no-warnings", hook, "markdown"], {
		input: JSON.stringify(event),
		env: { ...process.env, HOME: home },
		encoding: "utf8",
	});
}
try {
	assert.equal(run({ file_path: "app.py" }), "", "a .py file adds nothing");
	const first = JSON.parse(run({ file_path: "notes.md" }));
	assert.equal(first.hookSpecificOutput.hookEventName, "PostToolUse");
	assert.match(first.hookSpecificOutput.additionalContext, /^## Markdown rules/);
	assert.equal(run({ file_path: "other.md" }), "", "loaded once per session");
	assert.notEqual(run({ file_path: "other.md" }, "s2"), "", "a new session loads it again");
} finally {
	rmSync(home, { recursive: true, force: true });
}

console.log(`markdown_rules ok: ${TOUCH.length} touch, ${SKIP.length} skip, hook once per session`);
