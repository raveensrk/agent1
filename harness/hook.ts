#!/usr/bin/env -S node --experimental-strip-types --no-warnings
/**
 * hook: agent1's harness for Claude Code, through the hook contract.
 *
 * pi runs harness/extensions/*.ts in process. Claude Code runs this file once
 * per hook event, wired in harness/claude_hooks.json (named by .claude-plugin/plugin.json), and it calls the same exported
 * functions - so a rule lives in one place and both harnesses enforce it.
 *
 *   guard      PreToolUse         command_guard on Bash, edit_guard on Edit,
 *                                 rule_gate on Edit and Write,
 *                                 shared_tree_guard on Bash, Edit and Write;
 *                                 exit 2 blocks, stderr is the reason;
 *                                 `guard codex` leaves out shared_tree_guard
 *   lint       Stop               harness lint over the files this session
 *                                 edited, read from the transcript; at most
 *                                 MAX_CONTINUATIONS nudges per session
 *   nudge      PostToolUse(Failure)  failure_nudge: a line to the user after
 *                                 NUDGE_AT failures in a row; also settles
 *                                 shared_tree_guard after the call
 *   errors     Stop               error_scan: record the turn's failed calls
 *                                 and error signs, and the session's failed
 *                                 MCP servers and hooks, each once per
 *                                 session, in errors.log; never holds the
 *                                 stop. The all-done skill reviews them
 *   startup    Stop               startup_read: once per session, compare the
 *                                 rule files the transcript shows loaded with
 *                                 `find-link CWD --claude`; save every loaded
 *                                 file to
 *                                 ~/tmp/startup_read_files_<session_id>.json
 *                                 and warn about missing and extra files
 *   rules      SessionStart       rules_context plus the telegraph rule, as
 *                                 additionalContext
 *   triggered  PostToolUse        triggered_rules: the first call that reads,
 *                                 creates or edits a file a rule in
 *                                 docs/triggered_rules/ names in its `trigger`
 *                                 adds that rule as additionalContext, once per
 *                                 session (loaded names in
 *                                 <session_id>.triggered.json); Claude Code
 *                                 and Codex. Also repo_rules: the first call
 *                                 touching a path in another git repo adds
 *                                 that repo's AGENTS.md, once per repo
 *   question-judge on|off|status  the question judge's opt-in switch
 *                                 (/question-judge), off by default; while
 *                                 off the judge commands below let every
 *                                 question through, and rules leaves out
 *                                 question_judge.md
 *   judge [AGENT]  Stop           question_judge: a reply that asks the user
 *                                 a question is checked for format and
 *                                 readability; a weak one is sent back for a
 *                                 rewrite, at most MAX_REWRITES times, then
 *                                 shown with its score. AGENT names the
 *                                 harness in the log: claude (default), codex
 *   judge-draft < DRAFT.md        question_judge on a question before it is
 *                                 printed, so the user sees only the final
 *                                 one: prints the fixes to make, or that the
 *                                 draft may be printed. A draft cleared here
 *                                 is skipped by `judge`. Reads the draft's
 *                                 Markdown on stdin and CLAUDE_CODE_SESSION_ID
 *   judge-gate SESSION_ID < REPLY.md
 *                                 the reply painter's gate: judges a question
 *                                 in the reply before the user sees it and
 *                                 prints block or show; `judge` reuses the
 *                                 verdict. A draft judge-draft cleared shows
 *   reply      Stop               the reply pipeline's lint: `agent1-paint
 *                                 lint` fixes what a program can fix in the
 *                                 reply and names what is left; a reply with a
 *                                 finding is sent back for a rewrite, at most
 *                                 MAX_REPLY_REWRITES times in a row, then let
 *                                 through with a warning. The verdict goes to
 *                                 <session_id>.reply.json, where the painter
 *                                 reads it and does not show a reply that is
 *                                 sent back. With the painter not installed or
 *                                 off: reply_width, a line over 80 characters
 *                                 is sent back
 *   error-list [SESSION_ID]       print a session's errors, scanned from its
 *                                 transcript now, for the all-done skill
 *   tmp-start  SessionStart       tmp_sweep: record the names in ~/tmp, once
 *                                 per session, in <session_id>.tmp.json; when
 *                                 another session's last sweep trashed some,
 *                                 add one line naming them as
 *                                 additionalContext, once
 *   tmp-sweep  SessionEnd         tmp_sweep: entries new since tmp-start and
 *                                 named by this session's tool calls are
 *                                 asked of Jev; scratch at TRASH_AT or more
 *                                 goes to the Trash, the rest is kept; logged
 *                                 in ~/.local/state/agent1/tmp_sweep.jsonl
 *   tmp-list [N]                  the last N sweeps, for the all-done skill
 *   voice      UserPromptSubmit   the trial rule "Talk like me": each prompt
 *                                 with VOICE_MIN_WORDS words or more, and not
 *                                 a command, adds VOICE_REMINDER as
 *                                 additionalContext, or TELEGRAPH_REMINDER
 *                                 while telegraph is on; Claude Code only
 *   prompt-check  UserPromptSubmit  prompt_check: Jev judges whether the
 *                                 prompt's goal is clear, against the AI's
 *                                 last reply mid-session; a clear no blocks
 *                                 (exit 2), the same text sent again passes;
 *                                 off unless `jev on`; Claude Code only
 *   jev        on|off|status      the prompt check's switch (agent1-jev),
 *                                 in ~/.local/state/agent1/prompt_check.json
 *   telegraph  on|off|status      the shared voice-rule switch (/telegraph);
 *                                 off by default
 *   git-squash off|ask|auto|status the squash switch
 *                                 (/git-squash-suggest); rules adds its rule
 *   squash     PostToolUse        after a Bash `git commit`, while the switch is
 *                                 on, adds a fixupHint as additionalContext
 *                                 and records the commit for squash-job;
 *                                 a squash backup ref is recorded as pending
 *   install-drift PostToolUse     after a call that edits ~/.claude/settings.json
 *                                 or a plugin, runs install.py --check and
 *                                 names what the next install puts back
 *   squash-job Stop               2+ unpushed commits this session and no
 *                                 squash offer in the reply: block once
 *
 * Per-session state (lint nudges, failure streak, trees seen) is in
 * ~/.local/state/agent1/sessions/<session_id>.json; the errors already
 * recorded, and the transcript's path, are beside it in
 * <session_id>.errors.json, a file of their own because the Stop hooks run at
 * once and would overwrite each other.
 *
 * Reads the event on stdin, the transcript it names, docs/rules/README.md, docs/rules/experimental.md
 * and harness/extensions/telegraph.md under ~/repos/agent1, and the switch in
 * ~/.local/state/agent1/telegraph.json; lint runs ~/repos/agent1/harness/lint.py.
 * Writes the session state above and, for telegraph on|off, the switch; errors
 * writes ~/.local/state/agent1/errors.log.
 * HOME locates every path. error-list reads CLAUDE_CODE_SESSION_ID when it is
 * given no id.
 *
 * Exit: 0 allow, with the hook's JSON on stdout when it has something to say;
 * 2 block (guard), stderr the reason; 1 usage error.
 *
 * Usage: node --experimental-strip-types harness/hook.ts <command> < event.json
 *        harness/hook.ts -h | --help | help
 * Example: node --experimental-strip-types harness/hook.ts telegraph status
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { commandBlock, mailToolBlock } from "./extensions/command_guard.ts";
import { editHit } from "./extensions/edit_guard.ts";
import { freshHits, hitList, LOG_PATH, turnHits } from "./extensions/error_scan.ts";
import { NUDGE_AT, nudgeText } from "./extensions/failure_nudge.ts";
import { type Finding, key, lint, findingsMessage, MAX_CONTINUATIONS } from "./extensions/harness_lint.ts";
import { ruleBlock } from "./extensions/rule_gate.ts";
import { sharedTreeBlock, sharedTreeSettle, type Trees } from "./extensions/shared_tree_guard.ts";
import { contextFor } from "./extensions/triggered_rules.ts";
import { repoContextFor } from "./extensions/repo_rules.ts";
import { check, filesJson, warning } from "./extensions/startup_read.ts";
import { questionOf, step, TAIL } from "./extensions/question_judge.ts";
import * as qjudge from "./extensions/question_judge.ts";
import { step as widthStep } from "./extensions/reply_width.ts";
import { currentRules } from "./extensions/rules_context.ts";
import { readEnabled, readRule, ruleSection, RULE_PATH, writeEnabled } from "./extensions/telegraph.ts";
import * as squash from "./extensions/git_squash.ts";
import * as tmpSweep from "./extensions/tmp_sweep.ts";
import * as drift from "./extensions/install_drift.ts";
import {
	type Answers as PromptAnswers,
	type Ask as PromptAsk,
	askJev as askPrompt,
	check as promptVerdict,
	hashOf,
	lastClaudeReply,
	readEnabled as readPromptCheck,
	record as promptRecord,
	writeEnabled as writePromptCheck,
} from "./extensions/prompt_check.ts";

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
	last_assistant_message?: string | null;
	stop_hook_active?: boolean;
	prompt?: string;
};

type State = { reported: string[]; continuations: number; streak: number; trees: Trees; drift?: string };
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
		return { reported: [], continuations: 0, streak: 0, trees: {}, ...JSON.parse(readFileSync(statePath(event), "utf8")) };
	} catch {
		return { reported: [], continuations: 0, streak: 0, trees: {} };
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
function guard(event: Event, harness: string): number {
	// Codex has no after-call hook to settle its own edits, so the shared tree
	// guard would take them for another session's.
	if (harness === "codex") return guardCall(event);
	return guardCall(event) || sharedTree(event);
}

function guardCall(event: Event): number {
	const input = event.tool_input ?? {};
	if (event.tool_name === "Bash" && typeof input.command === "string") {
		const reason = commandBlock(input.command, event.cwd ?? process.cwd(), tmpBefore(event));
		if (!reason) return 0;
		process.stderr.write(`${reason}\n`);
		return BLOCK;
	}
	const mail = mailToolBlock(event.tool_name ?? "");
	if (mail) {
		process.stderr.write(`${mail}\n`);
		return BLOCK;
	}
	const rule = ruleBlock(event.tool_name ?? "", input, event.cwd ?? process.cwd());
	if (rule) {
		process.stderr.write(`${rule}\n`);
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

function readOr(path: string, fallback: string): string {
	try {
		return readFileSync(path, "utf8");
	} catch {
		return fallback;
	}
}

type Recorded = { transcript?: string; seen: string[] };

function errorsPath(id?: string): string {
	return statePath({ session_id: id }).replace(/\.json$/, ".errors.json");
}

/** What `errors` saved for a session; a file from before 2026-12-06 is the bare list of keys. */
function loadRecorded(path: string): Recorded {
	try {
		const saved = JSON.parse(readFileSync(path, "utf8"));
		return Array.isArray(saved) ? { seen: saved } : { seen: [], ...saved };
	} catch {
		return { seen: [] };
	}
}

/** Record the turn's new errors for the all-done skill: log them, and never hold the stop. */
function errors(event: Event): number {
	if (!event.transcript_path) return 0;
	const transcript = readOr(event.transcript_path, "");
	if (!transcript) return 0;
	const path = errorsPath(event.session_id);
	const recorded = loadRecorded(path);
	const hits = freshHits(turnHits(transcript), recorded.seen);
	if (hits.length === 0 && recorded.transcript === event.transcript_path) return 0;
	mkdirSync(STATE_DIR, { recursive: true });
	writeFileSync(path, `${JSON.stringify({ transcript: event.transcript_path, seen: [...recorded.seen, ...hits.map((hit) => hit.key)] })}\n`);
	if (hits.length === 0) return 0;
	const at = new Date().toISOString();
	const rows = hits.map((hit) => JSON.stringify({ at, session: event.session_id, cwd: event.cwd, tool: hit.tool, call: hit.call, lines: hit.lines }));
	appendFileSync(LOG_PATH, `${rows.join("\n")}\n`);
	return 0;
}

/** Print a session's errors, scanned from its transcript now, for the all-done skill. */
function errorList(id: string): number {
	const session = id || process.env.CLAUDE_CODE_SESSION_ID || "";
	if (!session) {
		process.stderr.write("hook.ts: error-list needs a session id\n");
		return 1;
	}
	const hits = turnHits(readOr(loadRecorded(errorsPath(session)).transcript ?? "", ""), true);
	process.stdout.write(`${hits.length} recorded\n${hitList(hits)}`);
	return 0;
}

/** Once per session: warn when a startup rule file was not loaded. */
function startup(event: Event): number {
	if (!event.transcript_path || !event.session_id) return 0;
	const marker = statePath(event).replace(/\.json$/, ".startup");
	if (readOr(marker, "")) return 0;
	const transcript = readOr(event.transcript_path, "");
	if (!transcript) return 0;
	const result = check(transcript, event.cwd ?? process.cwd());
	const id = event.session_id.replace(/[^\w-]/g, "_");
	const saved = join(homedir(), "tmp", `startup_read_files_${id}.json`);
	mkdirSync(dirname(saved), { recursive: true });
	writeFileSync(saved, filesJson(result.loaded));
	mkdirSync(STATE_DIR, { recursive: true });
	writeFileSync(marker, `${new Date().toISOString()}\n`);
	const text = warning(result, saved);
	if (text) process.stdout.write(`${JSON.stringify({ systemMessage: text })}\n`);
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
	if (squash.readEnabled()) parts.push(squash.ruleSection(squash.readRule()));
	if (qjudge.readEnabled()) parts.push(qjudge.ruleSection(qjudge.readRule()));
	const context = parts.filter(Boolean).join("\n\n");
	process.stdout.write(
		`${JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context } })}\n`,
	);
	return 0;
}

/** A shorter prompt, such as a one-letter answer, shows no writing style. */
export const VOICE_MIN_WORDS = 4;
export const VOICE_REMINDER =
	"Talk like me: read the user's message above for how they write - layout, words and tone, " +
	"sentence shape - and write this reply in that style, with correct spelling and grammar. Skip pasted text. " +
	"Keep it short, however long the message is. " +
	"Chat replies only: thinking, files, commits and code keep their own rules, and fixed layouts (the question " +
	"format, tables, status marks) stay.";
export const TELEGRAPH_REMINDER =
	`Telegraph voice is on (/telegraph off ends it): write this reply as ${RULE_PATH} says - short, one idea per ` +
	"line, the fact first, no filler. It replaces the Talk like me rule. Color, tables and the question format stay.";

/** Remind the model of the voice in force: telegraph while its switch is on, else "Talk like me". */
function voice(event: Event): number {
	const prompt = (event.prompt ?? "").trim();
	if (/^[/!]/.test(prompt) || prompt.split(/\s+/).length < VOICE_MIN_WORDS) return 0;
	const reminder = readEnabled() ? TELEGRAPH_REMINDER : VOICE_REMINDER;
	process.stdout.write(
		`${JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: reminder } })}\n`,
	);
	return 0;
}

/** `git commit` as the subcommand, with an optional `-C <dir>`; not `git log --grep commit`. */
export const GIT_COMMIT = /(^|[;&|]\s*)git\s+(-C\s+\S+\s+)?commit\b/;

/** After a Bash `git commit`, nudge the agent to offer squashing a fixup. */
/** Commits this session made, by repo root, for the Stop hook's job check. */
function squashPath(event: Event): string {
	return statePath(event).replace(/\.json$/, ".squash.json");
}

function loadSquash(event: Event): Record<string, string[]> {
	try {
		return JSON.parse(readFileSync(squashPath(event), "utf8"));
	} catch {
		return {};
	}
}

/** Stop: 2+ unpushed commits this session and no squash offer: send the reply back, once per set. */
function squashJob(event: Event): number {
	if (event.stop_hook_active) return 0;
	const made = loadSquash(event);
	const pending = made["#pending"] ?? [];
	if (pending.length) {
		delete made["#pending"];
		writeFileSync(squashPath(event), `${JSON.stringify(made)}\n`);
		const hint = squash.reportHint(pending, event.last_assistant_message ?? "");
		if (hint) {
			process.stdout.write(`${JSON.stringify({ decision: "block", reason: hint })}\n`);
			return 0;
		}
	}
	if (!squash.readEnabled()) return 0;
	const asked = new Set(made["#asked"] ?? []);
	for (const [root, ids] of Object.entries(made)) {
		if (root.startsWith("#")) continue;
		const key = [...ids].sort().join(",");
		if (asked.has(key)) continue;
		const hint = squash.jobHint(root, ids, event.last_assistant_message ?? "");
		if (!hint) continue;
		made["#asked"] = [...asked, key];
		writeFileSync(squashPath(event), `${JSON.stringify(made)}\n`);
		process.stdout.write(`${JSON.stringify({ decision: "block", reason: hint })}\n`);
		return 0;
	}
	return 0;
}

/** Tell the agent when a settings edit will be undone by the next install. */
function installDrift(event: Event): number {
	if (!drift.touchesSettings(event.tool_name, event.tool_input as Record<string, unknown> | undefined)) return 0;
	const lines = drift.check();
	// Once per session, and again only when the list changes.
	const state = loadState(event);
	const now = (lines ?? []).join("\n");
	if (now === (state.drift ?? "")) return 0;
	saveState(event, { ...state, drift: now });
	if (!lines) return 0;
	process.stdout.write(
		`${JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: drift.hint(lines) } })}\n`,
	);
	return 0;
}

function squashHint(event: Event): number {
	const command = String((event.tool_input as { command?: unknown } | undefined)?.command ?? "");
	const here = event.cwd ?? process.cwd();
	const refs = event.tool_name === "Bash" ? squash.backupRefs(command).filter((r) => squash.refExists(here, r)) : [];
	if (refs.length) {
		const made = loadSquash(event);
		made["#pending"] = [...new Set([...(made["#pending"] ?? []), ...refs])];
		mkdirSync(STATE_DIR, { recursive: true });
		writeFileSync(squashPath(event), `${JSON.stringify(made)}\n`);
	}
	if (event.tool_name !== "Bash" || !GIT_COMMIT.test(command) || !squash.readEnabled()) return 0;
	const cwd = event.cwd ?? process.cwd();
	const root = squash.repoRoot(cwd);
	const count = command.match(new RegExp(GIT_COMMIT.source, "g"))?.length ?? 1;
	const heads = squash.lastIds(cwd, count);
	if (root && heads.length) {
		const made = loadSquash(event);
		made[root] = [...new Set([...(made[root] ?? []), ...heads])];
		mkdirSync(STATE_DIR, { recursive: true });
		writeFileSync(squashPath(event), `${JSON.stringify(made)}\n`);
	}
	const hint = squash.fixupHint(cwd);
	if (!hint) return 0;
	process.stdout.write(
		`${JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: hint } })}\n`,
	);
	return 0;
}

/**
 * Block a prompt whose goal Jev judges unclear (prompt_check). Off unless
 * `jev on`. The hash of a blocked prompt is kept per session, so sending the
 * same text again lets it through.
 */
async function promptCheck(event: Event, ask?: PromptAsk): Promise<number> {
	if (!readPromptCheck()) return 0;
	const prompt = event.prompt ?? "";
	const path = statePath(event).replace(/\.json$/, ".prompt_check.json");
	const blocked = (JSON.parse(readOr(path, "{}")) as { blocked?: string }).blocked ?? "";
	const reply = event.transcript_path ? lastClaudeReply(readOr(event.transcript_path, "")) : "";
	let answers: PromptAnswers | null = null;
	const verdict = await promptVerdict(prompt, reply, blocked, async (body) => {
		answers = await (ask ?? askPrompt)(body);
		return answers;
	});
	if (verdict.kind !== "skip") promptRecord(verdict, answers);
	mkdirSync(STATE_DIR, { recursive: true });
	writeFileSync(path, `${JSON.stringify({ blocked: verdict.kind === "block" ? hashOf(prompt) : "" })}\n`);
	if (verdict.kind === "offline") {
		process.stdout.write(`${JSON.stringify({ systemMessage: "⚠️ prompt check offline: Jev not reached, prompt sent unchecked" })}\n`);
	}
	if (verdict.kind !== "block") return 0;
	process.stderr.write(`${verdict.message}\n`);
	return BLOCK;
}

function jev(word: string): number {
	if (word === "on" || word === "off") writePromptCheck(word === "on");
	else if (word && word !== "status") {
		process.stderr.write("usage: hook.ts jev on|off|status\n");
		return 1;
	}
	process.stdout.write(`prompt check: ${readPromptCheck() ? "on" : "off"} - applies from the next prompt\n`);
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
			"applies from the next reply\n",
	);
	return 0;
}

/**
 * Add each triggered rule after the first call that touches a matching file.
 * A state file of its own, not State: nudge runs on the same PostToolUse and
 * would overwrite a shared file.
 */
function triggered(event: Event): number {
	const path = statePath(event).replace(/\.json$/, ".triggered.json");
	let names: string[] = [];
	try {
		names = JSON.parse(readFileSync(path, "utf8"));
	} catch {
		// nothing loaded yet this session
	}
	const loaded = new Set(names);
	const cwd = event.cwd ?? process.cwd();
	const before = loaded.size;
	const context = [contextFor(event.tool_input, loaded, undefined, cwd), repoContextFor(event.tool_input, loaded, cwd)]
		.filter(Boolean)
		.join("\n\n");
	if (loaded.size !== before) {
		mkdirSync(STATE_DIR, { recursive: true });
		writeFileSync(path, `${JSON.stringify([...loaded])}\n`);
	}
	if (!context) return 0;
	process.stdout.write(
		`${JSON.stringify({ hookSpecificOutput: { hookEventName: event.hook_event_name ?? "PostToolUse", additionalContext: context } })}\n`,
	);
	return 0;
}

/** The painter's gate verdict on one question, kept for the Stop hook so it is not judged twice. */
type Gate = { key: string; decision: "block" | "show"; message: string };

/**
 * rewrites: sent back after printing; drafts: sent back before; cleared: keys
 * of drafts judge-draft let through; gate: the painter's last verdict.
 */
type Judged = { rewrites: number; drafts: number; cleared: string[]; gate?: Gate };

function loadJudge(path: string): Judged {
	try {
		const saved = JSON.parse(readFileSync(path, "utf8"));
		const gate = saved.gate && typeof saved.gate.key === "string" ? saved.gate : undefined;
		return { rewrites: Number(saved.rewrites) || 0, drafts: Number(saved.drafts) || 0, cleared: Array.isArray(saved.cleared) ? saved.cleared : [], gate };
	} catch {
		return { rewrites: 0, drafts: 0, cleared: [] }; // no question judged yet this session
	}
}

function saveJudge(path: string, state: Judged): void {
	mkdirSync(STATE_DIR, { recursive: true });
	writeFileSync(path, `${JSON.stringify(state)}\n`);
}

/** A question's fingerprint: its text from the marked heading on, spacing aside. Empty when TEXT asks nothing. */
function questionKey(text: string): string {
	const question = questionOf(text);
	return question ? createHash("sha256").update(question.replace(/\s+/g, " ")).digest("hex") : "";
}

const DRAFT_TAIL = "Rewrite the draft and run judge-draft on it again. Print no draft to the user.";

/** Judge a question before it is printed, and clear the one that may be printed. */
async function judgeDraft(): Promise<number> {
	const session = process.env.CLAUDE_CODE_SESSION_ID || "";
	if (!session) {
		process.stderr.write("hook.ts: judge-draft needs CLAUDE_CODE_SESSION_ID\n");
		return 1;
	}
	if (!qjudge.readEnabled()) {
		process.stdout.write("question judge off: print the question unchanged.\n");
		return 0;
	}
	const draft = readOr("/dev/stdin", "");
	const key = questionKey(draft);
	if (!key) {
		process.stderr.write("hook.ts: judge-draft found no question on stdin: start the draft with a heading led by ❓\n");
		return 1;
	}
	const path = statePath({ session_id: session }).replace(/\.json$/, ".judge.json");
	const state = loadJudge(path);
	const { verdict, rewrites } = await step("claude-draft", draft, state.drafts);
	if (verdict.kind === "rewrite") {
		saveJudge(path, { ...state, drafts: rewrites });
		process.stdout.write(`${verdict.reason.replace(TAIL, DRAFT_TAIL)}\n`);
		return 0;
	}
	saveJudge(path, { ...state, drafts: 0, cleared: [...state.cleared, key] });
	const note = verdict.kind === "show" ? `${verdict.warning}\nPrint that line above the question's heading, then the question unchanged.` : "pass: print the question unchanged.";
	process.stdout.write(`${note}\n`);
	return 0;
}

/**
 * The painter's gate: judge a question in the reply on stdin before the user
 * sees it, and print `block` (hold it back) or `show`. A question judge-draft
 * cleared is shown unjudged. The verdict is saved for `judge`, the Stop hook,
 * so the same reply is not judged twice.
 */
async function judgeGate(session: string): Promise<number> {
	if (!session) {
		process.stderr.write("hook.ts: judge-gate needs a SESSION_ID: hook.ts judge-gate SESSION_ID < REPLY.md\n");
		return 1;
	}
	if (!qjudge.readEnabled()) {
		process.stdout.write("show\n");
		return 0;
	}
	const reply = readOr("/dev/stdin", "");
	const key = questionKey(reply);
	const path = statePath({ session_id: session }).replace(/\.json$/, ".judge.json");
	const state = loadJudge(path);
	if (!key || state.cleared.includes(key)) {
		process.stdout.write("show\n");
		return 0;
	}
	const { verdict, rewrites } = await step("claude", reply, state.rewrites);
	const decision = verdict.kind === "rewrite" ? "block" : "show";
	const message = verdict.kind === "rewrite" ? verdict.reason : verdict.kind === "show" ? verdict.warning : "";
	saveJudge(path, { ...state, rewrites, gate: { key, decision, message } });
	process.stdout.write(`${decision}\n`);
	return 0;
}

/**
 * Judge a question the reply asks the user. When the painter's gate already
 * judged this question, its saved verdict is used. The rewrite count is in a state
 * file of its own: the other Stop hooks run at once and would overwrite it.
 */
async function judgeQuestion(event: Event, agent: string): Promise<number> {
	if (!event.last_assistant_message || !qjudge.readEnabled()) return 0;
	const path = statePath(event).replace(/\.json$/, ".judge.json");
	const state = loadJudge(path);
	const key = questionKey(event.last_assistant_message);
	if (state.cleared.includes(key)) return 0;
	if (key && state.gate?.key === key) {
		const { decision, message } = state.gate;
		saveJudge(path, { ...state, gate: undefined });
		if (decision === "block") process.stdout.write(`${JSON.stringify({ decision: "block", reason: message })}\n`);
		else if (message) process.stdout.write(`${JSON.stringify({ systemMessage: message })}\n`);
		return 0;
	}
	const { verdict, rewrites } = await step(agent, event.last_assistant_message, state.rewrites);
	if (rewrites !== state.rewrites) saveJudge(path, { ...state, rewrites });
	if (verdict.kind === "rewrite") process.stdout.write(`${JSON.stringify({ decision: "block", reason: verdict.reason })}\n`);
	if (verdict.kind === "show") process.stdout.write(`${JSON.stringify({ systemMessage: verdict.warning })}\n`);
	return 0;
}

/**
 * Measure the reply's lines, where no painter formats them. The rewrite count is in a state file of its own:
 * the other Stop hooks run at once and would overwrite it.
 */
/** The reply painter is installed and switched on, so it wraps prose on screen. */
function painterWraps(): boolean {
	if (!existsSync(join(homedir(), ".local/bin/agent1-paint"))) return false;
	try {
		return JSON.parse(readOr(join(homedir(), ".local/state/agent1/paint.json"), "{}")).enabled !== false;
	} catch {
		return true; // a malformed switch means on, as in the painter
	}
}

function replyWidth(event: Event): number {
	if (!event.last_assistant_message) return 0;
	const path = statePath(event).replace(/\.json$/, ".width.json");
	const before = Number(JSON.parse(readOr(path, "{}")).rewrites) || 0;
	const { verdict, rewrites } = widthStep(event.last_assistant_message, before, painterWraps());
	if (rewrites !== before) {
		mkdirSync(STATE_DIR, { recursive: true });
		writeFileSync(path, `${JSON.stringify({ rewrites })}\n`);
	}
	if (verdict.kind === "rewrite") process.stdout.write(`${JSON.stringify({ decision: "block", reason: verdict.reason })}\n`);
	if (verdict.kind === "show") process.stdout.write(`${JSON.stringify({ systemMessage: verdict.warning })}\n`);
	return 0;
}

const MAX_REPLY_REWRITES = 2; // agent1-paint keeps the same number, as maxRewrites
type ReplyFinding = { tool: string; rule: string; line: number; message: string; text: string };

/**
 * Lint the reply with the painter's own pipeline and write the verdict the
 * painter reads. The verdict is in a state file of its own: the other Stop
 * hooks run at once and would overwrite it.
 */
function replyLint(event: Event): number {
	const text = event.last_assistant_message;
	if (!text) return 0;
	if (!painterWraps()) return replyWidth(event);
	const ran = spawnSync(join(homedir(), ".local/bin/agent1-paint"), ["lint"], { input: text, encoding: "utf8", timeout: 10_000 });
	let findings: ReplyFinding[];
	let before = 0;
	const path = statePath(event).replace(/\.json$/, ".reply.json");
	try {
		findings = JSON.parse(ran.stdout).findings;
		if (!Array.isArray(findings)) return 0;
	} catch {
		return 0; // a painter without `lint`: nothing to judge with
	}
	try {
		before = Number(JSON.parse(readOr(path, "{}")).rewrites) || 0;
	} catch {
		// a malformed verdict counts as none
	}
	const block = findings.length > 0 && before < MAX_REPLY_REWRITES;
	const hash = createHash("sha256").update(text.trim()).digest("hex");
	mkdirSync(STATE_DIR, { recursive: true });
	writeFileSync(path, `${JSON.stringify({ rewrites: block ? before + 1 : 0, hash, decision: block ? "block" : "show" })}\n`);
	if (findings.length === 0) return 0;
	const count = `${findings.length} ${findings.length === 1 ? "finding" : "findings"}`;
	if (!block) {
		process.stdout.write(`${JSON.stringify({ systemMessage: `⚠️ reply lint: ${count} left` })}\n`);
		return 0;
	}
	const rows = findings.slice(0, 8).map((f) => `- [${f.rule}] ${f.message}: ${[...f.text].slice(0, 60).join("")}`);
	const reason = `reply lint: ${count} that no program could fix.\n${rows.join("\n")}\nThe user was not shown that reply. Write the whole reply again with these fixed. Say nothing about this check or the earlier reply.`;
	process.stdout.write(`${JSON.stringify({ decision: "block", reason })}\n`);
	return 0;
}

function tmpStatePath(event: Event): string {
	return statePath(event).replace(/\.json$/, ".tmp.json");
}

/** The names tmp-start saw in ~/tmp; none when it did not run (Codex). */
function tmpBefore(event: Event): string[] {
	try {
		return (JSON.parse(readFileSync(tmpStatePath(event), "utf8")) as { before: string[] }).before;
	} catch {
		return [];
	}
}

/** SessionStart: the names in ~/tmp, kept from the first start (resume and compact start again). */
function tmpStart(event: Event): number {
	if (!event.session_id) return 0;
	const note = tmpSweep.notice(event.session_id);
	if (note) {
		const out = { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: note } };
		process.stdout.write(`${JSON.stringify(out)}\n`);
	}
	const path = tmpStatePath(event);
	if (existsSync(path)) return 0;
	mkdirSync(STATE_DIR, { recursive: true });
	writeFileSync(path, `${JSON.stringify({ before: tmpSweep.snapshot() })}\n`);
	return 0;
}

/** SessionEnd: move this session's scratch in ~/tmp to the Trash; never fails the exit. */
async function tmpSweepEnd(event: Event): Promise<number> {
	if (!event.session_id || !event.transcript_path) return 0;
	try {
		const { before } = JSON.parse(readFileSync(tmpStatePath(event), "utf8")) as { before: string[] };
		const transcript = readFileSync(event.transcript_path, "utf8");
		const decisions = await tmpSweep.sweep(event.session_id, before, transcript);
		const gone = decisions.filter((d) => d.trashed).map((d) => d.name);
		if (gone.length) process.stderr.write(`tmp sweep: moved to the Trash: ${gone.join(", ")}\n`);
	} catch {
		// no snapshot or transcript: nothing is known to be this session's
	}
	return 0;
}

const USAGE =
	"usage: hook.ts guard|lint|errors|startup|nudge|squash|squash-job|rules|triggered|voice|prompt-check|reply < event.json\n       hook.ts judge [claude|codex] < event.json\n       hook.ts telegraph|git-squash|question-judge on|off|status\n       hook.ts jev on|off|status\n" +
	"       hook.ts judge-draft < DRAFT.md\n       hook.ts judge-gate SESSION_ID < REPLY.md\n       hook.ts error-list [SESSION_ID]\n       hook.ts tmp-start|tmp-sweep < event.json\n       hook.ts tmp-list [N]\n       hook.ts -h|--help|help\n";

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
	if (command === "git-squash") {
		const line = squash.squashSwitch(arg.trim().toLowerCase());
		if (!line) {
			process.stderr.write("usage: hook.ts git-squash off|ask|auto|status\n");
			return 1;
		}
		process.stdout.write(`${line}\n`);
		return 0;
	}
	if (command === "question-judge") {
		const line = qjudge.judgeSwitch(arg.trim().toLowerCase());
		if (!line) {
			process.stderr.write("usage: hook.ts question-judge on|off|status\n");
			return 1;
		}
		process.stdout.write(`${line}\n`);
		return 0;
	}
	if (command === "error-list") return errorList(arg.trim());
	if (command === "errors") return errors(readStdin());
	if (command === "tmp-start") return tmpStart(readStdin());
	if (command === "tmp-sweep") return tmpSweepEnd(readStdin());
	if (command === "tmp-list") {
		process.stdout.write(tmpSweep.list(Number.parseInt(arg, 10) || 5));
		return 0;
	}
	if (command === "rules") return rules();
	if (command === "startup") return startup(readStdin());
	if (command === "guard") return guard(readStdin(), arg.trim());
	if (command === "nudge") return nudge(readStdin());
	if (command === "squash") return squashHint(readStdin());
	if (command === "squash-job") return squashJob(readStdin());
	if (command === "install-drift") return installDrift(readStdin());
	if (command === "triggered") return triggered(readStdin());
	if (command === "voice") return voice(readStdin());
	if (command === "prompt-check") return promptCheck(readStdin());
	if (command === "jev") return jev(arg.trim().toLowerCase());
	if (command === "lint") return stop(readStdin());
	if (command === "reply") return replyLint(readStdin());
	if (command === "judge-draft") return judgeDraft();
	if (command === "judge-gate") return judgeGate(arg.trim());
	if (command === "judge") return judgeQuestion(readStdin(), arg.trim() || "claude");
	process.stderr.write(USAGE);
	return 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
	process.exitCode = await main(process.argv.slice(2));
}
