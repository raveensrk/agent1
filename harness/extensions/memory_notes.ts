/**
 * memory notes: a memory in ~/repos/agent2/memory.rec enters the context the
 * first time a session loads the skill, or touches a file, that it is about.
 *
 * Why: on 2026-12-29 a session drove the user's Chrome with the browser-pilot
 * skill and closed the connection at the end. A memory with that skill's folder
 * as its `Path` said to keep it open. The rule to search the memories was read
 * at startup and skipped, and the user had to allow the connection again.
 *
 * - A memory is due when a call names a path at or below one of its `Path`s.
 * - Claude Code's Skill tool gives a name, not a path: `agents:browser-pilot`
 *   is agent1's skills/browser-pilot. pi and Codex read the SKILL.md itself.
 * - A memory with a `Machine` is due only on that machine.
 * - Each one loads once a session, kept in triggered_rules' `loaded` set as
 *   `memory:<Id>`. A call that names memory.rec itself loads nothing.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join, resolve } from "node:path";
import { touchedPaths } from "./triggered_rules.ts";

export const MEMORY_FILE = join(homedir(), "repos/agent2/memory.rec");
// The plugins whose name is not their repo's.
const PLUGIN_REPOS: Record<string, string> = { agents: "agent1" };

export type Memory = { id: string; title: string; text: string; paths: string[]; machines: string[] };

/** PATH, with a leading ~ expanded, made absolute against CWD. */
function absolute(path: string, cwd: string): string {
	return path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : resolve(cwd, path);
}

/** The records of a recfile TEXT that have an Id and a Path. */
export function memoriesIn(text: string): Memory[] {
	const found: Memory[] = [];
	for (const block of text.split(/\n[ \t]*\n/)) {
		const fields: [string, string][] = [];
		for (const line of block.split("\n")) {
			const field = line.match(/^([A-Za-z]\w*):[ \t]?(.*)$/);
			const last = fields[fields.length - 1];
			if (field) fields.push([field[1], field[2]]);
			else if (line.startsWith("+") && last) last[1] += `\n${line.replace(/^\+ ?/, "")}`;
		}
		const all = (name: string) => fields.filter(([key]) => key === name).map(([, value]) => value.trim());
		const [id] = all("Id");
		const paths = all("Path");
		if (id && paths.length) found.push({ id, title: all("Title")[0] ?? id, text: all("Memory")[0] ?? "", paths, machines: all("Machine") });
	}
	return found;
}

/** The folder of the skill a Skill call names, as `plugin:skill`, or null. */
export function skillFolder(input: Record<string, unknown>): string | null {
	const named = typeof input.skill === "string" ? input.skill.match(/^\/?([\w-]+):([\w-]+)$/) : null;
	return named ? join(homedir(), "repos", PLUGIN_REPOS[named[1]] ?? named[1], "skills", named[2]) : null;
}

/** The context text for one call, adding what it loads to LOADED; "" when nothing is due. */
export function memoryContextFor(
	input: Record<string, unknown> | undefined,
	loaded: Set<string>,
	cwd: string = process.cwd(),
	file: string = MEMORY_FILE,
	machine: string = hostname().split(".")[0],
): string {
	if (!input) return "";
	const skill = skillFolder(input);
	// `B=~/repos/x/script` names a path too.
	const named = touchedPaths(input).map((path) => absolute(path.replace(/^\w+=["']?/, ""), cwd));
	const touched = [...(skill ? [skill] : []), ...named].filter((path) => existsSync(path));
	if (touched.length === 0 || touched.includes(file)) return "";
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch {
		return "";
	}
	const due = memoriesIn(text).filter((memory) => {
		if (loaded.has(`memory:${memory.id}`)) return false;
		if (memory.machines.length && !memory.machines.some((name) => name.toLowerCase() === machine.toLowerCase())) return false;
		const about = memory.paths.map((path) => absolute(path, homedir()));
		return touched.some((path) => about.some((top) => path === top || path.startsWith(`${top}/`)));
	});
	for (const memory of due) loaded.add(`memory:${memory.id}`);
	if (due.length === 0) return "";
	return [
		"## Saved memories about what this call touched (from ~/repos/agent2/memory.rec)",
		"",
		"Loaded once. Follow them in this session.",
		...due.flatMap((memory) => ["", `### ${memory.title}`, "", memory.text]),
	].join("\n");
}
