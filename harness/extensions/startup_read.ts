/**
 * startup_read: did Claude Code load every startup rule file?
 *
 * The expected list is what `find-link FILE -I -R -H -f -j` walks from each
 * CLAUDE.md the session loaded: the @ import tree. The loaded list is read
 * from the transcript: each "Contents of PATH (... instructions ...):" block
 * Claude Code inlines, plus each Markdown file a Read call opened. Paths are
 * compared after resolving links, so ~/icloud and ~/Library/Mobile Documents
 * meet.
 *
 * Run once per session from hook.ts's Stop hook. It writes the loaded files,
 * in find-link's tree -J form, to ~/tmp/startup_read_files_<session-id>.json,
 * and warns when a file is missing. It never blocks.
 */
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename } from "node:path";

/** A find-link tree -J entry. */
export type TreeNode = { type: string; name: string; import?: boolean; target?: string; contents?: TreeNode[] };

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

/** The startup roots: every CLAUDE.md the session loaded. */
export function roots(loaded: string[]): string[] {
	return loaded.filter((path) => basename(path) === "CLAUDE.md");
}

/** find-link's import tree from ROOT, full paths; null when find-link fails. */
export function importTree(root: string): TreeNode | null {
	const run = spawnSync("find-link", [root, "-I", "-R", "-H", "-f", "-j"], { encoding: "utf8", timeout: 20_000 });
	if (run.status !== 0) return null;
	try {
		return (JSON.parse(run.stdout) as TreeNode[])[0];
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

/** TREE with only the files in LOADED kept; a dropped file's loaded children move up to its place. */
export function prune(node: TreeNode, loaded: Set<string>): TreeNode[] {
	const kids = (node.contents ?? []).flatMap((child) => prune(child, loaded));
	if (node.type !== "file" || !loaded.has(real(node.name))) return kids;
	const kept: TreeNode = { type: "file", name: node.name };
	if (node.import) kept.import = true;
	if (kids.length) kept.contents = kids;
	return [kept];
}

/** The tree -J text find-link prints: one line per entry, then the report. */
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

export type Check = { trees: TreeNode[]; missing: string[]; roots: string[]; failed: string[] };

/** Compare what the transcript loaded with what find-link expects. */
export function check(transcript: string, tree: (root: string) => TreeNode | null = importTree): Check {
	const loaded = loadedFiles(transcript);
	const have = new Set(loaded.map(real));
	const result: Check = { trees: [], missing: [], roots: roots(loaded), failed: [] };
	const expected = new Set<string>();
	for (const root of result.roots) {
		const walked = tree(root);
		if (!walked) {
			result.failed.push(root);
			continue;
		}
		treeFiles(walked, expected);
		result.trees.push(...prune(walked, have));
	}
	result.missing = [...expected].filter((path) => !have.has(path)).sort();
	return result;
}

/** The warning shown to the user; empty when every file was loaded. */
export function warning(result: Check, saved: string): string {
	const show = (path: string) => path.replace(homedir(), "~");
	const lines: string[] = [];
	if (result.missing.length) {
		lines.push(`Startup read: ${result.missing.length} file(s) find-link expects were not loaded:`);
		lines.push(...result.missing.map((path) => `  - ${show(path)}`));
	}
	if (result.failed.length) lines.push(`Startup read: find-link failed on ${result.failed.map(show).join(", ")}`);
	if (lines.length) lines.push(`Loaded files: ${show(saved)}`);
	return lines.join("\n");
}
