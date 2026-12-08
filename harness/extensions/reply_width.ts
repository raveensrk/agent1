/**
 * reply_width: a reply's lines stay within LIMIT characters.
 *
 * The rule is in docs/rules/experimental.md. As prose alone it did not hold:
 * on 08 Dec 2026 two fresh agents read it and wrote lines up to 613
 * characters wide. This check measures the reply when it ends and sends a
 * wide one back with the lines to fix.
 *
 * Exempt, as the rule says: text shown as it is, which a reply puts in a
 * fenced or indented code block, and a line whose only overflow is one
 * unbreakable token - the token that crosses the limit is the line's last.
 *
 * In Claude Code the reply painter (harness/paint) wraps prose on screen, so
 * there only a table row is sent back: it must stay one line, and the painter
 * cannot fix it. The caller says so with tablesOnly.
 *
 * After MAX_REWRITES rewrites in a row the reply is shown anyway, with a
 * warning, so a reply that cannot fit never loops.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { lastReply } from "./question_judge.ts";

export const LIMIT = 80;
export const MAX_REWRITES = 2;
const MAX_LISTED = 8;
const FENCE = /^\s*(```|~~~)/;

export type Wide = { line: number; width: number; kind: "table" | "prose"; text: string };
export type Verdict = { kind: "pass" } | { kind: "rewrite"; reason: string } | { kind: "show"; warning: string };

/** Characters in LINE, an emoji or accented letter counted once. */
export function width(line: string): number {
	return [...line].length;
}

/** The only text past LIMIT is the line's last token, and it cannot be wrapped. */
export function oneTokenOverflow(line: string): boolean {
	const stripped = line.trimEnd();
	const lastSpace = stripped.lastIndexOf(" ");
	const head = stripped.slice(0, lastSpace + 1);
	const token = stripped.slice(lastSpace + 1);
	const unbreakable = token.includes("://") || token.includes("](") || token.includes("/") || width(token) > LIMIT / 2;
	return width(head) <= LIMIT && unbreakable;
}

/** Every line of REPLY over LIMIT that the rule does not exempt. */
export function wideLines(reply: string): Wide[] {
	const found: Wide[] = [];
	let fence = "";
	let previousBlank = true;
	let indented = false;
	reply.split("\n").forEach((text, index) => {
		const mark = FENCE.exec(text)?.[1] ?? "";
		if (fence) {
			if (mark === fence) fence = "";
			return;
		}
		if (mark) {
			fence = mark;
			return;
		}
		const blank = text.trim() === "";
		// an indented code block: 4 spaces or a tab, opened after a blank line
		const deep = /^( {4}|\t)/.test(text) && !/^\s*([-*+]|\d+[.)]|[A-Za-z][.)])\s/.test(text);
		indented = deep && (indented || previousBlank) && !blank;
		previousBlank = blank;
		if (indented || width(text) <= LIMIT || oneTokenOverflow(text)) return;
		found.push({ line: index + 1, width: width(text), kind: text.trimStart().startsWith("|") ? "table" : "prose", text });
	});
	return found;
}

export const TAIL = "Rewrite the whole reply with every line at 80 characters or fewer and send it again. Say nothing about this check or the earlier reply.";

function listed(wide: Wide[]): string {
	const rows = wide.slice(0, MAX_LISTED).map((w) => `- line ${w.line}, ${w.width} characters, ${w.kind}: ${[...w.text.trim()].slice(0, 40).join("")}...`);
	if (wide.length > MAX_LISTED) rows.push(`- and ${wide.length - MAX_LISTED} more`);
	return rows.join("\n");
}

/** What to do with REPLY after REWRITES rewrites in a row. With tablesOnly, wide prose is let through. */
export function judge(reply: string, rewrites: number, tablesOnly = false): Verdict {
	const wide = wideLines(reply).filter((w) => !tablesOnly || w.kind === "table");
	if (wide.length === 0) return { kind: "pass" };
	const count = `${wide.length} ${wide.length === 1 ? "line is" : "lines are"} over ${LIMIT} characters`;
	if (rewrites >= MAX_REWRITES) return { kind: "show", warning: `⚠️ width: ${count}` };
	const fixes = [
		...(wide.some((w) => w.kind === "prose") ? ["- prose and list items: break the line at a space before column 81; a list item's next line is indented under its text"] : []),
		...(wide.some((w) => w.kind === "table") ? ["- table: split it into narrower tables, or turn its cells into a nested list"] : []),
		"- output, a diff, a long command or path: put it in a fenced code block, which is exempt",
	];
	return { kind: "rewrite", reason: `reply width: ${count}.\n${listed(wide)}\nFix:\n${fixes.join("\n")}\n${TAIL}` };
}

/** judge, plus the rewrite count to keep: one more after a rewrite, 0 otherwise. */
export function step(reply: string, rewrites: number, tablesOnly = false): { verdict: Verdict; rewrites: number } {
	const verdict = judge(reply, rewrites, tablesOnly);
	return { verdict, rewrites: verdict.kind === "rewrite" ? rewrites + 1 : 0 };
}

export default function (pi: ExtensionAPI) {
	let rewrites = 0;

	pi.on("agent_before_settle", async (_event, ctx) => {
		const result = step(lastReply(ctx.sessionManager.buildContextEntries() as Parameters<typeof lastReply>[0]), rewrites);
		rewrites = result.rewrites;
		const verdict = result.verdict;
		if (verdict.kind === "show" && ctx.hasUI) ctx.ui.notify(verdict.warning, "warning");
		if (verdict.kind !== "rewrite") return;
		return {
			entries: [{ type: "custom_message", customType: "reply-width", content: verdict.reason, display: true }],
			continue: true,
		};
	});
}
