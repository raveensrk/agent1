/**
 * startup_read: did Claude Code load every startup rule file?
 *
 * The expected list is `find-link CWD --claude -f -j`: every rule file
 * Claude Code loads at startup in the session's folder, with its @ imports. The loaded list is read
 * from the transcript: each "Contents of PATH (... instructions ...):" block
 * Claude Code inlines, plus each Markdown file a Read call opened. Paths are
 * compared after resolving links, so ~/icloud and ~/Library/Mobile Documents
 * meet.
 *
 * Run once per session from hook.ts's Stop hook. It writes every loaded file,
 * whatever find-link says, in tree -J form (one file entry each, in load
 * order) to ~/tmp/startup_read_files_<session-id>.json, and warns when an
 * expected file is missing. It never blocks.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** A find-link tree -J entry. */
export type TreeNode = { type: string; name: string; import?: boolean; target?: string; contents?: TreeNode[] };

/** Folders whose every .md and .txt file must load; checked at lint time by checks/rules_loaded.py too. */
export const REQUIRED_DIRS = ["~/repos/agent1/docs/rules"];

/** Every .md and .txt file under DIR, real paths; none when DIR is missing. */
export function requiredFiles(dir: string): string[] {
	const out: string[] = [];
	const walk = (folder: string): void => {
		let names: string[];
		try {
			names = readdirSync(folder).sort();
		} catch {
			return;
		}
		for (const name of names) {
			const path = join(folder, name);
			if (statSync(path, { throwIfNoEntry: false })?.isDirectory()) walk(path);
			else if (/\.(md|txt)$/.test(name)) out.push(real(path));
		}
	};
	walk(real(dir));
	return out;
}

const CONTENTS = /Contents of (\/[^"\\\n]+?) \([^()"\\\n]*instructions[^()"\\\n]*\):/g;

/** Real path, links resolved; the path itself when it does not exist. */
export function real(path: string): string {
	const full = path.startsWith("~/") ? homedir() + path.slice(1) : path;
	try {
		return realpathSync(full);
	} catch {
		return full;
	}
}

/** Files the transcript shows loaded: inlined instruction files, then Markdown files Read opened. */
export function loadedFiles(transcript: string): string[] {
	const files = new Set<string>();
	for (const match of transcript.matchAll(CONTENTS)) files.add(match[1]);
	for (const line of transcript.split("\n")) {
		if (!line.includes('"tool_use"') || !line.includes('"Read"')) continue;
		let entry: { message?: { content?: unknown } };
		try {
			entry = JSON.parse(line);
		} catch {
			continue;
		}
		const content = entry.message?.content;
		if (!Array.isArray(content)) continue;
		for (const block of content) {
			const path = block?.type === "tool_use" && block.name === "Read" ? block.input?.file_path : undefined;
			if (typeof path === "string" && /\.(md|txt)$/.test(path)) files.add(path);
		}
	}
	return [...files];
}

/** Files Claude Code inlined itself: the "Contents of" blocks only. */
export function inlinedFiles(transcript: string): string[] {
	return [...new Set([...transcript.matchAll(CONTENTS)].map((match) => match[1]))];
}

/** `find-link CWD --claude`: the sources Claude Code loads there; null when find-link fails. */
export function claudeTrees(cwd: string): TreeNode[] | null {
	const run = spawnSync("find-link", [cwd, "--claude", "-f", "-j"], { encoding: "utf8", timeout: 20_000 });
	if (run.status !== 0) return null;
	try {
		return (JSON.parse(run.stdout) as TreeNode[]).filter((node) => node.type !== "report");
	} catch {
		return null;
	}
}

/** Every file a tree names, real paths. */
export function treeFiles(node: TreeNode, out: Set<string> = new Set()): Set<string> {
	if (node.type === "file") out.add(real(node.name));
	for (const child of node.contents ?? []) treeFiles(child, out);
	return out;
}

/** The tree -J text find-link prints: one line per entry, then the report. */
export function filesJson(files: string[]): string {
	return treeJson(files.map((name) => ({ type: "file", name })));
}

/** TREES as tree -J text. */
export function treeJson(trees: TreeNode[]): string {
	const lines: string[] = [];
	let files = 0;
	const write = (node: TreeNode, indent: string, last: boolean): void => {
		files += node.type === "file" ? 1 : 0;
		const { contents, ...head } = node;
		const text = JSON.stringify(head).slice(0, -1);
		if (!contents?.length) {
			lines.push(`${indent}${text}}${last ? "" : ","}`);
			return;
		}
		lines.push(`${indent}${text},"contents":[`);
		contents.forEach((child, i) => write(child, `${indent}    `, i === contents.length - 1));
		lines.push(`${indent}]}${last ? "" : ","}`);
	};
	trees.forEach((tree, i) => write(tree, "    ", i === trees.length - 1));
	return `[\n${lines.join("\n")}\n,    ${JSON.stringify({ type: "report", directories: 0, files })}\n]\n`;
}

export type Check = { loaded: string[]; missing: string[]; extra: string[]; failed: boolean; required: string[] };

/** Compare what the transcript loaded with what `find-link CWD --claude` expects. */
export function check(
	transcript: string,
	cwd: string,
	expect: (cwd: string) => TreeNode[] | null = claudeTrees,
	dirs: string[] = REQUIRED_DIRS,
): Check {
	const loaded = loadedFiles(transcript);
	const have = new Set(loaded.map(real));
	const trees = expect(cwd);
	const required = dirs.flatMap(requiredFiles).filter((path) => !have.has(path));
	const result: Check = { loaded, missing: [], extra: [], failed: trees === null, required };
	if (!trees) return result;
	const expected = new Set<string>();
	for (const tree of trees) treeFiles(tree, expected);
	result.missing = [...expected].filter((path) => !have.has(path)).sort();
	result.extra = inlinedFiles(transcript).filter((path) => !expected.has(real(path)));
	return result;
}

/** The warning shown to the user; empty when every file was loaded. */
export function warning(result: Check, saved: string): string {
	const show = (path: string) => path.replace(homedir(), "~");
	const lines: string[] = [];
	if (result.required.length) {
		lines.push(`ERROR: Startup read: ${result.required.length} required rule file(s) were not loaded:`);
		lines.push(...result.required.map((path) => `  ! ${show(path)}`));
		lines.push("  Fix: @ import each from docs/rules/README.md, or move it out of docs/rules.");
	}
	if (result.missing.length) {
		lines.push(`Startup read: ${result.missing.length} file(s) find-link --claude expects were not loaded:`);
		lines.push(...result.missing.map((path) => `  - ${show(path)}`));
	}
	if (result.extra.length) {
		lines.push(`Startup read: ${result.extra.length} file(s) Claude Code loaded that find-link --claude does not expect:`);
		lines.push(...result.extra.map((path) => `  + ${show(path)}`));
	}
	if (result.failed) lines.push("Startup read: find-link --claude failed");
	if (lines.length) lines.push(`Loaded files: ${show(saved)}`);
	return lines.join("\n");
}
