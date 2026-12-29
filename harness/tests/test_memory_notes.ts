/**
 * check for memory_notes.ts and its part of `hook.ts triggered`, on an invented
 * memory file. Run:
 *   node --experimental-strip-types harness/tests/test_memory_notes.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { memoriesIn, memoryContextFor, skillFolder } from "../extensions/memory_notes.ts";

const home = mkdtempSync(join(homedir(), "tmp", "memnotes-"));
const skill = join(home, "repos/agent1/skills/demo");
const app = join(home, "repos/shop");
const file = join(home, "repos/agent2/memory.rec");
const RECORDS = `%rec: Entry
%key: Id

Id: keep_open
Title: Keep the demo open
Type: preference
Tag: demo
Path: ${skill}
Memory: Never close it.
+
+ Join it instead.

Id: shop_port
Title: The shop runs on 8123
Path: ${app}/config
Machine: Build-Box
Memory: Not 8080.

Id: no_path
Title: A memory about no file
Memory: Never shown.
`;
try {
	for (const dir of [join(skill, "scripts"), `${skill}-two`, join(app, "config"), join(home, "repos/agent2")]) mkdirSync(dir, { recursive: true });
	for (const path of [join(skill, "SKILL.md"), join(skill, "scripts/run"), join(app, "config/a.json"), join(app, "main.py")]) writeFileSync(path, "x");
	writeFileSync(file, RECORDS);

	assert.deepEqual(memoriesIn(RECORDS).map((m) => m.id), ["keep_open", "shop_port"]);
	assert.equal(memoriesIn(RECORDS)[0].text, "Never close it.\n\nJoin it instead.");

	const at = (input: Record<string, unknown>, loaded = new Set<string>(), machine = "build-box") => memoryContextFor(input, loaded, app, file, machine);
	assert.match(at({ file_path: join(skill, "SKILL.md") }), /### Keep the demo open\n\nNever close it\.\n\nJoin it instead\./, "pi reads the SKILL.md");
	assert.match(at({ command: `cat ${skill}/SKILL.md` }), /Keep the demo open/, "Codex cats it");
	assert.match(at({ command: `B=${skill}/scripts/run; $B open` }), /Keep the demo open/, "a path kept in a variable");
	assert.match(at({ file_path: "config/a.json" }), /The shop runs on 8123/, "a path relative to the folder");
	assert.equal(at({ file_path: "config/a.json" }, new Set(), "laptop"), "", "another machine's memory");
	assert.equal(at({ file_path: "main.py" }), "", "a file above the memory's folder");
	assert.equal(at({ command: `ls ${skill}-two` }), "", "a folder whose name only starts the same");
	assert.equal(at({ command: `cat ${skill}/gone.md` }), "", "a file that is not there");
	assert.equal(at({ command: `recsel ${file}; ls ${skill}` }), "", "the memory file itself: it is being read or edited");
	assert.equal(memoryContextFor({ file_path: join(skill, "SKILL.md") }, new Set(), app, join(home, "none.rec")), "", "no memory file");

	const loaded = new Set<string>();
	assert.notEqual(at({ command: `ls ${skill}` }, loaded), "");
	assert.equal(at({ command: `ls ${skill}` }, loaded), "", "once a session");

	assert.equal(skillFolder({ skill: "agents:demo" }), join(homedir(), "repos/agent1/skills/demo"));
	assert.equal(skillFolder({ skill: "shop:sell" }), join(homedir(), "repos/shop/skills/sell"));
	assert.equal(skillFolder({ skill: "demo" }), null);

	// The hook as Claude Code calls it for the Skill tool.
	const run = (session: string, name: string) =>
		execFileSync("node", ["--experimental-strip-types", "--no-warnings", join(import.meta.dirname, "../hook.ts"), "triggered"], {
			input: JSON.stringify({ session_id: session, cwd: app, hook_event_name: "PostToolUse", tool_name: "Skill", tool_input: { skill: name } }),
			env: { ...process.env, HOME: home },
			encoding: "utf8",
		});
	assert.match(JSON.parse(run("s1", "agents:demo")).hookSpecificOutput.additionalContext, /Keep the demo open/);
	assert.equal(run("s1", "agents:demo"), "", "once a session");
	assert.equal(run("s2", "agents:other"), "");
} finally {
	rmSync(home, { recursive: true, force: true });
}
console.log("memory_notes ok: records, paths, skills, machines, once per session, hook");
