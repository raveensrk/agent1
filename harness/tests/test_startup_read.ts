/**
 * check for startup_read.ts. Run:
 *   node --experimental-strip-types harness/tests/test_startup_read.ts
 *
 * Fake transcripts and a fake find-link tree: no real files are read.
 */
import assert from "node:assert/strict";
import { check, filesJson, loadedFiles, warning, type TreeNode } from "../extensions/startup_read.ts";

const inlined = (path: string) => `{"type":"user","message":{"content":"Contents of ${path} (user's private global instructions for all projects):\\n\\n# x"}}`;
const read = (path: string) =>
	JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: path } }] } });

const tree: TreeNode = {
	type: "file",
	name: "/home/demo/.claude/CLAUDE.md",
	contents: [
		{
			type: "file",
			name: "/home/demo/rules/README.md",
			import: true,
			contents: [{ type: "file", name: "/home/demo/rules/git.md", import: true }],
		},
		{ type: "file", name: "/home/demo/rules/tui.md", import: true },
	],
};
const fake = () => tree;

// Inlined blocks and Read calls both count; my own rg text does not.
const text = [inlined("/home/demo/.claude/CLAUDE.md"), inlined("/home/demo/rules/README.md"), read("/home/demo/rules/git.md"), '{"x":"Contents of [^ ]+ grep"}'].join("\n");
assert.deepEqual(loadedFiles(text), ["/home/demo/.claude/CLAUDE.md", "/home/demo/rules/README.md", "/home/demo/rules/git.md"]);

// tui.md was never loaded: it is missing, and the warning names it.
const result = check(text, fake);
assert.deepEqual(result.missing, ["/home/demo/rules/tui.md"]);
assert.match(warning(result, "/home/demo/tmp/x.json"), /1 file\(s\).*\n {2}- \/home\/demo\/rules\/tui\.md/);

// Everything loaded: no warning.
const all = `${text}\n${read("/home/demo/rules/tui.md")}`;
assert.equal(warning(check(all, fake), "x"), "");

// No CLAUDE.md loaded: nothing to compare, no warning.
assert.equal(warning(check(read("/home/demo/a.md"), fake), "x"), "");

// The JSON keeps every loaded file, even one in no find-link tree.
const saved = check([inlined("/home/demo/.claude/CLAUDE.md"), read("/home/demo/other.md")].join("\n"), fake).loaded;
assert.ok(saved.includes("/home/demo/other.md"));
const parsed = JSON.parse(filesJson(saved));
assert.deepEqual(parsed.at(-1), { type: "report", directories: 0, files: saved.length });

console.log("startup_read: all checks passed");
