/**
 * error_menu: the errors a turn hit come back as a menu of fixes when it ends.
 *
 * Two halves, as the user picked them. A cheap text scan decides whether the
 * turn hit anything at all: a failed tool call, or an error sign in the output
 * of a command or an MCP tool (a command that exits 0 can still print
 * "fatal:"), or a failure outside any call: an MCP server that did not
 * connect, or a hook that exited non-zero, at startup or later. Only on a hit is the model woken, and it does the judging a regex
 * cannot: which of the hits changed the outcome or needs a fix. For those it
 * prints one table and asks one question each - fix now, add a task, ignore
 * always or skip. A clean turn costs nothing.
 *
 * An error is offered once per session. "Ignore always" appends a phrase to
 * IGNORE_PATH, one per line, and a hit that contains a phrase is dropped.
 *
 * Claude Code runs it at Stop, through harness/hook.ts, in attended sessions
 * only: a menu waits for an answer, so an unattended run gets its hits in
 * LOG_PATH instead and is never held. Sub-agents are not wired. pi is not
 * wired yet; the default export is empty so pi can load the file.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const STATE = join(homedir(), ".local/state/agent1");
/** One phrase per line; a hit containing one is never offered. `#` starts a comment. */
export const IGNORE_PATH = join(STATE, "error_ignore.txt");
/** Where an unattended run's hits go, one JSON object per line. */
export const LOG_PATH = join(STATE, "errors.log");
/** Hits handed to the model at one stop, and errors it may ask about. */
export const MAX_HITS = 12;
export const MAX_ASKED = 4;

/** Tools whose output is other people's text (a file, a page, a search), so a sign in it says nothing. */
const QUOTING = /^(Read|Grep|Glob|Edit|Write|NotebookEdit|ToolSearch|Skill|Agent|WebFetch|WebSearch|AskUserQuestion)$/;
/** A failed call that is the user's own choice, not an error. */
const DECLINED = /user (doesn't want|does not want|rejected|denied|declined)|was rejected by the user/i;
/** A longer line is data (minified code, a JSON blob), not a message. */
const MAX_LINE = 300;

const SIGNS = [
	/^(fatal|error|panic|aborted?)\b\s*[:!]/i,
	/^Traceback \(most recent call last\)/,
	/^\S{1,40}: (cannot|can't|could not|couldn't|unable to|failed to)\b/i,
	/\b(command not found|No such file or directory|Permission denied|Operation not permitted|Connection refused|not a git repository|Unable to find application|is not connected|did not respond|timed out)\b/i,
	/\(HTTP [45]\d\d\)/,
	/"status":\s*"?[45]\d\d"?/,
	/\b(ENOENT|EACCES|ECONNREFUSED|ETIMEDOUT)\b/,
];

export type Hit = { key: string; tool: string; call: string; lines: string[] };

type Block = { type?: string; id?: string; name?: string; input?: Record<string, unknown>; text?: string; tool_use_id?: string; content?: unknown; is_error?: boolean };
type Attachment = {
	type?: string;
	failedMcpServers?: { name?: string; errorCode?: string; error?: string }[];
	hookName?: string;
	command?: string;
	stderr?: string;
	exitCode?: number;
};
type Entry = { type?: string; isMeta?: boolean; isSidechain?: boolean; message?: { content?: unknown }; attachment?: Attachment };

/**
 * A failure Claude Code records outside any tool call, as it writes them
 * (measured with a failing SessionStart hook and a missing MCP binary,
 * 2026-12-01): `failedMcpServers` on a deferred_tools_delta attachment, and a
 * hook_non_blocking_error attachment.
 */
function sessionHits(attachment: Attachment): Hit[] {
	const found: Hit[] = [];
	for (const server of attachment.failedMcpServers ?? []) {
		const name = server?.name ?? "unknown";
		const line = (server?.error ?? server?.errorCode ?? "failed to connect").slice(0, MAX_LINE);
		found.push({ key: `mcp:${name}:${server?.errorCode ?? ""}`, tool: "MCP server", call: `${name} failed to connect`, lines: [line] });
	}
	if (attachment.type === "hook_non_blocking_error") {
		const name = attachment.hookName ?? "hook";
		const line = (attachment.stderr || `exit ${attachment.exitCode ?? "?"}`).split("\n").map((part) => part.trim()).find(Boolean) ?? "failed";
		const hit = { tool: `${name} hook`, call: callText("hook", { command: attachment.command ?? "" }), lines: [line.slice(0, MAX_LINE)] };
		found.push({ key: hitKey(hit.tool, `${hit.call} ${line}`), ...hit });
	}
	return found;
}

/** The lines of a tool's output that carry an error sign. */
export function signLines(text: string): string[] {
	return text
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line && line.length <= MAX_LINE && SIGNS.some((sign) => sign.test(line)));
}

function blockText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content.filter((part) => part?.type === "text").map((part) => part.text).join("\n");
}

function callText(tool: string, input: Record<string, unknown> = {}): string {
	const text = typeof input.command === "string" ? input.command : JSON.stringify(input);
	const line = text.replace(/\s+/g, " ").trim();
	return line.length > 160 ? `${line.slice(0, 157)}...` : line;
}

/** The same error twice has the same key: the tool and its first line, numbers flattened. */
function hitKey(tool: string, line: string): string {
	return `${tool}:${line.toLowerCase().replace(/\d+/g, "#").slice(0, 120)}`;
}

/**
 * Every tool result since the user's last prompt that failed or shows a sign,
 * after every session failure so far: those belong to no turn, so they wait
 * for the first stop that sees them. A prompt is a user entry that is not a
 * tool result and not harness-made.
 */
export function turnHits(transcript: string): Hit[] {
	const calls = new Map<string, { tool: string; input?: Record<string, unknown> }>();
	const session = new Map<string, Hit>();
	let hits = new Map<string, Hit>();
	for (const line of transcript.split("\n")) {
		if (!line.includes('"user"') && !line.includes('"tool_use"') && !line.includes('"attachment"')) continue;
		let entry: Entry;
		try {
			entry = JSON.parse(line);
		} catch {
			continue;
		}
		if (entry.isSidechain) continue;
		if (entry.type === "attachment") {
			for (const hit of sessionHits(entry.attachment ?? {})) if (!session.has(hit.key)) session.set(hit.key, hit);
			continue;
		}
		if (entry.type !== "user" && entry.type !== "assistant") continue;
		const content = entry.message?.content;
		const blocks: Block[] = Array.isArray(content) ? content : [];
		if (entry.type === "assistant") {
			for (const block of blocks) if (block?.type === "tool_use" && block.id) calls.set(block.id, { tool: block.name ?? "tool", input: block.input });
			continue;
		}
		const results = blocks.filter((block) => block?.type === "tool_result");
		if (results.length === 0) {
			if (!entry.isMeta) hits = new Map();
			continue;
		}
		for (const result of results) {
			const call = calls.get(result.tool_use_id ?? "") ?? { tool: "tool" };
			const text = blockText(result.content);
			if (result.is_error && DECLINED.test(text)) continue;
			let lines = QUOTING.test(call.tool) ? [] : signLines(text);
			if (lines.length === 0 && result.is_error) lines = [text.split("\n").map((part) => part.trim()).find(Boolean)?.slice(0, MAX_LINE) ?? "failed"];
			if (lines.length === 0) continue;
			const key = hitKey(call.tool, lines[0]);
			if (!hits.has(key)) hits.set(key, { key, tool: call.tool, call: callText(call.tool, call.input), lines: lines.slice(0, 3) });
		}
	}
	return [...session.values(), ...hits.values()];
}

/** The phrases in the ignore file's text. */
export function ignorePhrases(file: string): string[] {
	return file.split("\n").map((line) => line.trim().toLowerCase()).filter((line) => line && !line.startsWith("#"));
}

/** The hits not yet offered this session and not ignored for good. */
export function freshHits(hits: Hit[], seen: string[], phrases: string[]): Hit[] {
	const old = new Set(seen);
	return hits.filter((hit) => {
		const text = `${hit.call}\n${hit.lines.join("\n")}`.toLowerCase();
		return !old.has(hit.key) && !phrases.some((phrase) => text.includes(phrase));
	});
}

/** What the model is handed at Stop: the hits, how to judge them, and the exact menu call. */
export function errorBlock(hits: Hit[], ignoreCommand: string): string {
	const shown = hits.slice(0, MAX_HITS);
	const list = shown.map((hit, i) => `${i + 1}. ${hit.tool}: ${hit.call}\n${hit.lines.map((line) => `     ${line}`).join("\n")}`).join("\n");
	const more = hits.length > shown.length ? `\n(${hits.length - shown.length} more not shown)` : "";
	return (
		`Error check: a text scan found ${hits.length} possible error(s) in this turn's tool output or in the session's startup. Some may be expected or harmless.\n` +
		`${list}${more}\n\n` +
		"Judge each one. Real means it changed the outcome or still needs a fix. Not real: an expected probe result " +
		"(a 404 that answered the question), or one already worked around with nothing left to fix.\n" +
		"- None real: end the turn now with no further text.\n" +
		`- Otherwise, for at most ${MAX_ASKED} real errors, costliest first: print one table (error, cause, fix), ` +
		"then ask about each with its own call:\n" +
		'  AskUserQuestion({questions: [{question: "<the error in one line>. Fix: <the fix in one line>. What should happen?", ' +
		'header: "Error fix", multiSelect: false, options: [' +
		'{label: "Fix now (Recommended)", description: "<what the fix does>"}, ' +
		'{label: "Add a task", description: "File the fix in task-router-2 and carry on"}, ' +
		'{label: "Ignore always", description: "Never offer this error again"}, ' +
		'{label: "Skip", description: "Do nothing; it may be offered again next session"}]}]})\n' +
		"  Fix now: do the fix; a destructive or outward-facing step still needs its own yes.\n" +
		"  Add a task: file it with the task-router-2 skill.\n" +
		`  Ignore always: run  ${ignoreCommand} "<a short phrase from the error line>"`
	);
}

/** pi is not wired yet: it needs its own turn-end scan and uses ask_question for the menu. */
export default function (_pi: ExtensionAPI) {}
