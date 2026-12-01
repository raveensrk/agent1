#!/usr/bin/env -S node --experimental-strip-types --no-warnings
/**
 * hook: agent1's harness for Claude Code, through the hook contract.
 *
 * pi runs harness/extensions/*.ts in process. Claude Code runs this file once
 * per hook event, wired in harness/claude_hooks.json (named by .claude-plugin/plugin.json), and it calls the same exported
 * functions - so a rule lives in one place and both harnesses enforce it.
 *
 *   guard      PreToolUse         command_guard on Bash, edit_guard on Edit,
 *                                 shared_tree_guard on Bash, Edit and Write;
 *                                 exit 2 blocks, stderr is the reason
 *   lint       Stop               harness lint over the files this session
 *                                 edited, read from the transcript; at most
 *                                 MAX_CONTINUATIONS nudges per session
 *   question   Stop, SubagentStop  question_guard: a reply that ends with a
 *                                 question is handed back, to be asked with
 *                                 the question tool; at most
 *                                 MAX_QUESTION_BLOCKS times in a row. A
 *                                 sub-agent is handed back once, to state
 *                                 the open decision for its parent
 *   nudge      PostToolUse(Failure)  failure_nudge: a line to the user after
 *                                 NUDGE_AT failures in a row; also settles
 *                                 shared_tree_guard after the call
 *   errors     Stop               error_menu: the turn's failed calls and
 *                                 error signs, and the session's failed MCP
 *                                 servers and hooks, each offered once per session,
 *                                 handed back to be judged and asked as a
 *                                 menu of fixes; an unattended run logs them
 *                                 instead and is never held
 *   rules      SessionStart       rules_context plus the telegraph rule, as
 *                                 additionalContext
 *   error-ignore <phrase>|list    add a phrase to the errors ignore file, or
 *                                 print the file
 *   telegraph  on|off|status      the shared voice-rule switch (/telegraph)
 *
 * Per-session state (lint nudges, question blocks, failure streak, trees seen) is in
 * ~/.local/state/agent1/sessions/<session_id>.json; the errors already
 * offered are beside it in <session_id>.errors.json, a file of their own
 * because the Stop hooks run at once and would overwrite each other.
 *
 * Reads the event on stdin, the transcript it names, docs/rules/README.md, docs/rules/experimental.md
 * and harness/extensions/telegraph.md under ~/repos/agent1, and the switch in
 * ~/.local/state/agent1/telegraph.json; lint runs ~/repos/agent1/harness/lint.py.
 * Writes the session state above and, for telegraph on|off, the switch; errors
 * reads ~/.local/state/agent1/error_ignore.txt and writes errors.log there.
 * HOME locates every path. CLAUDE_CODE_SESSION_ATTENDED=0, which Claude Code
 * sets for a run with no one watching, turns the errors menu into a log line.
 *
 * Exit: 0 allow, with the hook's JSON on stdout when it has something to say;
 * 2 block (guard), stderr the reason; 1 usage error.
 *
 * Usage: node --experimental-strip-types harness/hook.ts <command> < event.json
 *        harness/hook.ts -h | --help | help
 * Example: node --experimental-strip-types harness/hook.ts telegraph status
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { commandBlock } from "./extensions/command_guard.ts";
import { editHit } from "./extensions/edit_guard.ts";
import { errorBlock, freshHits, IGNORE_PATH, ignorePhrases, LOG_PATH, turnHits } from "./extensions/error_menu.ts";
import { NUDGE_AT, nudgeText } from "./extensions/failure_nudge.ts";
import { type Finding, key, lint, findingsMessage, MAX_CONTINUATIONS } from "./extensions/harness_lint.ts";
import { MAX_QUESTION_BLOCKS, questionBlock, STEER } from "./extensions/question_guard.ts";
import { sharedTreeBlock, sharedTreeSettle, type Trees } from "./extensions/shared_tree_guard.ts";
import { currentRules } from "./extensions/rules_context.ts";
import { readEnabled, readRule, ruleSection, RULE_PATH, writeEnabled } from "./extensions/telegraph.ts";

const STATE_DIR = join(homedir(), ".local/state/agent1/sessions");
const EDIT_TOOLS = new Set(["Edit", "Write", "NotebookEdit"]);
const BLOCK = 2;

type Event = {
	session_id?: string;
	transcript_path?: string;
	cwd?: string;
	hook_event_name?: string;
	tool_name?: string;
	tool_input?: Record<string, unknown>;
	last_assistant_message?: string;
	agent_transcript_path?: string;
	stop_hook_active?: boolean;
};

type State = { reported: string[]; continuations: number; streak: number; trees: Trees; questions: number };
const TREE_TOOLS = new Set(["Bash", "Edit", "Write"]);

function readStdin(): Event {
	try {
		return JSON.parse(readFileSync(0, "utf8")) as Event;
	} catch {
		return {};
	}
}

function statePath(event: Event): string {
	return join(STATE_DIR, `${(event.session_id ?? "unknown").replace(/[^\w-]/g, "_")}.json`);
}

function loadState(event: Event): State {
	try {
		return { reported: [], continuations: 0, streak: 0, trees: {}, questions: 0, ...JSON.parse(readFileSync(statePath(event), "utf8")) };
	} catch {
		return { reported: [], continuations: 0, streak: 0, trees: {}, questions: 0 };
	}
}

function saveState(event: Event, state: State): void {
	mkdirSync(STATE_DIR, { recursive: true });
	writeFileSync(statePath(event), `${JSON.stringify(state)}\n`);
}

/** Refuse a call into a tree someone else is changing, once per tree. */
function sharedTree(event: Event): number {
	if (!TREE_TOOLS.has(event.tool_name ?? "") || !event.session_id) return 0;
	const state = loadState(event);
	const reason = sharedTreeBlock(state.trees, event.tool_name ?? "", event.tool_input ?? {}, event.cwd ?? process.cwd());
	saveState(event, state);
	if (!reason) return 0;
	process.stderr.write(`${reason}\n`);
	return BLOCK;
}

/** Refuse a Bash command or an Edit the same way pi does. */
function guard(event: Event): number {
	return guardCall(event) || sharedTree(event);
}

function guardCall(event: Event): number {
	const input = event.tool_input ?? {};
	if (event.tool_name === "Bash" && typeof input.command === "string") {
		const reason = commandBlock(input.command);
		if (!reason) return 0;
		process.stderr.write(`${reason}\n`);
		return BLOCK;
	}
	// replace_all asks for every occurrence, so "exactly once" does not apply.
	if (event.tool_name !== "Edit" || input.replace_all === true) return 0;
	if (typeof input.file_path !== "string") return 0;
	let text: string;
	try {
		text = readFileSync(input.file_path, "utf8");
	} catch {
		return 0;
	}
	const reason = editHit(input.file_path, text, [{ oldText: input.old_string }]);
	if (!reason) return 0;
	process.stderr.write(`${reason}\n`);
	return BLOCK;
}

/** Every file an Edit, Write or NotebookEdit call named in the transcript. */
export function editedFiles(transcript: string): string[] {
	const files = new Set<string>();
	for (const line of transcript.split("\n")) {
		if (!line.includes('"tool_use"')) continue;
		let entry: { message?: { content?: unknown } };
		try {
			entry = JSON.parse(line);
		} catch {
			continue;
		}
		const content = entry.message?.content;
		if (!Array.isArray(content)) continue;
		for (const block of content) {
			if (block?.type !== "tool_use" || !EDIT_TOOLS.has(block.name)) continue;
			const path = block.input?.file_path ?? block.input?.notebook_path;
			if (typeof path === "string") files.add(path);
		}
	}
	return [...files];
}

/** Hand new findings in the session's edited files back to the agent. */
async function stop(event: Event): Promise<number> {
	if (!event.transcript_path) return 0;
	const state = loadState(event);
	if (state.continuations >= MAX_CONTINUATIONS) return 0;

	let transcript: string;
	try {
		transcript = readFileSync(event.transcript_path, "utf8");
	} catch {
		return 0;
	}
	const files = editedFiles(transcript);
	if (files.length === 0) return 0;

	const seen = new Set(state.reported);
	const report = await lint(files, event.cwd ?? process.cwd());
	const fresh = report.findings.filter((f: Finding) => !seen.has(key(f)));
	const failures = report.failures.filter((f) => !seen.has(key(f)));
	if (fresh.length === 0 && failures.length === 0) return 0;

	state.reported.push(...fresh.map(key), ...failures.map(key));
	state.continuations += 1;
	saveState(event, state);
	process.stdout.write(`${JSON.stringify({ decision: "block", reason: findingsMessage(fresh, failures) })}\n`);
	return 0;
}

/** The text of the last assistant message in the transcript that has any. */
export function lastReply(transcript: string): string {
	const lines = transcript.split("\n");
	for (let i = lines.length - 1; i >= 0; i--) {
		if (!lines[i].includes('"assistant"')) continue;
		let entry: { type?: string; message?: { content?: unknown } };
		try {
			entry = JSON.parse(lines[i]);
		} catch {
			continue;
		}
		const content = entry.message?.content;
		if (entry.type !== "assistant" || !Array.isArray(content)) continue;
		const text = content.filter((block) => block?.type === "text").map((block) => block.text).join("\n");
		if (text.trim()) return text;
	}
	return "";
}

/** Hand a reply that ends with a plain-text question back to the agent. */
function question(event: Event): number {
	const sub = event.hook_event_name === "SubagentStop";
	const transcript = sub ? event.agent_transcript_path : event.transcript_path;
	let reply = event.last_assistant_message;
	if (typeof reply !== "string" && transcript) {
		try {
			reply = lastReply(readFileSync(transcript, "utf8"));
		} catch {
			return 0;
		}
	}
	if (sub) {
		// Sub-agents share the session's state file, so the harness's own flag caps this at one block.
		const reason = event.stop_hook_active ? undefined : questionBlock(reply ?? "", STEER.subagent);
		if (reason) process.stdout.write(`${JSON.stringify({ decision: "block", reason })}\n`);
		return 0;
	}
	const state = loadState(event);
	const reason = state.questions < MAX_QUESTION_BLOCKS ? questionBlock(reply ?? "") : undefined;
	const blocks = reason ? state.questions + 1 : 0;
	if (blocks !== state.questions) saveState(event, { ...state, questions: blocks });
	if (reason) process.stdout.write(`${JSON.stringify({ decision: "block", reason })}\n`);
	return 0;
}

function readOr(path: string, fallback: string): string {
	try {
		return readFileSync(path, "utf8");
	} catch {
		return fallback;
	}
}

const IGNORE_COMMAND = `node --experimental-strip-types ${join(homedir(), "repos/agent1/harness/hook.ts")} error-ignore`;

/** Hand the turn's new errors back to be judged and asked as a menu; log them when no one is watching. */
function errors(event: Event): number {
	// stop_hook_active: this stop follows a block, so its errors were handed over at the stop before.
	if (event.stop_hook_active || !event.transcript_path) return 0;
	const transcript = readOr(event.transcript_path, "");
	if (!transcript) return 0;
	const seenPath = statePath(event).replace(/\.json$/, ".errors.json");
	let seen: string[] = [];
	try {
		seen = JSON.parse(readFileSync(seenPath, "utf8"));
	} catch {}
	const hits = freshHits(turnHits(transcript), seen, ignorePhrases(readOr(IGNORE_PATH, "")));
	if (hits.length === 0) return 0;
	mkdirSync(STATE_DIR, { recursive: true });
	writeFileSync(seenPath, `${JSON.stringify([...seen, ...hits.map((hit) => hit.key)])}\n`);
	if (process.env.CLAUDE_CODE_SESSION_ATTENDED === "0") {
		const at = new Date().toISOString();
		const rows = hits.map((hit) => JSON.stringify({ at, session: event.session_id, cwd: event.cwd, tool: hit.tool, call: hit.call, lines: hit.lines }));
		appendFileSync(LOG_PATH, `${rows.join("\n")}\n`);
		return 0;
	}
	process.stdout.write(`${JSON.stringify({ decision: "block", reason: errorBlock(hits, IGNORE_COMMAND) })}\n`);
	return 0;
}

/** Add a phrase to the ignore file, or print the file. */
function errorIgnore(phrase: string): number {
	if (!phrase) {
		process.stderr.write('usage: hook.ts error-ignore "<phrase>"|list\n');
		return 1;
	}
	if (phrase !== "list") {
		mkdirSync(dirname(IGNORE_PATH), { recursive: true });
		const file = readOr(IGNORE_PATH, "");
		if (!ignorePhrases(file).includes(phrase.toLowerCase())) appendFileSync(IGNORE_PATH, `${file && !file.endsWith("\n") ? "\n" : ""}${phrase}\n`);
	}
	process.stdout.write(`${IGNORE_PATH}:\n${readOr(IGNORE_PATH, "")}`);
	return 0;
}

/** Count failures in a row; tell the user once when the streak hits NUDGE_AT. */
function nudge(event: Event): number {
	const state = loadState(event);
	const failed = event.hook_event_name === "PostToolUseFailure";
	const before = state.streak;
	state.streak = failed ? state.streak + 1 : 0;
	const settled =
		TREE_TOOLS.has(event.tool_name ?? "") &&
		sharedTreeSettle(state.trees, event.tool_name ?? "", event.tool_input ?? {}, event.cwd ?? process.cwd());
	if (state.streak !== before || settled) saveState(event, state);
	if (failed && state.streak === NUDGE_AT) {
		process.stdout.write(`${JSON.stringify({ systemMessage: nudgeText(event.tool_name ?? "a tool") })}\n`);
	}
	return 0;
}

/** The session-start rules, and the voice rule while its switch is on. */
function rules(): number {
	const parts = [currentRules()];
	if (readEnabled()) parts.push(ruleSection(readRule()));
	const context = parts.filter(Boolean).join("\n\n");
	process.stdout.write(
		`${JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context } })}\n`,
	);
	return 0;
}

function telegraph(word: string): number {
	if (word === "on" || word === "off") writeEnabled(word === "on");
	else if (word && word !== "status") {
		process.stderr.write("usage: hook.ts telegraph on|off|status\n");
		return 1;
	}
	const rule = readRule() ? "found" : "MISSING";
	process.stdout.write(
		`telegraph rule: ${readEnabled() ? "on" : "off"} - rule ${rule} at ${RULE_PATH}; ` +
			"pi applies it on the next request, Claude Code on the next session\n",
	);
	return 0;
}

const USAGE =
	"usage: hook.ts guard|lint|question|errors|nudge|rules < event.json\n       hook.ts telegraph on|off|status\n" +
	'       hook.ts error-ignore "<phrase>"|list\n       hook.ts -h|--help|help\n';

/** The header comment at the top of this file, markers stripped: the long help. */
function header(): string {
	const text = readFileSync(new URL(import.meta.url), "utf8");
	return text.slice(text.indexOf("/**") + 3, text.indexOf("*/")).replace(/^[ \t]*\* ?/gm, "").trim();
}

async function main(argv: string[]): Promise<number> {
	const [command, arg = ""] = argv;
	if (command === "-h" || command === "--help") {
		process.stdout.write(`${header().split("\n\n")[0]}\n${USAGE}`);
		return 0;
	}
	if (command === "help") {
		process.stdout.write(`${header()}\n`);
		return 0;
	}
	if (command === "telegraph") return telegraph(arg.trim().toLowerCase());
	if (command === "error-ignore") return errorIgnore(arg.trim());
	if (command === "errors") return errors(readStdin());
	if (command === "rules") return rules();
	if (command === "guard") return guard(readStdin());
	if (command === "nudge") return nudge(readStdin());
	if (command === "lint") return stop(readStdin());
	if (command === "question") return question(readStdin());
	process.stderr.write(USAGE);
	return 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
	process.exitCode = await main(process.argv.slice(2));
}
