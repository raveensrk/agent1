/**
 * repo rules: a repo's AGENTS.md enters the context the first time a session's
 * tool call touches a path inside that repo, once per repo per session.
 *
 * Why: a session started in ~ worked for hours in ~/repos/arcadia, and that
 * repo's AGENTS.md ("never test on real data") reached the model only when the
 * shell happened to cd into the repo. Repo rules arrived too late.
 *
 * - The repo root is the nearest folder above a path holding `.git` (a folder
 *   or a file). A worktree's `.git` file points into `<main>/.git/worktrees/`,
 *   so a worktree counts as its main checkout.
 * - Skipped: the repo the session started in (the harness loaded its
 *   AGENTS.md), the home folder, and agent1 and agent2 (loaded globally).
 * - Only the AGENTS.md itself loads; its `@` imports are named, not followed
 *   (no shared import helper exists yet).
 * - The text is capped at MAX_CHARS; a cut one says so and gives the path.
 *
 * Paths come from triggered_rules' touchedPaths, plus each `cd` target.
 * Loaded repos go into the same `loaded` set as triggered rules, keyed
 * `repo:<root>`; START marks that the session's start repo was recorded.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { touchedPaths } from "./triggered_rules.ts";

export const MAX_CHARS = 12000;
export const START = "repo:start";
const COMMAND_KEYS = ["command", "cmd"];

function absolute(path: string, cwd: string): string {
	return path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : resolve(cwd, path);
}

/** The main checkout's root for a path, or "" when it is in no repo. */
export function repoRoot(path: string): string {
	let dir = path;
	try {
		if (!statSync(dir).isDirectory()) dir = dirname(dir);
	} catch {
		dir = dirname(dir);
	}
	for (;;) {
		const git = join(dir, ".git");
		if (existsSync(git)) {
			try {
				if (statSync(git).isFile()) {
					const hit = readFileSync(git, "utf8").match(/^gitdir:\s*(.+?)\s*$/m);
					const main = hit?.[1].match(/^(.*)\/\.git\/worktrees\/[^/]+$/);
					if (main) return resolve(dir, main[1]);
				}
			} catch {
				// unreadable .git file: treat the folder as the root
			}
			return dir;
		}
		const up = dirname(dir);
		if (up === dir) return "";
		dir = up;
	}
}

/** Roots whose AGENTS.md the session already has. */
function globalRoots(): string[] {
	const home = homedir();
	return [home, join(home, "repos/agent1"), join(home, "repos/agent2")];
}

/** `cd` targets in a shell command. */
function cdTargets(input: Record<string, unknown>): string[] {
	const found: string[] = [];
	for (const key of COMMAND_KEYS) {
		const value = input[key];
		const text = typeof value === "string" ? value : Array.isArray(value) ? value.join(" ") : "";
		for (const hit of text.matchAll(/(?:^|[;&|(\s])(?:cd|pushd)\s+["']?([^\s"';&|)]+)/g)) found.push(hit[1]);
	}
	return found;
}

/** AGENTS.md at ROOT framed for the context, capped. */
export function repoText(root: string, touched: string): string {
	const file = join(root, "AGENTS.md");
	const home = homedir();
	const shown = file.startsWith(`${home}/`) ? `~${file.slice(home.length)}` : file;
	let body = readFileSync(file, "utf8").trim();
	const notes: string[] = [];
	if (body.length > MAX_CHARS) {
		body = body.slice(0, MAX_CHARS);
		notes.push(`Truncated at ${MAX_CHARS} characters: read ${shown} for the rest.`);
	}
	const imports = [...body.matchAll(/(?:^|\s)@([~.\w/-]+\.(?:md|txt))/g)].map((m) => m[1]);
	if (imports.length) notes.push(`Its @ imports are not loaded here; read them: ${imports.join(", ")}.`);
	return [
		`## Repo rules: ${root.split("/").pop()} (loaded from ${shown}, first touch: ${touched})`,
		"",
		"Loaded once. Follow them for all work in this repo in this session.",
		...(notes.length ? ["", ...notes] : []),
		"",
		body,
	].join("\n");
}

/**
 * The context text for one call, adding loaded repos to LOADED; "" when none.
 * START_CWD is where the session began; recorded on the first call.
 */
export function repoContextFor(
	input: Record<string, unknown> | undefined,
	loaded: Set<string>,
	cwd: string = process.cwd(),
	startCwd: string = cwd,
): string {
	if (!loaded.has(START)) {
		loaded.add(START);
		const start = repoRoot(startCwd);
		if (start) loaded.add(`repo:${start}`);
	}
	if (!input) return "";
	const skip = new Set(globalRoots());
	const out: string[] = [];
	for (const path of [...touchedPaths(input), ...cdTargets(input)]) {
		const full = absolute(path, cwd);
		if (!existsSync(full)) continue;
		const root = repoRoot(full);
		if (!root || skip.has(root) || loaded.has(`repo:${root}`)) continue;
		loaded.add(`repo:${root}`);
		if (existsSync(join(root, "AGENTS.md"))) out.push(repoText(root, path));
	}
	return out.join("\n\n");
}
