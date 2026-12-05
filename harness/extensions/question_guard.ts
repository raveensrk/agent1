/**
 * ask_question: pi has no question tool, so this extension registers one.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type Option = { label: string; description?: string };
const OTHER = "Type something else";

/** A select row: the label, and its description when it has one. */
export function optionRow(option: Option): string {
	return option.description ? `${option.label} - ${option.description}` : option.label;
}

export default function (pi: ExtensionAPI) {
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

}
