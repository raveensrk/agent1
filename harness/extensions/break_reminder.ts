/**
 * break_reminder: 15 minutes of work, then prompts wait for a 15 minute break.
 *
 * The rule (docs/rules/break.md) is for the user, not the agent. A hook has
 * no timer, so the clock is worked out from the prompts: the first prompt
 * after a break starts the work clock, and once WORK_MS have passed a prompt
 * goes through only after BREAK_MS with no prompt accepted. A break that
 * began before the reminder was seen therefore counts in full, and the wait
 * never runs past BREAK_MS after the work time was up.
 *
 * Only the user's prompts are held. A running agent finishes its work, and
 * its tool calls are where the reminder line gets printed: once per work
 * stretch, at the first event after the time is up.
 *
 * `break skip` lifts the wait once and is logged, so the count shows how
 * often it is used. Claude Code takes it as a prompt of exactly those words
 * (a held prompt hook is the one thing sure to run) or from a shell through
 * harness/hook.ts; pi takes it as /break skip.
 *
 * State: ~/.local/state/agent1/break.json, one clock for every session and
 * every harness, because the time at the desk is one thing. pi without a UI
 * has no one at the desk and holds nothing; Claude Code's hook cannot tell a
 * headless run from a typed prompt, so `claude -p` waits as well.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** Work time before a break is due: 15 min. */
export const WORK_MS = 900_000;
/** Time without a prompt that counts as a break: 15 min. */
export const BREAK_MS = 900_000;
/** Skips kept in the log; older ones drop off. */
const MAX_SKIPS = 200;

export const STATE_PATH = join(homedir(), ".local/state/agent1/break.json");

export type BreakState = {
	/** When the current work stretch began. */
	workStart?: number;
	/** The last prompt that went through. */
	lastPrompt?: number;
	/** The workStart whose reminder line was already printed. */
	reminded?: number;
	/** When each skip was taken. */
	skips: number[];
};

export function readState(path = STATE_PATH): BreakState {
	try {
		const state = JSON.parse(readFileSync(path, "utf8")) as Partial<BreakState>;
		return { ...state, skips: Array.isArray(state.skips) ? state.skips : [] };
	} catch {
		return { skips: [] };
	}
}

export function writeState(state: BreakState, path = STATE_PATH): void {
	mkdirSync(dirname(path), { recursive: true });
	// Sessions share the file; a rename never leaves one of them a half-written read.
	const draft = `${path}.${process.pid}.tmp`;
	writeFileSync(draft, `${JSON.stringify(state)}\n`);
	renameSync(draft, path);
}

/** When prompts open again, while a break is owed at `now`; undefined when none is. */
export function breakEnds(state: BreakState, now: number): number | undefined {
	const { workStart, lastPrompt } = state;
	if (workStart === undefined || lastPrompt === undefined) return undefined;
	// A clock set back must not hold prompts, so times in the future do not count.
	if (now < lastPrompt || now - workStart < WORK_MS) return undefined;
	const ends = lastPrompt + BREAK_MS;
	return now < ends ? ends : undefined;
}

function minutes(ms: number): number {
	return Math.max(1, Math.ceil(ms / 60_000));
}

function clock(time: number): string {
	const date = new Date(time);
	return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** The line the user sees once when the work time is up. */
export function reminderText(ends: number, now: number): string {
	return (
		`Break time: ${WORK_MS / 60_000} min of work are up. Prompts wait until ${clock(ends)} ` +
		`(${minutes(ends - now)} min); the agent keeps working. Way out: break skip`
	);
}

/** Why a prompt is held, with the way out. */
export function holdText(ends: number, now: number): string {
	return (
		`On a break: prompts open again at ${clock(ends)}, in ${minutes(ends - now)} min. ` +
		`Nothing was sent. To get through now, send "break skip" (logged), then your prompt.`
	);
}

/** A prompt at `now`: the reason it is held, or undefined once it is counted and may go. */
export function onPrompt(state: BreakState, now: number): string | undefined {
	const ends = breakEnds(state, now);
	if (ends !== undefined) {
		state.reminded = state.workStart;
		return holdText(ends, now);
	}
	const away = state.lastPrompt === undefined || now - state.lastPrompt >= BREAK_MS || now < state.lastPrompt;
	if (away || state.workStart === undefined) state.workStart = now;
	state.lastPrompt = now;
	return undefined;
}

/** Any other event at `now`: the reminder line, the first time a break is owed in this work stretch. */
export function onActivity(state: BreakState, now: number): string | undefined {
	const ends = breakEnds(state, now);
	if (ends === undefined || state.reminded === state.workStart) return undefined;
	state.reminded = state.workStart;
	return reminderText(ends, now);
}

/** Skips taken on the day of `now`. */
export function skipsToday(state: BreakState, now: number): number {
	const day = new Date(now).toDateString();
	return state.skips.filter((at) => new Date(at).toDateString() === day).length;
}

/** Lift the wait once: a new work stretch starts at `now`, and the skip is logged. */
export function skip(state: BreakState, now: number): string {
	if (breakEnds(state, now) === undefined) return "No break is owed, so there is nothing to skip.";
	state.skips = [...state.skips, now].slice(-MAX_SKIPS);
	state.workStart = now;
	state.lastPrompt = now;
	return `Break skipped and logged: ${skipsToday(state, now)} today. The next break is due at ${clock(now + WORK_MS)}.`;
}

/** Where the clock stands, in one line. */
export function statusText(state: BreakState, now: number): string {
	const skipped = `${skipsToday(state, now)} skipped today`;
	const ends = breakEnds(state, now);
	if (ends !== undefined) return `break: on a break until ${clock(ends)}, ${minutes(ends - now)} min left; ${skipped}`;
	const { workStart, lastPrompt } = state;
	if (workStart === undefined || lastPrompt === undefined || now - lastPrompt >= BREAK_MS || now < lastPrompt) {
		return `break: rested, the work clock starts at the next prompt; ${skipped}`;
	}
	return `break: working since ${clock(workStart)}, break due at ${clock(workStart + WORK_MS)}; ${skipped}`;
}

/** True for a prompt that is the skip command and nothing else. */
export function isSkip(prompt: string): boolean {
	return /^\/?break\s+skip$/i.test(prompt.trim());
}

/** Read the state, run one step over it, and write it back when the step changed it. */
export function step<T>(run: (state: BreakState) => T, path = STATE_PATH): T {
	const state = readState(path);
	const before = JSON.stringify(state);
	const result = run(state);
	if (JSON.stringify(state) !== before) writeState(state, path);
	return result;
}

export default function (pi: ExtensionAPI, now: () => number = Date.now, path = STATE_PATH) {
	pi.on("input", (event, ctx) => {
		// Only a person typing is at the desk: print mode, RPC and extension messages pass.
		if (!ctx.hasUI || event.source !== "interactive") return;
		const reason = step((state) => onPrompt(state, now()), path);
		if (!reason) return;
		ctx.ui.notify(reason.replace('send "break skip"', "run /break skip"), "warning");
		return { action: "handled" as const };
	});

	pi.on("tool_result", (_event, ctx) => {
		if (!ctx.hasUI) return;
		const line = step((state) => onActivity(state, now()), path);
		if (line) ctx.ui.notify(line.replace("break skip", "/break skip"), "info");
	});

	pi.registerCommand("break", {
		description: "Show the break clock, or skip the break that is owed (logged)",
		handler: async (args, ctx) => {
			const word = args.trim().toLowerCase();
			if (word === "skip") ctx.ui.notify(step((state) => skip(state, now()), path), "info");
			else if (!word || word === "status") ctx.ui.notify(statusText(readState(path), now()), "info");
			else ctx.ui.notify("usage: /break skip|status", "warning");
		},
	});
}
