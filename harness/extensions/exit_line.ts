/**
 * exit_line: "safe to exit" is said once per check.
 *
 * The line belongs to /all-done and /learn-from-session, after their checks
 * (docs/rules/experimental.md). On 2026-12-24 an agent said it twice more after
 * new work, with nothing checked again. A reply may hold it only when one of
 * the two skills ran, was not interrupted, and has not already given it in an
 * earlier turn.
 *
 * Claude Code runs it in the Stop hook, through replyLint in harness/hook.ts.
 * It reads Claude Code's transcript, so pi and Codex are not wired, and
 * package.json keeps the file out of pi.
 */

const SKILL = /(?:^|:)(?:all-done|learn-from-session)$/;
/** The go bar, or a line that opens with the all-clear. "Not safe to exit" is no match. */
const CLEAR = /\{\.go\}|^[^\w\n]*(?:(?:all done|learned from session) - )?safe to exit\b/im;

type Block = { type?: string; text?: string; name?: string; input?: { skill?: string } };
type Entry = { type?: string; isMeta?: boolean; isSidechain?: boolean; message?: { content?: string | Block[] } };

/** True when reply gives the all-clear, outside code. */
export function saysSafe(reply: string): boolean {
	return CLEAR.test(reply.replace(/^ *(`{3,}|~{3,})[\s\S]*?^ *\1/gm, "").replace(/`[^`\n]*`/g, ""));
}

/** What is wrong with the all-clear in reply, or "". */
export function exitLineHint(transcript: string, reply: string): string {
	if (!saysSafe(reply)) return "";
	let ran = false; // a check ran and its all-clear is still unused
	let said = false; // the all-clear was given in the turn being read
	for (const line of transcript.split("\n")) {
		let entry: Entry;
		try {
			entry = JSON.parse(line);
		} catch {
			continue;
		}
		if (!entry || entry.isSidechain || entry.isMeta) continue;
		const content = entry.message?.content;
		const blocks: Block[] = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
		for (const block of blocks) {
			if (entry.type === "assistant") {
				if (block.type === "text" && saysSafe(block.text ?? "")) said = true;
				if (block.type === "tool_use" && block.name === "Skill" && SKILL.test(block.input?.skill ?? "")) ran = true;
			} else if (entry.type === "user" && block.type === "text") {
				const text = block.text ?? "";
				if (said || text.startsWith("[Request interrupted")) ran = false;
				said = false;
				const command = text.match(/<command-name>\/?([^<]+)<\/command-name>/);
				if (command && SKILL.test(command[1].trim())) ran = true;
			}
		}
	}
	return ran ? "" : '"safe to exit" without a fresh check: leave the line out, or run the all-done skill\'s checks again when the user asks for it';
}
