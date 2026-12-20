/**
 * check for repo_rules.ts and its `hook.ts triggered` wiring. Run:
 *   node --experimental-strip-types harness/tests/test_repo_rules.ts
 * HOME is a sandbox, so homedir() points at invented repos.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = realpathSync(mkdtempSync(join(process.env.HOME ? join(process.env.HOME, "tmp") : tmpdir(), "repo-rules-")));
process.env.HOME = home;
const { repoContextFor, repoRoot, MAX_CHARS } = await import("../extensions/repo_rules.ts");

function repo(name: string, agents: string): string {
	const root = join(home, "repos", name);
	mkdirSync(join(root, ".git"), { recursive: true });
	mkdirSync(join(root, "src"), { recursive: true });
	writeFileSync(join(root, "src", "main.rs"), "fn main() {}\n");
	writeFileSync(join(root, "AGENTS.md"), agents);
	return root;
}

try {
	const demo = repo("demo", "# demo\n\nNever test on real data.\n");
	const start = repo("start", "# start\n");
	repo("big", "x".repeat(MAX_CHARS + 50));
	// A worktree under the main checkout: its .git file points into demo/.git/worktrees.
	const wt = join(demo, ".claude", "worktrees", "w1");
	mkdirSync(wt, { recursive: true });
	writeFileSync(join(wt, ".git"), `gitdir: ${demo}/.git/worktrees/w1\n`);
	writeFileSync(join(wt, "a.txt"), "a\n");
	assert.equal(repoRoot(join(wt, "a.txt")), demo, "worktree maps to its main repo");

	// first touch loads, second does not
	let loaded = new Set<string>();
	const first = repoContextFor({ file_path: join(demo, "src/main.rs") }, loaded, home, home);
	assert.match(first, /^## Repo rules: demo \(loaded from ~\/repos\/demo\/AGENTS.md, first touch/);
	assert.match(first, /Never test on real data/);
	assert.equal(repoContextFor({ file_path: join(demo, "AGENTS.md") }, loaded, home, home), "", "once per repo");
	assert.equal(repoContextFor({ file_path: join(wt, "a.txt") }, loaded, home, home), "", "worktree counts as its repo");

	// worktree first touch loads the main repo's rules
	loaded = new Set<string>();
	assert.match(repoContextFor({ file_path: join(wt, "a.txt") }, loaded, home, home), /Repo rules: demo/);

	// session-start repo skipped
	loaded = new Set<string>();
	assert.equal(repoContextFor({ file_path: join(start, "src/main.rs") }, loaded, start, start), "", "start repo skipped");

	// Bash cd triggers
	loaded = new Set<string>();
	assert.match(repoContextFor({ command: "cd ~/repos/demo && cargo build" }, loaded, home, home), /Repo rules: demo/);

	// truncation
	loaded = new Set<string>();
	assert.match(repoContextFor({ command: "ls ~/repos/big/src" }, loaded, home, home), /Truncated at \d+ characters: read ~\/repos\/big\/AGENTS.md/);

	// hook.ts triggered: once per session through the state file
	const hook = join(import.meta.dirname, "..", "hook.ts");
	const run = (input: Record<string, unknown>) =>
		execFileSync("node", ["--experimental-strip-types", "--no-warnings", hook, "triggered"], {
			input: JSON.stringify({ session_id: "r1", cwd: home, hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: input }),
			env: { ...process.env, HOME: home },
		}).toString();
	assert.match(run({ command: `cat ${join(demo, "src/main.rs")}` }), /Repo rules: demo/);
	assert.equal(run({ command: `cat ${join(demo, "src/main.rs")}` }), "", "hook loads once per session");
	console.log("repo_rules ok: first touch, once, worktree, start repo, cd, truncation, hook");
} finally {
	rmSync(home, { recursive: true, force: true });
}
