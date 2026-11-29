/**
 * question_guard: a reply must not end with a question.
 *
 * The rule (docs/rules/experimental.md, "Questions go through the question
 * tool") sends every question to the user through the harness's question
 * tool. The decidable half is the ending: a reply whose last line ends with
 * "?" asked in plain text. A question further up is left to the prose rule,
 * because a quoted or rhetorical one there is harmless and a regex cannot
 * tell them apart.
 *
 * Claude Code enforces it at Stop and SubagentStop, through harness/hook.ts,
 * and its question tool is AskUserQuestion. pi had no question tool, so this
 * extension registers one, `ask_question`, and enforces the ending at
 * agent_before_settle. A sub-agent cannot reach the user in either harness:
 * its ending is refused too, with a statement of the open decision as the
 * replacement, and the parent asks.
 *
 * pi without a UI (print and JSON mode) has no one to ask, so nothing is
 * enforced there and the rule's plain-text fallback applies.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** Blocks in a row before the guard lets a reply through, so it cannot loop. */
export const MAX_QUESTION_BLOCKS = 2;

/** The self-improvement line may follow the reply proper; it is never the ending. */
const TRAILER = /^Optimus Prime:/;
/** Markdown and quote marks that may close a line after its last character. */
const CLOSERS = /[\s*_`"'”’)\]]+$/;

/** What replaces the plain-text question, per harness and per kind of agent. */
export const STEER = {
	claude:
		"Ask it with the question tool instead, one question per call, the recommended option first:\n" +
		'  AskUserQuestion({questions: [{question: "...?", header: "...", multiSelect: false, ' +
		'options: [{label: "... (Recommended)", description: "..."}, {label: "...", description: "..."}]}]})\n' +
		"If no answer is needed, end the reply with a statement instead.",
	pi:
		"Ask it with the question tool instead, one question per call, the recommended option first:\n" +
		'  ask_question({question: "...?", options: [{label: "... (Recommended)", description: "..."}, ' +
		'{label: "...", description: "..."}]})\n' +
		"If no answer is needed, end the reply with a statement instead.",
	subagent:
		"A sub-agent cannot reach the user. End with a statement instead, for the parent to ask:\n" +
		"  Open decision: <what must be decided>. Assumed: <the option you took>, because <why>.",
} as const;

/** The reply's last line when it ends with a question mark, else undefined. */
export function trailingQuestion(reply: string): string | undefined {
	const lines = reply.split("\n").map((line) => line.trim()).filter((line) => line && !TRAILER.test(line));
	const last = lines.at(-1)?.replace(CLOSERS, "") ?? "";
	return /[?？]$/.test(last) ? lines.at(-1) : undefined;
}

/** Why the reply is refused, with what replaces it; undefined when it may stand. */
export function questionBlock(reply: string, steer: string = STEER.claude): string | undefined {
	const line = trailingQuestion(reply);
	if (!line) return undefined;
	return `Blocked: the reply ends with a question in plain text: "${line}"\n${steer}`;
}

type Option = { label: string; description?: string };
const OTHER = "Type something else";

/** A select row: the label, and its description when it has one. */
export function optionRow(option: Option): string {
	return option.description ? `${option.label} - ${option.description}` : option.label;
}

/** The text of the last assistant message that has any. */
function lastAssistantText(messages: unknown[]): string {
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i] as { role?: string; content?: unknown };
		if (message?.role !== "assistant") continue;
		if (typeof message.content === "string") return message.content;
		if (!Array.isArray(message.content)) continue;
		const text = message.content.filter((block) => block?.type === "text").map((block) => block.text).join("\n");
		if (text.trim()) return text;
	}
	return "";
}

export default function (pi: ExtensionAPI) {
	// pi-subagents marks a child session with this variable.
	const child = Boolean(process.env.PI_SUBAGENT_CHILD);
	let blocks = 0;

	pi.registerTool({
		name: "ask_question",
		label: "Ask question",
		description:
			"Ask the user one question and let them pick an answer or type their own. " +
			"The only way to ask the user anything: clarifying questions, confirmations and picks.",
		promptSnippet: "Ask the user one question with two to four answers to pick from",
		promptGuidelines: [
			"Every question to the user goes through ask_question, never as plain text in a reply; a reply never ends with a question.",
			"Ask one question per ask_question call, with two to four options and the recommended one first, marked (Recommended).",
		],
		// A plain JSON Schema, so this file loads under bare node for harness/hook.ts.
		parameters: {
			type: "object",
			properties: {
				question: { type: "string", description: "The one question to ask, ending with a question mark" },
				options: {
					type: "array",
					description: "Two to four answers; the recommended one first",
					items: {
						type: "object",
						properties: {
							label: { type: "string", description: "The answer, in a few words" },
							description: { type: "string", description: "What picking it means, in one line" },
						},
						required: ["label"],
					},
				},
			},
			required: ["question", "options"],
		} as never,
		executionMode: "sequential",

		async execute(_id: string, params: { question: string; options: Option[] }, _signal: unknown, _update: unknown, ctx: any) {
			const say = (text: string) => ({ content: [{ type: "text" as const, text }], details: {} });
			if (!ctx.hasUI) return say("No user to ask in this mode. State what you assumed and go on.");
			const rows = (params.options ?? []).map(optionRow);
			const pick = await ctx.ui.select(params.question, [...rows, OTHER]);
			if (pick === undefined) return say("The user dismissed the question. Do not ask it again; stop and wait.");
			if (pick !== OTHER) return say(`User picked: ${params.options[rows.indexOf(pick)].label}`);
			const typed = await ctx.ui.input(params.question, "Your answer");
			return say(typed?.trim() ? `User wrote: ${typed.trim()}` : "The user gave no answer. Do not ask it again; stop and wait.");
		},
	} as never);

	pi.on("agent_before_settle", (event, ctx) => {
		if (event.outcome !== "completed" || !event.context.canContinue) return;
		if (!child && !ctx.hasUI) return;
		const reason =
			blocks < MAX_QUESTION_BLOCKS
				? questionBlock(lastAssistantText(event.context.contextMessages), child ? STEER.subagent : STEER.pi)
				: undefined;
		blocks = reason ? blocks + 1 : 0;
		if (!reason) return;
		return {
			entries: [...event.entries, { type: "custom_message", customType: "question-guard", content: reason, display: false }],
			continue: true,
		};
	});
}
