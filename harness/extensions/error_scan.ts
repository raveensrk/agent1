/**
 * error_scan: find the errors a session hit, for the all-done skill to review.
 *
 * A cheap text scan finds them: a failed tool call, or an error sign in the
 * output of a command or an MCP tool (a command that exits 0 can still print
 * "fatal:"), or a failure outside any call: an MCP server that did not
 * connect, or a hook that exited non-zero, at startup or later. The scan
 * cannot tell which hits matter - a probe that found nothing looks like a
 * failure - so it only lists them. The model judges them once, when the user
 * runs /all-done: real, harmless or unclear.
 *
 * Claude Code runs it twice, through harness/hook.ts. At Stop it records: a
 * turn's new hits go to LOG_PATH, so a session closed without all-done still
 * leaves them, and the stop is never held. For all-done, `error-list` scans
 * the whole session again and prints the hits. A guard's refusal is not a
 * hit: the guard already named the fix. Sub-agents are not wired. pi is not
 * wired yet; the default export is empty so pi can load the file.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const STATE = join(homedir(), ".local/state/agent1");
/** Where every new hit goes, one JSON object per line. */
export const LOG_PATH = join(STATE, "errors.log");
/** Hits one list prints. */
export const MAX_HITS = 40;

/** Tools whose output is other people's text (a file, a page, a search), so a sign in it says nothing. */
const QUOTING = /^(Read|Grep|Glob|Edit|Write|NotebookEdit|ToolSearch|Skill|Agent|WebFetch|WebSearch|AskUserQuestion)$/;
/** A failed call that is the user's own choice, not an error. */
const DECLINED = /user (doesn't want|does not want|rejected|denied|declined)|was rejected by the user/i;
/** A guard's refusal: the harness at work, and it already named the fix. */
const GUARD = /^PreToolUse:\S+ hook error\b/;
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
 * tool result and not harness-made. With `whole`, every prompt's results
 * count: the session, not the turn.
 */
export function turnHits(transcript: string, whole = false): Hit[] {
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
			if (!entry.isMeta && !whole) hits = new Map();
			continue;
		}
		for (const result of results) {
			const call = calls.get(result.tool_use_id ?? "") ?? { tool: "tool" };
			const text = blockText(result.content);
			if (GUARD.test(text) || (result.is_error && DECLINED.test(text))) continue;
			let lines = QUOTING.test(call.tool) ? [] : signLines(text);
			if (lines.length === 0 && result.is_error) lines = [text.split("\n").map((part) => part.trim()).find(Boolean)?.slice(0, MAX_LINE) ?? "failed"];
			if (lines.length === 0) continue;
			const key = hitKey(call.tool, lines[0]);
			if (!hits.has(key)) hits.set(key, { key, tool: call.tool, call: callText(call.tool, call.input), lines: lines.slice(0, 3) });
		}
	}
	return [...session.values(), ...hits.values()];
}

/** The hits not yet recorded this session. */
export function freshHits(hits: Hit[], seen: string[]): Hit[] {
	const old = new Set(seen);
	return hits.filter((hit) => !old.has(hit.key));
}

/** The hits as a numbered list, each under its call. */
export function hitList(hits: Hit[]): string {
	const shown = hits.slice(0, MAX_HITS);
	const list = shown.map((hit, i) => `${i + 1}. ${hit.tool}: ${hit.call}\n${hit.lines.map((line) => `     ${line}`).join("\n")}\n`).join("");
	return hits.length > shown.length ? `${list}(${hits.length - shown.length} more not shown)\n` : list;
}

/** pi is not wired yet: it needs its own turn-end scan. */
export default function (_pi: ExtensionAPI) {}
