/**
 * rule gate: refuse an edit that puts a new rule in a rule file before the
 * user said yes to its text.
 *
 * The rule-creator skill has a draft rule judged first. "Was this text judged and
 * approved?" is a question a program can answer, so it is decided here and not
 * left to a written rule. skills/rule-creator/scripts/rule_gate decides; this file
 * only works out what the edit would leave in the file. A change made through
 * the shell is caught at commit, by harness/githooks/pre-commit.
 *
 * Trouble in the gate itself allows the call: only its own refusal blocks.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const GATE = join(dirname(fileURLToPath(import.meta.url)), "../../skills/rule-creator/scripts/rule_gate");
const RULE_FILE = /(^|\/)((AGENTS|CLAUDE)\.md|docs\/(triggered_)?rules\/.*\.md)$/;
const TIMEOUT_MS = 5000;

type Input = Record<string, unknown>;
type Swap = { from: string; to: string; all: boolean };

function swaps(input: Input): Swap[] {
	if (Array.isArray(input.edits)) {
		return input.edits.map((e: Input) => ({ from: String(e.oldText ?? ""), to: String(e.newText ?? ""), all: false }));
	}
	return [{ from: String(input.old_string ?? ""), to: String(input.new_string ?? ""), all: input.replace_all === true }];
}

/** The file's text after the call, or null when the call would fail anyway. */
export function textAfter(tool: string, input: Input, old: string): string | null {
	if (tool.toLowerCase() === "write") return typeof input.content === "string" ? input.content : null;
	let text = old;
	for (const { from, to, all } of swaps(input)) {
		if (from === "" && text === "") text = to;
		else if (from === "" || !text.includes(from)) return null;
		else text = all ? text.split(from).join(to) : text.replace(from, () => to);
	}
	return text;
}

/** The block reason for one Edit or Write call, or null to let it run. */
export function ruleBlock(tool: string, input: Input, cwd: string): string | null {
	if (!/^(edit|write)$/i.test(tool)) return null;
	const named = input.file_path ?? input.path;
	if (typeof named !== "string") return null;
	const path = resolve(cwd, named.replace(/^~(?=\/)/, homedir()));
	if (!RULE_FILE.test(path)) return null;
	let old = "";
	try {
		old = readFileSync(path, "utf8");
	} catch {
		// a new file: everything in it is new
	}
	const text = textAfter(tool, input, old);
	if (text === null) return null;
	const run = spawnSync(GATE, ["check-file", path], { input: text, encoding: "utf8", timeout: TIMEOUT_MS });
	const said = run.stderr ?? "";
	return run.status === 1 && said.startsWith("rule_gate: blocked") ? said.trim() : null;
}

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", (event, ctx) => {
		const reason = ruleBlock(event.toolName, (event.input ?? {}) as Input, ctx?.cwd ?? process.cwd());
		if (reason) return { block: true, reason };
	});
}
