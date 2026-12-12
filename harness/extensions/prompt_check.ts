/**
 * prompt check: Jev (TypeSafe) judges whether a prompt's goal is clear
 * before Claude Code sends it to the model, and an unclear one is blocked.
 *
 * Opt-in: off until `agent1-jev on` writes SWITCH_PATH. On the first prompt
 * of a session Jev sees the prompt alone; later it also sees the AI's last
 * reply, so `A` after a question with choices is clear.
 *
 * Code decides, Jev only answers small yes/no questions (Nouls). A prompt is
 * blocked only when an answer is a clear no, below NO; the unsure band lets
 * it through. A blocked prompt sent again with the same text passes. Slash
 * commands and shell prompts (`/`, `!`) are never checked. When Jev cannot be
 * reached the prompt passes with a warning.
 *
 * Every wording Jev sees and every threshold is in this file. The log holds
 * question names and probabilities only, never the prompt's text.
 *
 * Claude Code only, through harness/hook.ts (`prompt-check`, `jev`).
 * Reads TYPESAFE_API_KEY; writes SWITCH_PATH, LOG_PATH and the per-session
 * bypass file the hook names.
 */
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { API, JEV_TIMEOUT_MS, MODEL } from "./question_judge.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const SWITCH_PATH = join(homedir(), ".local/state/agent1/prompt_check.json");
export const LOG_PATH = join(homedir(), ".local/state/agent1/prompt_check.jsonl");
/** Below this a Noul is a clear no: TypeSafe's starting threshold, not fitted. */
export const NO = 0.3;
/** A longer last reply is cut from the top, so its end, where a question sits, stays. */
export const REPLY_CAP = 12000;

type Noul = { type: "noul"; instructions: string; criteria: { true: string; false: string } };

/** What Jev is asked. `hint` is what the user is told when the answer is a clear no. */
export const QUESTIONS: Record<string, { hint: string; midSession?: true; ask: Noul }> = {
	goal_stated: {
		hint: "What should be done? Say the task.",
		ask: {
			type: "noul",
			instructions: "Does `prompt` say what the user wants done, or is that plain from `last_reply` when it is given?",
			criteria: {
				true: "A reader knows what task the user is asking for",
				false: "The prompt is a fragment or a topic with no task, and nothing before it supplies one",
			},
		},
	},
	target_named: {
		hint: "Which file, repo or thing should it act on?",
		ask: {
			type: "noul",
			instructions: "Is it plain what `prompt` is about: the file, program, thing or choice it acts on?",
			criteria: {
				true: "The thing is named in the prompt, or the prompt picks from options `last_reply` lists",
				false: "The prompt says 'it', 'this' or 'the bug' and nothing given tells which one",
			},
		},
	},
	single_ask: {
		hint: "Several separate asks: split them into separate prompts.",
		ask: {
			type: "noul",
			instructions: "Does `prompt` ask for one task, rather than several unrelated tasks?",
			criteria: {
				true: "One task, or steps that all serve one goal",
				false: "Two or more unrelated tasks in one message, such as fixing a bug and also renaming a different app",
			},
		},
	},
	fits_reply: {
		hint: "It's unclear how this answers the last reply.",
		midSession: true,
		ask: {
			type: "noul",
			instructions: "Read as the user's next message after `last_reply`, is it plain what `prompt` means?",
			criteria: {
				true: "The prompt answers what `last_reply` asked, or starts a new task that stands on its own",
				false: "The prompt looks like an answer, such as a letter or 'yes', but `last_reply` asked nothing it could answer",
			},
		},
	},
};

export type Answers = Record<string, number>;
export type Ask = (body: object) => Promise<Answers | null>;
export type Verdict = { kind: "skip" | "pass" | "offline" } | { kind: "block"; failed: string[]; message: string };

/** Off unless switched on: the check is opt-in. */
export function readEnabled(path = SWITCH_PATH): boolean {
	try {
		return (JSON.parse(readFileSync(path, "utf8")) as { enabled?: unknown }).enabled === true;
	} catch {
		return false;
	}
}

export function writeEnabled(enabled: boolean, path = SWITCH_PATH): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `${JSON.stringify({ enabled }, null, 2)}\n`);
}

/** Commands, not requests: slash commands and shell prompts. */
export function skipped(prompt: string): boolean {
	return prompt.trim() === "" || /^[/!]/.test(prompt.trim());
}

/** The request body: the mid-session question only when there is a last reply. */
export function payload(prompt: string, reply: string): object {
	const state: Record<string, string> = { prompt };
	if (reply) state.last_reply = reply.length > REPLY_CAP ? reply.slice(-REPLY_CAP) : reply;
	const questions: Record<string, Noul> = {};
	for (const [name, q] of Object.entries(QUESTIONS)) if (reply || !q.midSession) questions[name] = q.ask;
	return { model: MODEL, state, questions };
}

/** Ask Jev. Null when it has no key, cannot be reached in time, or answers badly. */
export const askJev: Ask = async (body) => {
	const apiKey = process.env.TYPESAFE_API_KEY;
	if (!apiKey) return null;
	try {
		const response = await fetch(API, {
			method: "POST",
			headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(JEV_TIMEOUT_MS),
		});
		if (!response.ok) return null;
		const raw = (await response.json()) as { answers?: Record<string, { noul?: number }> };
		const answers: Answers = {};
		for (const [name, answer] of Object.entries(raw.answers ?? {})) {
			if (!Number.isFinite(answer?.noul)) return null;
			answers[name] = answer.noul as number;
		}
		return Object.keys(answers).length > 0 ? answers : null;
	} catch {
		return null;
	}
};

export const TAIL = "Send the same prompt again to skip the check.";

/** The block, or a pass, from Jev's answers: only a clear no blocks. */
export function decide(answers: Answers): Verdict {
	const failed = Object.keys(QUESTIONS).filter((name) => name in answers && answers[name] < NO);
	if (failed.length === 0) return { kind: "pass" };
	const lines = ["prompt check: the goal is not clear.", ...failed.map((name) => `- ${QUESTIONS[name].hint}`), TAIL];
	return { kind: "block", failed, message: lines.join("\n") };
}

export const hashOf = (prompt: string) => createHash("sha256").update(prompt.trim()).digest("hex");

/**
 * Judge PROMPT against REPLY, the AI's last reply or "" on the first prompt.
 * BLOCKED is the hash of the prompt blocked last in this session, if any.
 */
export async function check(prompt: string, reply: string, blocked: string, ask: Ask = askJev): Promise<Verdict> {
	if (skipped(prompt)) return { kind: "skip" };
	if (blocked && blocked === hashOf(prompt)) return { kind: "skip" };
	const answers = await ask(payload(prompt, reply));
	return answers ? decide(answers) : { kind: "offline" };
}

/** One log line: names and probabilities, never text. */
export function record(verdict: Verdict, answers: Answers | null, path = LOG_PATH): void {
	const row = { at: new Date().toISOString(), result: verdict.kind, failed: "failed" in verdict ? verdict.failed : [], answers };
	try {
		mkdirSync(dirname(path), { recursive: true });
		appendFileSync(path, `${JSON.stringify(row)}\n`);
	} catch {
		// a log that cannot be written never holds a prompt back
	}
}

type Line = { type?: string; isSidechain?: boolean; message?: { role?: string; content?: unknown } };

/** The text of the last main-thread assistant message in a Claude Code transcript (JSONL). */
export function lastClaudeReply(transcript: string): string {
	const lines = transcript.split("\n");
	for (let i = lines.length - 1; i >= 0; i--) {
		let entry: Line;
		try {
			entry = JSON.parse(lines[i]) as Line;
		} catch {
			continue;
		}
		if (entry.type !== "assistant" || entry.isSidechain || entry.message?.role !== "assistant") continue;
		const content = entry.message.content;
		const text =
			typeof content === "string"
				? content
				: Array.isArray(content)
					? content.filter((p) => p?.type === "text" && typeof p.text === "string").map((p) => p.text).join("\n")
					: "";
		if (text.trim()) return text;
	}
	return "";
}

/** pi is not wired yet: Claude Code runs this check through hook.ts. */
export default function (_pi: ExtensionAPI) {}
