/**
 * triggered rules: a rule file in docs/triggered_rules/ enters the context
 * only when a session reads, creates or edits a file its trigger matches, once
 * per session.
 *
 * The user asked for it on 2026-12-07, starting with docs/triggered_rules/markdown.md:
 * a session that never touches a .md file should not carry the Markdown rules,
 * and one that does must not be able to skip them. Loading the file at session
 * start spent context in every session; naming it as a topic file left the read
 * to the agent, which skipped it.
 *
 * A rule names its trigger in frontmatter, `trigger: "*.md, *.markdown"`:
 * comma-separated globs matched against a file's name (`*` and `?`). A file
 * with no trigger never loads, so the folder's README.md stays out.
 *
 * What counts as touching a file:
 * - a read, write or edit tool call on its path (Claude Code Read, Write,
 *   Edit, MultiEdit, NotebookEdit; pi read, write, edit);
 * - a shell command that names it (cat, sed -i, echo >, mv, cp);
 * - a Codex apply_patch that adds or updates it.
 * A delete does not count: `rm`, `git rm` and a patch's Delete File write
 * nothing, so the rules have nothing to shape. Neither does a failed call: a
 * path counts only when the file exists after the call. Codex hands the hook
 * the output text alone, with no exit code, and on 2026-12-07 a failed
 * `cat ~/repos/agent1/common.md` spent the session's one load.
 * Nor does an agent rule file (the user chose it on 2026-12-07): anything
 * under AGENT_DIRS, or a file named AGENTS.md or CLAUDE.md. Codex's startup
 * `cat`s its rule files, which loaded the Markdown rules in every session
 * before the user touched any Markdown of their own.
 *
 * One function, contextFor, decides it for all three harnesses: pi through the
 * tool_result handler below, Claude Code and Codex through `hook.ts triggered`
 * on PostToolUse.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { memoryContextFor } from "./memory_notes.ts";
import { repoContextFor } from "./repo_rules.ts";

export const RULES_DIR = join(homedir(), "repos/agent1/docs/triggered_rules");

const PATH_KEYS = ["file_path", "path", "notebook_path"];
const COMMAND_KEYS = ["command", "cmd"];
const PATCH_KEYS = ["patch", "input"];
const DELETERS = /^(?:rm|unlink|trash|git\s+rm)$/;

export type Rule = { name: string; path: string; patterns: RegExp[]; body: string };

function strings(input: Record<string, unknown>, keys: string[]): string[] {
	const found: string[] = [];
	for (const key of keys) {
		const value = input[key];
		if (typeof value === "string") found.push(value);
		else if (Array.isArray(value)) found.push(value.filter((v) => typeof v === "string").join(" "));
	}
	return found;
}

/** The words a shell COMMAND names, skipping segments that only delete. */
export function commandPaths(command: string): string[] {
	const found: string[] = [];
	for (const segment of command.split(/\|\||&&|[;|\n]/)) {
		const words = segment.trim().split(/\s+/).filter(Boolean);
		const head = words[0] === "git" ? `git ${words[1] ?? ""}` : (words[0] ?? "");
		if (DELETERS.test(head.split("/").pop() ?? "")) continue;
		for (const word of words) {
			const bare = word.replace(/^\d?>>?/, "").replace(/^[<>]+|^["'`(]+|["'`);,]+$/g, "");
			if (bare && !bare.startsWith("-")) found.push(bare);
		}
	}
	return found;
}

/** The files a Codex PATCH adds, updates or moves to; Delete File is left out. */
export function patchPaths(patch: string): string[] {
	const found: string[] = [];
	for (const line of patch.split("\n")) {
		const hit = line.match(/^\*\*\* (?:Add|Update) File: (.+)$/) ?? line.match(/^\*\*\* Move to: (.+)$/);
		if (hit) found.push(hit[1].trim());
	}
	return found;
}

/** Every path one tool call reads, creates or edits. */
export function touchedPaths(input: Record<string, unknown> | undefined): string[] {
	if (!input) return [];
	const found = strings(input, PATH_KEYS);
	for (const command of strings(input, COMMAND_KEYS)) found.push(...commandPaths(command));
	for (const patch of strings(input, PATCH_KEYS)) found.push(...patchPaths(patch));
	return found;
}

/** A name glob (`*`, `?`) as a whole-name, case-blind RegExp. */
export function globRegExp(glob: string): RegExp {
	const body = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
	return new RegExp(`^${body}$`, "i");
}

/** A rule's trigger globs from its frontmatter TEXT, or [] when it has none. */
export function triggerOf(text: string): RegExp[] {
	const front = text.match(/^---\n([\s\S]*?)\n---\n/);
	const line = front?.[1].match(/^trigger:\s*(.+)$/m);
	if (!line) return [];
	return line[1]
		.trim()
		.replace(/^["']|["']$/g, "")
		.split(",")
		.map((glob) => glob.trim())
		.filter(Boolean)
		.map(globRegExp);
}

/** Every rule in DIR that has a trigger. */
export function loadRules(dir: string = RULES_DIR): Rule[] {
	let names: string[];
	try {
		names = readdirSync(dir).filter((name) => name.endsWith(".md")).sort();
	} catch {
		return [];
	}
	const rules: Rule[] = [];
	for (const name of names) {
		const path = join(dir, name);
		const text = readFileSync(path, "utf8");
		const patterns = triggerOf(text);
		if (patterns.length === 0) continue;
		rules.push({ name, path, patterns, body: text.replace(/^---\n[\s\S]*?\n---\n/, "").trim() });
	}
	return rules;
}

/** Rules a call touching PATHS fires, skipping names in LOADED, each with the path that fired it. */
export function dueRules(paths: string[], loaded: Set<string>, rules: Rule[]): [Rule, string][] {
	const due: [Rule, string][] = [];
	for (const rule of rules) {
		if (loaded.has(rule.name)) continue;
		const hit = paths.find((path) => rule.patterns.some((pattern) => pattern.test(basename(path))));
		if (hit) due.push([rule, hit]);
	}
	return due;
}

/** RULE framed for the context, naming the file that fired it. */
export function ruleText(rule: Rule, touched: string): string {
	const home = homedir();
	const shown = rule.path.startsWith(`${home}/`) ? `~${rule.path.slice(home.length)}` : rule.path;
	return [
		`## Triggered rules: ${rule.name} (loaded from ${shown}, because this session touched ${touched})`,
		"",
		"Loaded once. Follow them for every matching file in this session.",
		"",
		rule.body,
	].join("\n");
}

/** Folders whose files are the agent's own rules, relative to the home folder. */
export const AGENT_DIRS = ["repos/agent1/docs", "repos/agent2", ".codex", ".claude", ".pi"];
const AGENT_FILES = new Set(["agents.md", "claude.md"]);

/** PATH, with a leading ~ expanded, made absolute against CWD. */
function absolute(path: string, cwd: string): string {
	return path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : resolve(cwd, path);
}

/** FULL is an agent rule file: under AGENT_DIRS, or named AGENTS.md or CLAUDE.md. */
export function isAgentRuleFile(full: string): boolean {
	if (AGENT_FILES.has(basename(full).toLowerCase())) return true;
	const home = homedir();
	return AGENT_DIRS.some((dir) => full.startsWith(`${join(home, dir)}/`));
}

/** The context text for one tool call, adding what it loads to LOADED; "" when nothing is due. */
export function contextFor(
	input: Record<string, unknown> | undefined,
	loaded: Set<string>,
	dir: string = RULES_DIR,
	cwd: string = process.cwd(),
): string {
	const paths = touchedPaths(input).filter((path) => {
		const full = absolute(path, cwd);
		return existsSync(full) && !isAgentRuleFile(full);
	});
	if (paths.length === 0) return "";
	const due = dueRules(paths, loaded, loadRules(dir));
	for (const [rule] of due) loaded.add(rule.name);
	return due.map(([rule, touched]) => ruleText(rule, touched)).join("\n\n");
}

export default function (pi: ExtensionAPI) {
	let loaded = new Set<string>();

	pi.on("session_start", () => {
		loaded = new Set<string>();
		repoContextFor(undefined, loaded); // records the start repo
	});

	pi.on("tool_result", (event) => {
		// A call a codemode script made: the model sees only the script's
		// output, so text added here never reaches it, yet the rule would count
		// as loaded. Measured 2026-12-07: startup reads inside codemode spent
		// the load and the later read of notes.md got nothing.
		if (event.parentToolCallId) return;
		const text = [contextFor(event.input, loaded), repoContextFor(event.input, loaded), memoryContextFor(event.input, loaded)]
			.filter(Boolean)
			.join("\n\n");
		if (!text) return;
		// Replacing content drops structuredContent unless it is passed back.
		return {
			content: [...event.content, { type: "text", text: `\n\n${text}` }],
			structuredContent: event.structuredContent,
		};
	});
}
