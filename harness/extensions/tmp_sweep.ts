/**
 * tmp_sweep: at session end, move this session's scratch files in ~/tmp to
 * the Trash. Claude Code only, through harness/hook.ts (`tmp-start`,
 * `tmp-sweep`, `tmp-list`).
 *
 * Two halves:
 *
 * 1. Deterministic: which entries are this session's. A top-level entry of
 *    ~/tmp is a candidate only when it was not there at SessionStart and a
 *    tool call this session made names it AND writes. Another session's
 *    files fail the second test, even when this session read them. Never a
 *    candidate: anything under KEEP, and any entry that holds a `.git` (a
 *    repo or worktree may hold unsaved work).
 *    - A call writes when it is a Write or Edit (`file_path` with `content`
 *      or `new_string`; a file inside a new folder counts for the folder),
 *      or a command with a write sign, WRITE_SIGN: `>` (not `>/dev/null` or
 *      `>&2`), `cp`, `mv`, `mkdir`, `touch`, `tee`, `clone`, `mktemp`,
 *      `worktree add`, `rsync`, `-o`, `--output`, `unzip`, `tar -x`.
 *    - A call names an entry by path (`~/tmp/NAME`, `$HOME/tmp/NAME`), or by
 *      NAME alone in a call that also names ~/tmp (`cd ~/tmp && cp a NAME`).
 *      A path ending in 3 or more `X` is a mktemp template: `~/tmp/a.XXXXXX`
 *      names `a.` plus 6 letters or digits.
 * 2. Probabilistic: whether a candidate is still needed. Jev answers one
 *    yes/no question per candidate, from the tool calls that named it, in
 *    chunks of CHUNK asked in parallel. At TRASH_AT or more it goes to the
 *    Trash, all in one `trash` call (one call per path if that fails);
 *    below, or with no answer (no key, no network), it is kept. Every
 *    decision is logged.
 *
 * The log, LOG_PATH, holds names and probabilities, never file contents.
 * The SessionEnd output is not seen, so the next session's SessionStart
 * shows the last sweep once (`notice`), marked shown in SHOWN_PATH.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { API, JEV_TIMEOUT_MS, MODEL } from "./question_judge.ts";

export const TMP = join(homedir(), "tmp");
export const LOG_PATH = join(homedir(), ".local/state/agent1/tmp_sweep.jsonl");
/** The date and session of the last sweep shown at SessionStart. */
export const SHOWN_PATH = join(homedir(), ".local/state/agent1/tmp_sweep.shown");
/** Candidates per Jev request. */
export const CHUNK = 50;
/** Jev's probability of "scratch" at which a candidate goes to the Trash. */
export const TRASH_AT = 0.9;
/** Never touched: backups go in keep/; the job timing log is a rule's file. */
export const KEEP = new Set(["keep", "job_timings.jsonl"]);
/** Names the SessionStart notice shows before "and N more". */
export const NOTICE_NAMES = 5;
/** Tool-call text Jev sees per candidate, from the end. */
export const CONTEXT_CAP = 4000;

export type Ask = (body: object) => Promise<Record<string, number> | null>;
/** Moves PATHS to the Trash and returns the ones that went. */
export type Trash = (paths: string[]) => string[];
export type Decision = { name: string; p: number | null; trashed: boolean };

/** The top-level names in DIR, or [] when it is missing. */
export function snapshot(dir = TMP): string[] {
	try {
		return readdirSync(dir).sort();
	} catch {
		return [];
	}
}

/** The input of every tool call the transcript's assistant made, as text. */
export function toolInputs(transcript: string): string[] {
	const out: string[] = [];
	for (const line of transcript.split("\n")) {
		if (!line.trim()) continue;
		try {
			const entry = JSON.parse(line) as { type?: string; message?: { content?: unknown } };
			if (entry.type !== "assistant" || !Array.isArray(entry.message?.content)) continue;
			for (const part of entry.message.content as { type?: string; input?: unknown }[]) {
				if (part.type === "tool_use") out.push(JSON.stringify(part.input ?? {}));
			}
		} catch {
			// a line that is not JSON names nothing
		}
	}
	return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A command's write signs; see the header. */
export const WRITE_SIGN =
	/>|\b(cp|mv|mkdir|touch|tee|mktemp|rsync|unzip)\s|\bclone\b|worktree add|\s-o\s|--output|\btar\s+-?[a-wyz]*x/;

/** Whether the tool input INPUT (JSON text) writes a file. */
export function writes(input: string): boolean {
	try {
		const o = JSON.parse(input) as Record<string, unknown>;
		if (typeof o.file_path === "string") return "content" in o || "new_string" in o;
		if (typeof o.command !== "string") return false;
		return WRITE_SIGN.test(o.command.replace(/\d*>\s*\/dev\/null|\d*>&\d/g, ""));
	} catch {
		return false;
	}
}

/** Whether NAME fits the mktemp template TPL: its trailing X's are letters or digits. */
function fitsTemplate(tpl: string, name: string): boolean {
	const xs = /X{3,}$/.exec(tpl);
	if (!xs) return false;
	return new RegExp(`^${escape(tpl.slice(0, xs.index))}[A-Za-z0-9]{${xs[0].length}}$`).test(name);
}

/**
 * The tool inputs that name NAME in ~/tmp: by path (`~/tmp/NAME`,
 * `$HOME/tmp/NAME`, `/Users/x/tmp/NAME`), by NAME alone in a call that also
 * names ~/tmp, such as `cd ~/tmp && cp a NAME`, or by a mktemp template.
 */
export function mentions(inputs: string[], name: string, home = homedir()): string[] {
	const n = escape(name);
	const tmpRe = `(~|\\$HOME|\\$\\{HOME\\}|${escape(home)})/tmp`;
	const byPath = new RegExp(`${tmpRe}/${n}(?![\\w.-])`);
	const inTmp = new RegExp(`${tmpRe}(?![\\w.-])`);
	const bare = new RegExp(`(?<![\\w./-])${n}(?![\\w.-])`);
	const tplPath = new RegExp(`${tmpRe}/([\\w.-]*X{3})(?![\\w.-])`, "g");
	const tplBare = /(?<![\w./-])([\w.-]*X{3,})(?![\w.-])/g;
	const byTemplate = (t: string) =>
		[...t.matchAll(tplPath)].some((m) => fitsTemplate(m[2], name)) ||
		(inTmp.test(t) && [...t.matchAll(tplBare)].some((m) => fitsTemplate(m[1], name)));
	return inputs.filter((t) => byPath.test(t) || (inTmp.test(t) && bare.test(t)) || byTemplate(t));
}

function holdsGit(path: string): boolean {
	try {
		return statSync(path).isDirectory() && existsSync(join(path, ".git"));
	} catch {
		return false;
	}
}

/** This session's entries: new since BEFORE, named by a tool call, not kept. */
export function candidates(before: string[], now: string[], inputs: string[], dir = TMP): string[] {
	const old = new Set(before);
	return now.filter(
		(name) => !old.has(name) && !KEEP.has(name) && !holdsGit(join(dir, name)) && mentions(inputs, name).some(writes),
	);
}

/** One Noul per candidate, keyed c0, c1, ... in CANDS order. */
export function payload(cands: { name: string; isDir: boolean; context: string }[]): object {
	const state: Record<string, string> = {};
	const questions: Record<string, object> = {};
	cands.forEach((c, i) => {
		state[`c${i}`] = `${c.isDir ? "folder" : "file"} ~/tmp/${c.name}\n\nTool calls that named it:\n${c.context}`;
		questions[`c${i}`] = {
			type: "noul",
			instructions:
				`Is the ${c.isDir ? "folder" : "file"} in \`c${i}\` scratch that the AI session made for its own use ` +
				"and no longer needs once the session ends?",
			criteria: {
				true: "A probe, spike, test copy, scratch output or throwaway clone used only while working",
				false: "A backup, report, export or result the user may still want after the session",
			},
		};
	});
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
			signal: AbortSignal.timeout(JEV_TIMEOUT_MS * 3),
		});
		if (!response.ok) return null;
		const raw = (await response.json()) as { answers?: Record<string, { noul?: number }> };
		const out: Record<string, number> = {};
		for (const [k, a] of Object.entries(raw.answers ?? {})) if (Number.isFinite(a?.noul)) out[k] = a.noul as number;
		return out;
	} catch {
		return null;
	}
};

/** Move PATHS to the Trash with one `trash` call, or one call per path when that fails. */
export const toTrash: Trash = (paths) => {
	const run = (args: string[]) => spawnSync("trash", args, { stdio: "ignore", timeout: 30000 }).status === 0;
	if (paths.length === 0 || run(paths)) return paths;
	return paths.filter((p) => existsSync(p) && run([p]));
};

/**
 * Sweep: decide each candidate and move the scratch ones to the Trash.
 * Logs one line and returns the decisions.
 */
export async function sweep(
	session: string,
	before: string[],
	transcript: string,
	opts: { dir?: string; ask?: Ask; trash?: Trash; log?: string } = {},
): Promise<Decision[]> {
	const dir = opts.dir ?? TMP;
	const inputs = toolInputs(transcript);
	const names = candidates(before, snapshot(dir), inputs, dir);
	if (names.length === 0) return [];
	const cands = names.map((name) => {
		let isDir = false;
		try {
			isDir = statSync(join(dir, name)).isDirectory();
		} catch {
			// gone already
		}
		return { name, isDir, context: mentions(inputs, name).join("\n").slice(-CONTEXT_CAP) };
	});
	const chunks: (typeof cands)[] = [];
	for (let i = 0; i < cands.length; i += CHUNK) chunks.push(cands.slice(i, i + CHUNK));
	const ask = opts.ask ?? askJev;
	const answers = await Promise.all(chunks.map(async (c) => (await ask(payload(c)).catch(() => null)) ?? {}));
	const ps = cands.map((_, i) => answers[Math.floor(i / CHUNK)][`c${i % CHUNK}`] ?? null);
	const scratch = cands.filter((_, i) => ps[i] !== null && (ps[i] as number) >= TRASH_AT).map((c) => join(dir, c.name));
	const gone = new Set(scratch.length ? (opts.trash ?? toTrash)(scratch) : []);
	const decisions = cands.map((c, i) => ({ name: c.name, p: ps[i], trashed: gone.has(join(dir, c.name)) }));
	const log = opts.log ?? LOG_PATH;
	mkdirSync(dirname(log), { recursive: true });
	appendFileSync(log, `${JSON.stringify({ date: new Date().toISOString(), session, decisions })}\n`);
	return decisions;
}

/** The last N log lines, as `trashed` and `kept` lines for the all-done skill. */
export function list(n = 5, log = LOG_PATH): string {
	let lines: string[] = [];
	try {
		lines = readFileSync(log, "utf8").trim().split("\n").filter(Boolean).slice(-n);
	} catch {
		return "no sweeps logged\n";
	}
	return lines
		.map((l) => {
			const e = JSON.parse(l) as { date: string; session: string; decisions: Decision[] };
			const fmt = (d: Decision) => `${d.name} (${d.p === null ? "no answer" : d.p.toFixed(2)})`;
			const t = e.decisions.filter((d) => d.trashed).map(fmt);
			const k = e.decisions.filter((d) => !d.trashed).map(fmt);
			return `${e.date} ${e.session}\n  trashed: ${t.join(", ") || "-"}\n  kept: ${k.join(", ") || "-"}\n`;
		})
		.join("");
}

/**
 * The one-line SessionStart notice for the last sweep, or null: only when it
 * is another session's, trashed something, and was not shown before. Marks
 * it shown in SHOWN.
 */
export function notice(session: string, log = LOG_PATH, shown = SHOWN_PATH): string | null {
	try {
		const last = readFileSync(log, "utf8").trim().split("\n").pop() ?? "";
		const e = JSON.parse(last) as { date: string; session: string; decisions: Decision[] };
		const key = `${e.date} ${e.session}`;
		if (e.session === session || (existsSync(shown) && readFileSync(shown, "utf8").trim() === key)) return null;
		const gone = e.decisions.filter((d) => d.trashed).map((d) => d.name);
		if (gone.length === 0) return null;
		mkdirSync(dirname(shown), { recursive: true });
		writeFileSync(shown, `${key}\n`);
		const named = gone.slice(0, NOTICE_NAMES).join(", ") + (gone.length > NOTICE_NAMES ? `, and ${gone.length - NOTICE_NAMES} more` : "");
		return `Last session's tmp sweep moved ${gone.length} to the Trash: ${named} (\`hook.ts tmp-list\` shows all).`;
	} catch {
		return null;
	}
}
