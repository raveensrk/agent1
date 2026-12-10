/**
 * git_squash: the rule that offers to squash related commits, with its switch.
 *
 * /git-squash-suggest off|ask|auto decides whether git_squash.md reaches the prompt:
 * pi on the next request, Claude Code on the next session (hook.ts rules).
 * Same shape as telegraph.ts; the rule is appended, never replaced.
 *
 * Config: ~/.local/state/agent1/git_squash.json {"mode": "off|ask|auto"}, one
 * switch for every harness. Absent or malformed means auto, the chosen default.
 * An old {"enabled": true} reads as auto, {"enabled": false} as off.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const RULE_PATH = join(homedir(), "repos/agent1/harness/extensions/git_squash.md");
export const CONFIG_PATH = join(homedir(), ".local/state/agent1/git_squash.json");

export type Mode = "off" | "ask" | "auto";
export const MODES: Mode[] = ["off", "ask", "auto"];

export function readMode(path = CONFIG_PATH): Mode {
	try {
		const c = JSON.parse(readFileSync(path, "utf8")) as { mode?: unknown; enabled?: unknown };
		if (MODES.includes(c.mode as Mode)) return c.mode as Mode;
		return c.enabled === false ? "off" : "auto";
	} catch {
		return "auto";
	}
}

export function readEnabled(path = CONFIG_PATH): boolean {
	return readMode(path) !== "off";
}

export function writeMode(mode: Mode, path = CONFIG_PATH): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `${JSON.stringify({ mode }, null, 2)}\n`);
}

export function readRule(path = RULE_PATH): string {
	try {
		return readFileSync(path, "utf8").trim();
	} catch {
		return "";
	}
}

export function ruleSection(rule: string, path = RULE_PATH, mode: Mode = readMode()): string {
	if (!rule.trim()) return "";
	return `## Git squash rules (loaded from ${path})\n\nMode: ${mode}.\n\n${rule.trim()}`;
}

/** The switch: off|ask|auto writes (on is auto), status or nothing reads. Returns the line to show, or null on a bad word. */
export function squashSwitch(word: string, path = CONFIG_PATH): string | null {
	const mode = word === "on" ? "auto" : word;
	if (MODES.includes(mode as Mode)) writeMode(mode as Mode, path);
	else if (word && word !== "status") return null;
	const rule = readRule() ? "found" : "MISSING";
	return (
		`git squash: ${readMode(path)} - rule ${rule} at ${RULE_PATH}; ` +
		"pi applies it on the next request, Claude Code on the next session"
	);
}

/** A fix-like message: `fix typo`, `fix(x): test`, `typo`, `fixup! ...`. */
export const FIX_MESSAGE = /^(fixup!|squash!|fix\b|fix\(|typo\b|oops\b)/i;

function git(cwd: string, ...args: string[]): string {
	return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

/**
 * The deterministic fixup test: HEAD has a fix-like message, HEAD~1 is not
 * pushed, and both change the same files. Returns the nudge text, or "".
 */
export function fixupHint(cwd: string, mode: Mode = readMode()): string {
	try {
		const subject = git(cwd, "log", "-1", "--format=%s");
		if (!FIX_MESSAGE.test(subject)) return "";
		const files = (rev: string) => git(cwd, "show", "--format=", "--name-only", rev).split("\n").sort().join("\n");
		if (!files("HEAD") || files("HEAD") !== files("HEAD~1")) return "";
		let upstream = "";
		try {
			upstream = git(cwd, "rev-parse", "--abbrev-ref", "@{u}");
		} catch {
			// no upstream: nothing is pushed
		}
		if (upstream && git(cwd, "branch", "-r", "--contains", "HEAD~1")) return "";
		const target = git(cwd, "log", "-1", "--format=%h %s", "HEAD~1");
		const head = `Git squash: the commit just made, "${subject}", is a fixup of ${target} (same files, not pushed). `;
		if (mode === "auto")
			return `${head}Mode auto: following the Git squash rules, save the backup ref, squash the two now, report the two lines (Squashed ... into ..., Undo: ...) and show the new diff.`;
		return (
			`${head}Following the Git squash rules, end your reply by asking the user once whether to squash the two. ` +
			"Without a user to ask, say the squash was skipped and why."
		);
	} catch {
		return "";
	}
}

/** The repo root of cwd, or "" outside a repo. */
export function repoRoot(cwd: string): string {
	try {
		return git(cwd, "rev-parse", "--show-toplevel");
	} catch {
		return "";
	}
}

/** The last count commit ids on HEAD's line in cwd; one Bash call can make several. */
export function lastIds(cwd: string, count: number): string[] {
	try {
		return git(cwd, "log", `-${Math.max(1, count)}`, "--format=%H").split("\n").filter(Boolean);
	} catch {
		return [];
	}
}

/**
 * The finished-job test, for the Stop hook: of the commits this session made
 * in a repo, those still on HEAD's line and not on any remote. Two or more
 * give a reminder; the reply that already offers a squash gives none.
 */
export function jobHint(root: string, ids: string[], reply: string, mode: Mode = readMode()): string {
	if (/squash/i.test(reply)) return "";
	const live = ids.filter((id) => {
		try {
			git(root, "merge-base", "--is-ancestor", id, "HEAD");
			return !git(root, "branch", "-r", "--contains", id);
		} catch {
			return false;
		}
	});
	if (live.length < 2) return "";
	const list = live.map((id) => git(root, "log", "-1", "--format=%h %s", id)).join("; ");
	const head = `Git squash: this session made ${live.length} unpushed commits in ${root}: ${list}. `;
	if (mode === "auto")
		return (
			`${head}Mode auto: following the Git squash rules, if the job is done, group the ones that belong ` +
			"together from their diffs and squash each group of two or more now, backup ref first, and report each with its Squashed and Undo lines. " +
			"If they are separate jobs, say so in one line."
		);
	return (
		`${head}Following the Git squash rules, if the job is done, group the ones that belong together from their diffs ` +
		"and end your reply by asking once whether to squash each group. If they are separate jobs, say so in one line."
	);
}

/** Backup refs a Bash command saves by running `git update-ref refs/backup/squash-<id>`: each marks a squash. */
export function backupRefs(command: string): string[] {
	const run = /(^|[;&|]\s*)git\s+(?:-[Cc]\s+\S+\s+)*update-ref\s+(refs\/backup\/squash-[\w.-]+)/g;
	return [...new Set([...command.matchAll(run)].map((m) => m[2]))];
}

/** True when ref exists in the repo at cwd: a ref only named in quoted text never does. */
export function refExists(cwd: string, ref: string): boolean {
	try {
		git(cwd, "show-ref", "--verify", "--quiet", ref);
		return true;
	} catch {
		return false;
	}
}

/**
 * The report check, for the Stop hook: every squash this turn (one backup ref
 * each) needs its two lines in the reply. Returns the nudge text, or "".
 */
export function reportHint(refs: string[], reply: string): string {
	const missing = refs.filter((r) => !reply.includes(`Undo: git reset --hard ${r}`) || !/Squashed \d+ commits/.test(reply));
	if (!missing.length) return "";
	return (
		`Git squash: you saved ${missing.join(", ")} but the reply does not report the squash. ` +
		"Following the Git squash rules, add for each one the two lines " +
		"`Squashed <n> commits (<ids>) into <id>.` and `Undo: git reset --hard <ref>`, then the new diff."
	);
}

export const USAGE = "usage: /git-squash-suggest off|ask|auto|status";

export default function (pi: ExtensionAPI) {
	pi.on("before_agent_start", (event) => {
		if (!readEnabled()) return;
		const section = ruleSection(readRule());
		if (!section) return;
		return { systemPrompt: `${event.systemPrompt}\n\n${section}` };
	});

	pi.registerCommand("git-squash-suggest", {
		description: "Set git squash to off, ask or auto, or show its state",
		handler: async (args, ctx) => {
			const line = squashSwitch(args.trim().toLowerCase());
			ctx.ui.notify(line ?? USAGE, line ? "info" : "warning");
		},
	});
}
