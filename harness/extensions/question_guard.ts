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
 * Claude Code enforces it at Stop, through harness/hook.ts. pi has no
 * question tool, so the rule's fallback (ask in plain text) applies there and
 * the default export registers nothing.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** Blocks in a row before the guard lets a reply through, so it cannot loop. */
export const MAX_QUESTION_BLOCKS = 2;

/** The self-improvement line may follow the reply proper; it is never the ending. */
const TRAILER = /^Optimus Prime:/;
/** Markdown and quote marks that may close a line after its last character. */
const CLOSERS = /[\s*_`"'”’)\]]+$/;

/** The reply's last line when it ends with a question mark, else undefined. */
export function trailingQuestion(reply: string): string | undefined {
	const lines = reply.split("\n").map((line) => line.trim()).filter((line) => line && !TRAILER.test(line));
	const last = lines.at(-1)?.replace(CLOSERS, "") ?? "";
	return /[?？]$/.test(last) ? lines.at(-1) : undefined;
}

/** Why the reply is refused, with the call that replaces it; undefined when it may stand. */
export function questionBlock(reply: string): string | undefined {
	const line = trailingQuestion(reply);
	if (!line) return undefined;
	return (
		`Blocked: the reply ends with a question in plain text: "${line}"\n` +
		"Ask it with the question tool instead, one question per call, the recommended option first:\n" +
		'  AskUserQuestion({questions: [{question: "...?", header: "...", multiSelect: false, ' +
		'options: [{label: "... (Recommended)", description: "..."}, {label: "...", description: "..."}]}]})\n' +
		"If no answer is needed, end the reply with a statement instead."
	);
}

export default function (_pi: ExtensionAPI) {}
