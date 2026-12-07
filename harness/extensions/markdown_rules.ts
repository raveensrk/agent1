/**
 * markdown rules: docs/rules/markdown.md enters the context only when a
 * Markdown file is read, created or edited, once per session.
 *
 * The user asked for it on 2026-12-07: a session that never touches a .md file
 * should not carry the Markdown rules, and one that does must not be able to
 * skip them. Loading the file at session start spent context in every session;
 * naming it as a topic file left the read to the agent, which skipped it.
 *
 * What counts as touching a .md file:
 * - a read, write or edit tool call on a .md path (Claude Code Read, Write,
 *   Edit, MultiEdit, NotebookEdit; pi read, write, edit);
 * - a shell command that names a .md path (cat, sed -i, echo >, mv, cp);
 * - a Codex apply_patch that adds or updates a .md file.
 * A delete does not count: `rm`, `git rm` and a patch's Delete File write no
 * Markdown, so the rules have nothing to shape.
 *
 * One function, mdPaths, decides it for all three harnesses: pi through the
 * tool_result handler below, Claude Code and Codex through `hook.ts markdown`
 * on PostToolUse.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const RULES_PATH = join(homedir(), "repos/agent1/docs/rules/markdown.md");

const MD = /\.(md|markdown)$/i;
const PATH_KEYS = ["file_path", "path", "notebook_path"];
const COMMAND_KEYS = ["command", "cmd"];
const PATCH_KEYS = ["patch", "input"];
const DELETERS = /^(?:rm|unlink|trash|git\s+rm)$/;

function strings(input: Record<string, unknown>, keys: string[]): string[] {
	const found: string[] = [];
	for (const key of keys) {
		const value = input[key];
		if (typeof value === "string") found.push(value);
		else if (Array.isArray(value)) found.push(value.filter((v) => typeof v === "string").join(" "));
	}
	return found;
}

/** The .md paths a shell COMMAND names, skipping segments that only delete. */
export function commandMdPaths(command: string): string[] {
	const found: string[] = [];
	for (const segment of command.split(/\|\||&&|[;|\n]/)) {
		const words = segment.trim().split(/\s+/).filter(Boolean);
		const head = words[0] === "git" ? `git ${words[1] ?? ""}` : (words[0] ?? "");
		if (DELETERS.test(head.split("/").pop() ?? "")) continue;
		for (const word of words) {
			const bare = word.replace(/^[<>]+|^["'`(]+|["'`);,]+$/g, "").replace(/^\d?>>?/, "");
			if (MD.test(bare)) found.push(bare);
		}
	}
	return found;
}

/** The .md files a Codex PATCH adds or updates; Delete File is left out. */
export function patchMdPaths(patch: string): string[] {
	const found: string[] = [];
	for (const line of patch.split("\n")) {
		const hit = line.match(/^\*\*\* (?:Add|Update) File: (.+)$/) ?? line.match(/^\*\*\* Move to: (.+)$/);
		if (hit && MD.test(hit[1].trim())) found.push(hit[1].trim());
	}
	return found;
}

/** The .md paths one tool call touches, or [] when it touches none. */
export function mdPaths(input: Record<string, unknown> | undefined): string[] {
	if (!input) return [];
	const found = strings(input, PATH_KEYS).filter((path) => MD.test(path));
	for (const command of strings(input, COMMAND_KEYS)) found.push(...commandMdPaths(command));
	for (const patch of strings(input, PATCH_KEYS)) found.push(...patchMdPaths(patch));
	return found;
}

/** docs/rules/markdown.md without its frontmatter, framed for the context. */
export function rulesText(path: string = RULES_PATH, touched: string[] = []): string {
	let text: string;
	try {
		text = readFileSync(path, "utf8");
	} catch {
		return `## Markdown rules\n\n${path} is missing, so the Markdown rules did not load. Read it before writing Markdown.`;
	}
	const body = text.replace(/^---\n[\s\S]*?\n---\n/, "").trim();
	const why = touched.length ? ` (this session touched ${touched[0]})` : "";
	return [
		`## Markdown rules (loaded from ~/repos/agent1/docs/rules/markdown.md${why})`,
		"",
		"Loaded once, because a Markdown file was read or written. Follow them for every .md file in this session.",
		"",
		body,
	].join("\n");
}

export default function (pi: ExtensionAPI) {
	let loaded = false;

	pi.on("session_start", () => {
		loaded = false;
	});

	pi.on("tool_result", (event) => {
		if (loaded) return;
		const touched = mdPaths(event.input);
		if (touched.length === 0) return;
		loaded = true;
		// Replacing content drops structuredContent unless it is passed back.
		return {
			content: [...event.content, { type: "text", text: `\n\n${rulesText(RULES_PATH, touched)}` }],
			structuredContent: event.structuredContent,
		};
	});
}
