/**
 * question judge: a question the agent asks the user is checked before it
 * stands, and sent back for a rewrite when it is hard to read.
 *
 * A reply is a question when it has a heading led by the question mark emoji,
 * the form docs/rules/output.md requires. Two judges then run, cheapest first:
 *
 *   1. format: a program checks the countable output.md and grill.md rules and the size
 *      limits. A failure goes straight back, with the rule and its fix.
 *   2. readability: Jev (TypeSafe) answers a few small questions about the
 *      text; code turns the answers into a score out of 10. PASS and above
 *      stands.
 *
 * After MAX_REWRITES rewrites the question is shown anyway, with its score.
 * When Jev cannot be reached within JEV_TIMEOUT_MS the question is shown with
 * a warning: a judge that is down never silences the agent.
 *
 * Every wording Jev sees, every weight and every threshold is in this file.
 * The log holds numbers and rule names only, never the question's text.
 *
 * pi runs the default export; Claude Code and Codex reach `judge` through
 * harness/hook.ts. Reads TYPESAFE_API_KEY; writes LOG_PATH.
 *
 * Opt-in: /question-judge on|off (hook.ts question-judge) sets the switch in
 * CONFIG_PATH, {"enabled": bool}, one for every harness. Absent or malformed
 * means off. While off nothing is judged, and question_judge.md, the rule that
 * runs judge-draft, stays out of the session start rules.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const PASS = 9;
export const MAX_REWRITES = 2;
export const JEV_TIMEOUT_MS = 5000;
export const LIMITS = { words: 120, choices: 4, details: 3, context: 3 };
export const LOG_PATH = join(homedir(), ".local/state/agent1/question_judge.jsonl");
export const API = "https://api.typesafe.ai/v1/systemone";
export const MODEL = "jev-1.16.0";
const MARK = "❓";
export const CONFIG_PATH = join(homedir(), ".local/state/agent1/question_judge.json");
export const RULE_PATH = fileURLToPath(new URL("./question_judge.md", import.meta.url));

/** The opt-in switch: on only when CONFIG_PATH says {"enabled": true}. */
export function readEnabled(path = CONFIG_PATH): boolean {
	try {
		return (JSON.parse(readFileSync(path, "utf8")) as { enabled?: unknown }).enabled === true;
	} catch {
		return false;
	}
}

export function writeEnabled(enabled: boolean, path = CONFIG_PATH): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `${JSON.stringify({ enabled }, null, 2)}\n`);
}

export function readRule(path = RULE_PATH): string {
	try {
		return readFileSync(path, "utf8").trim();
	} catch {
		return "";
	}
}

export function ruleSection(rule: string, path = RULE_PATH): string {
	if (!rule.trim()) return "";
	return `## Question judge rules (loaded from ${path})\n\n${rule.trim()}`;
}

/** The switch: on|off writes, status or nothing reads. Returns the line to show, or null on a bad word. */
export function judgeSwitch(word: string, path = CONFIG_PATH): string | null {
	if (word === "on" || word === "off") writeEnabled(word === "on", path);
	else if (word && word !== "status") return null;
	const rule = readRule() ? "found" : "MISSING";
	return (
		`question judge: ${readEnabled(path) ? "on" : "off"} - rule ${rule} at ${RULE_PATH}; ` +
		"pi applies it on the next request, Claude Code on the next session"
	);
}

export type Finding = { rule: string; message: string };
export type Parts = Record<string, number>;
export type Jev = { score: number; parts: Parts };
export type Ask = (question: string, hasChoices: boolean) => Promise<Jev | null>;
export type Verdict =
	| { kind: "none" }
	| { kind: "pass"; score: number }
	| { kind: "rewrite"; reason: string; score?: number; failed: string[] }
	| { kind: "show"; warning: string; score?: number; failed: string[]; offline?: boolean };

const FENCE = /^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm;
const HEADING = new RegExp(`^#{1,6}[ \\t]+${MARK}`, "gm");

/** The question in REPLY: from its marked heading to the end. Null when there is none. */
export function questionOf(reply: string): string | null {
	const text = reply.replace(FENCE, "");
	HEADING.lastIndex = 0;
	const hit = HEADING.exec(text);
	return hit ? text.slice(hit.index).trim() : null;
}

function words(text: string): number {
	return text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

/** Each countable rule QUESTION breaks, with the fix. */
export function formatFindings(question: string): Finding[] {
	const found: Finding[] = [];
	const add = (rule: string, message: string) => found.push({ rule, message });
	const lines = question.split("\n");
	const heading = lines[0] ?? "";

	const headings = question.match(HEADING)?.length ?? 0;
	if (headings > 1) add("one_question", `${headings} questions in one reply: ask one, wait for the answer, then ask the next.`);
	if ((heading.match(/\?/g)?.length ?? 0) > 1) add("one_question", "The heading asks more than one thing: keep one question in it.");

	const context = lines.filter((line) => /^>/.test(line) && line.replace(/^>\s*/, "").trim()).length;
	if (context === 0) add("context", "No context: add a blockquote (`> ...`) under the heading saying why you ask.");
	if (context > LIMITS.context) add("context_size", `Context is ${context} lines: cut it to ${LIMITS.context} or fewer.`);

	const choices = lines.filter((line) => /^[A-Z][.)]\s/.test(line));
	if (choices.length > LIMITS.choices) add("choice_count", `${choices.length} choices: offer ${LIMITS.choices} or fewer.`);
	if (choices.some((line) => !/^[A-Z]\. {2}\S/.test(line))) {
		add("choice_marker", "Write each choice as a letter, a period and two spaces: `A.  **Name**`.");
	}
	if (choices.some((line) => !/^[A-Z][.)]\s+\*\*/.test(line))) add("choice_bold", "Put each choice's name in bold: `A.  **Name**`.");
	const letters = choices.map((line) => line[0]).join("");
	if (letters && letters !== "ABCDEFGHIJKLMNOPQRSTUVWXYZ".slice(0, letters.length)) {
		add("choice_letters", `Choices are lettered ${letters}: letter them A, B, C in order.`);
	}

	let details = 0;
	let most = 0;
	let loose = false;
	for (const line of lines) {
		if (/^[A-Z][.)]\s/.test(line)) details = 0;
		else if (/^ {4}[-*+] /.test(line)) most = Math.max(most, ++details);
		else if (choices.length > 0 && /^( {1,3}|\t| {5,})[-*+] /.test(line)) loose = true;
	}
	if (most > LIMITS.details) add("detail_count", `A choice has ${most} detail lines: keep ${LIMITS.details} or fewer.`);
	if (loose) add("detail_indent", "Indent each detail line four spaces under its choice: `    - detail`.");

	if (lines.some((line) => /^\s*\|?[\s:]*-{3,}[\s:-]*\|/.test(line))) {
		add("no_table", "No table in a question: put each cell's text in the list under its choice.");
	}
	if (/[\u{1D400}-\u{1D7FF}Ⓐ-ⓩ]/u.test(question)) {
		add("plain_letters", "Styled Unicode letters: use plain letters with Markdown bold.");
	}
	const count = words(question);
	if (count > LIMITS.words) add("word_count", `${count} words: cut the whole question to ${LIMITS.words} or fewer.`);
	return found;
}

/**
 * What Jev is asked. Each entry is one small judgment a person could make at
 * a glance; each has an equal share of the score, and `fix` is what the agent
 * is told when it is the weak one.
 */
export const QUESTIONS = {
	plain_words: {
		fix: "Keep each correct technical term and define it in the sentence before its first use; never swap it for a vaguer word. Use short everyday words around it.",
		ask: {
			type: "score",
			instructions:
				"How easy are the words in `question` for a reader who is new to the topic? A technical term that `question` defines counts as easy.",
			criteria: [
				"Several technical terms, abbreviations or jargon words appear with no definition",
				"Mostly everyday words, with one or two technical terms that have no definition",
				"Everyday words throughout; each technical term is defined where it first appears",
			],
		},
	},
	clear_ask: {
		fix: "Say plainly what the user has to decide, in the heading.",
		ask: {
			type: "noul",
			instructions: "After reading `question` once, can a reader who is new to the topic tell what they are being asked to decide?",
			criteria: {
				true: "The decision is stated plainly and the reader knows how to answer",
				false: "The reader has to reread, or guess what is being asked",
			},
		},
	},
	newbie: {
		fix: "Write for a newbie: define each term and give everything needed to answer; assume no background.",
		ask: {
			type: "score",
			instructions: "How well would a person who is new to the topic understand `question`?",
			criteria: [
				"They would not understand what is being asked",
				"They would understand what is being asked, but not what some of the choices or details mean",
				"They would understand what is being asked and what each choice or detail means",
			],
		},
	},
	only_needed: {
		fix: "Remove every line the user does not need in order to answer.",
		ask: {
			type: "score",
			instructions: "How much of `question` bears on the decision it asks for?",
			criteria: [
				"Several lines are unrelated to the decision",
				"One line is unrelated to the decision",
				"Every line bears on the decision",
			],
		},
	},
	distinct_choices: {
		fix: "Make plain how each choice differs from the others.",
		ask: {
			type: "noul",
			instructions: "Is it plain how the choices offered in `question` differ from each other?",
			criteria: {
				true: "Each choice leads to a clearly different outcome",
				false: "Two or more choices overlap, or the difference between them is hard to see",
			},
		},
	},
} as const;
type Name = keyof typeof QUESTIONS;
type Answer = { type?: string; noul?: number; score?: number };

// A part at YES or above counts in full, at NO or below as nothing, and in
// between by how far along it is: TypeSafe's starting thresholds, not fitted.
const YES = 0.7;
const NO = 0.3;
const settle = (value: number) => Math.min(1, Math.max(0, (value - NO) / (YES - NO)));

/**
 * The score out of 10 from Jev's answers: the mean of the settled parts,
 * rounded down, so one part at nothing can never pass.
 */
export function scoreOf(answers: Record<string, Answer>): Jev | null {
	const parts: Parts = {};
	let total = 0;
	let weight = 0;
	for (const name of Object.keys(QUESTIONS) as Name[]) {
		const answer = answers[name];
		if (!answer) continue;
		const top = QUESTIONS[name].ask.type === "score" ? QUESTIONS[name].ask.criteria.length - 1 : 1;
		const value = (answer.type === "score" ? answer.score : answer.noul) ?? Number.NaN;
		if (!Number.isFinite(value)) return null;
		parts[name] = Math.round((value / top) * 100) / 100;
		total += settle(value / top);
		weight += 1;
	}
	if (weight === 0) return null;
	return { score: Math.floor((total / weight) * 10 + 1e-9), parts };
}

/** The request body for QUESTION; the choices question only when it has choices. */
export function payload(question: string, hasChoices: boolean): object {
	const questions: Record<string, object> = {};
	for (const name of Object.keys(QUESTIONS) as Name[]) {
		if (name === "distinct_choices" && !hasChoices) continue;
		questions[name] = QUESTIONS[name].ask;
	}
	return { model: MODEL, state: { question }, questions };
}

/** Ask Jev. Null when it cannot be reached in time, has no key, or answers badly. */
export const askJev: Ask = async (question, hasChoices) => {
	const apiKey = process.env.TYPESAFE_API_KEY;
	if (!apiKey) return null;
	try {
		const response = await fetch(API, {
			method: "POST",
			headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
			body: JSON.stringify(payload(question, hasChoices)),
			signal: AbortSignal.timeout(JEV_TIMEOUT_MS),
		});
		if (!response.ok) return null;
		const body = (await response.json()) as { answers?: Record<string, Answer> };
		return body.answers ? scoreOf(body.answers) : null;
	} catch {
		return null;
	}
};

export const TAIL = "Rewrite the question and ask it again. Say nothing about this check or the earlier draft.";

function formatReason(found: Finding[]): string {
	return ["question judge: the question breaks these rules:", ...found.map((f) => `- ${f.message}`), "", TAIL].join("\n");
}

function scoreReason(jev: Jev): string {
	const weak = (Object.keys(jev.parts) as Name[]).filter((name) => jev.parts[name] < YES).sort((a, b) => jev.parts[a] - jev.parts[b]);
	return [
		`question judge: readability ${jev.score}/10, ${PASS} passes. A newbie must understand it in one read.`,
		...weak.map((name) => `- ${QUESTIONS[name].fix}`),
		"",
		TAIL,
	].join("\n");
}

/** Judge REPLY, the agent's last message; REWRITES is how many this question has had. */
export async function judge(reply: string, rewrites: number, ask: Ask = askJev): Promise<Verdict> {
	const question = questionOf(reply);
	if (!question) return { kind: "none" };
	const last = rewrites >= MAX_REWRITES;

	const found = formatFindings(question);
	if (found.length > 0) {
		const failed = found.map((f) => f.rule);
		if (!last) return { kind: "rewrite", reason: formatReason(found), failed };
		return { kind: "show", warning: `⚠️ judge: format, ${failed.join(", ")}`, failed };
	}

	const jev = await ask(question, /^[A-Z]\. {2}/m.test(question));
	if (!jev) return { kind: "show", warning: "⚠️ judge offline, format only", failed: [], offline: true };
	if (jev.score >= PASS) return { kind: "pass", score: jev.score };
	const failed = Object.keys(jev.parts).filter((name) => jev.parts[name] < YES);
	if (!last) return { kind: "rewrite", reason: scoreReason(jev), score: jev.score, failed };
	return { kind: "show", warning: `⚠️ judge: ${jev.score}/10`, score: jev.score, failed };
}

/** One log line for a judged question: numbers and rule names, no text. */
export function record(agent: string, verdict: Verdict, rewrites: number, path = LOG_PATH): void {
	if (verdict.kind === "none") return;
	const row = {
		at: new Date().toISOString(),
		agent,
		result: verdict.kind,
		score: "score" in verdict ? (verdict.score ?? null) : null,
		rewrites,
		failed: "failed" in verdict ? verdict.failed : [],
		offline: "offline" in verdict && verdict.offline === true,
	};
	try {
		mkdirSync(dirname(path), { recursive: true });
		appendFileSync(path, `${JSON.stringify(row)}\n`);
	} catch {
		// a log that cannot be written never holds a question back
	}
}

/** Judge REPLY, log it, and give the rewrite count the next reply starts from. */
export async function step(agent: string, reply: string, rewrites: number, ask: Ask = askJev): Promise<{ verdict: Verdict; rewrites: number }> {
	const verdict = await judge(reply, rewrites, ask);
	record(agent, verdict, rewrites);
	return { verdict, rewrites: verdict.kind === "rewrite" ? rewrites + 1 : 0 };
}

type Entry = { type: string; message?: { role?: string; content?: unknown } };

/** The text of the last assistant message in a pi session. */
export function lastReply(entries: Entry[]): string {
	const entry = entries.findLast((e) => e.type === "message" && e.message?.role === "assistant");
	const content = entry?.message?.content;
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter((part) => part?.type === "text" && typeof part.text === "string")
		.map((part) => part.text)
		.join("\n");
}

export default function (pi: ExtensionAPI) {
	let rewrites = 0;

	pi.on("agent_before_settle", async (_event, ctx) => {
		if (!readEnabled()) return;
		const reply = lastReply(ctx.sessionManager.buildContextEntries() as Entry[]);
		const result = await step("pi", reply, rewrites);
		rewrites = result.rewrites;
		const verdict = result.verdict;
		if (verdict.kind === "show" && ctx.hasUI) ctx.ui.notify(verdict.warning, "warning");
		if (verdict.kind !== "rewrite") return;
		return {
			entries: [{ type: "custom_message", customType: "question-judge", content: verdict.reason, display: true }],
			continue: true,
		};
	});
}
