/**
 * shared tree guard: stop a session once when someone else is changing the
 * git tree it is about to work in.
 *
 * Measured 2026-11-30: two sessions worked in ~/repos/my_diary/journal at once.
 * Neither knew of the other. One saw it only when a build ran code it had not
 * written, after its edits were already mixed into the other's uncommitted
 * work; taking them back out by hand cost 4 tool calls and a backup patch.
 * docs/rules/parallel_sessions.md already said "a second concurrent session on
 * one repo takes its own worktree and branch" - a rule that depends on the
 * session noticing, so this guard notices for it.
 *
 * Two signals, both from git and the clock, neither from the command's text
 * (those edits were all made by scripts run through the shell, so a guard on
 * the edit tool alone would have seen nothing):
 *
 * - first call in a tree: it holds uncommitted changes modified in the last
 *   RECENT_MINUTES minutes. This session cannot have made them.
 * - later calls: the tree's fingerprint (HEAD, the dirty paths, their sizes
 *   and modification times) is not the one this session left after its last
 *   call, so something changed in between.
 *
 * It blocks once per tree per session and then stays quiet: the block is a
 * notice the session must read, not a wall. The changes may be the user's own
 * leftovers, or a file they are editing by hand, and only the session can ask.
 * The block prints the worktree command, so the next step is the right one.
 *
 * Calls that run at the same time would see each other's changes, so a tree is
 * compared only when no call of this session is still running in it (`pending`);
 * a count that a refused call left behind is dropped after PENDING_MINUTES.
 * Any git failure or timeout allows the call: the guard never blocks on its
 * own trouble.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

export const RECENT_MINUTES = 15;
export const PENDING_MINUTES = 15;
const GIT_TIMEOUT_MS = 3000;
const LISTED = 5;
const MINUTE_MS = 60_000;

/** What a session remembers about one tree, kept across its tool calls. */
export type Tree = { fingerprint: string; warned: boolean; pending: number; since: number };
export type Trees = Record<string, Tree>;

/** A dirty path and when it last changed (0 when it is gone from disk). */
export type Dirty = { path: string; mtime: number };
export type Snapshot = { fingerprint: string; dirty: Dirty[] };

function git(root: string, args: string[]): string | null {
	try {
		return execFileSync("git", ["-C", root, ...args], {
			encoding: "utf8",
			timeout: GIT_TIMEOUT_MS,
			stdio: ["ignore", "pipe", "ignore"],
		});
	} catch {
		return null;
	}
}

/** The directory a tool call works in: the edited file's, or the shell's. */
export function callDir(tool: string, input: Record<string, unknown>, cwd: string): string | null {
	const name = tool.toLowerCase();
	if (name === "edit" || name === "write") {
		const path = input.file_path ?? input.path;
		if (typeof path !== "string" || !path) return null;
		let dir = dirname(isAbsolute(path) ? path : resolve(cwd, path));
		while (!existsSync(dir) && dirname(dir) !== dir) dir = dirname(dir);
		return dir;
	}
	if (name !== "bash" || typeof input.command !== "string") return null;
	// A leading `cd DIR &&` names where the rest runs.
	const cd = /^\s*cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))\s*(?:&&|;)/.exec(input.command);
	const target = cd?.[1] ?? cd?.[2] ?? cd?.[3];
	if (!target) return cwd;
	const expanded = target === "~" || target.startsWith("~/") ? join(homedir(), target.slice(1)) : target;
	const dir = isAbsolute(expanded) ? expanded : resolve(cwd, expanded);
	return existsSync(dir) ? dir : cwd;
}

/** The top of the git work tree holding DIR, or null outside one. */
export function repoRoot(dir: string): string | null {
	if (!dir || !existsSync(dir)) return null;
	const top = git(dir, ["rev-parse", "--show-toplevel"])?.trim();
	return top || null;
}

/** HEAD plus every dirty path with its size and time: what "unchanged" means. */
export function snapshot(root: string): Snapshot | null {
	const head = git(root, ["rev-parse", "HEAD"]) ?? "no-head\n";
	const status = git(root, ["status", "--porcelain=v1", "-z"]);
	if (status === null) return null;
	const entries = status.split("\0").filter(Boolean);
	const dirty: Dirty[] = [];
	const lines: string[] = [head.trim()];
	for (let index = 0; index < entries.length; index += 1) {
		const entry = entries[index];
		const code = entry.slice(0, 2);
		const path = entry.slice(3);
		// A rename or copy is followed by its old path, which is not on disk.
		if (code.includes("R") || code.includes("C")) index += 1;
		let stamp = "gone";
		let mtime = 0;
		try {
			const stat = statSync(join(root, path));
			mtime = stat.mtimeMs;
			stamp = `${stat.size}:${Math.floor(stat.mtimeMs)}`;
		} catch {
			// deleted, or a path git quotes differently: its status line still counts
		}
		lines.push(`${code} ${path} ${stamp}`);
		dirty.push({ path, mtime });
	}
	return { fingerprint: createHash("sha256").update(lines.join("\n")).digest("hex"), dirty };
}

function listed(dirty: Dirty[], now: number): string {
	const newest = [...dirty].sort((a, b) => b.mtime - a.mtime).slice(0, LISTED);
	const rows = newest.map((d) => {
		const age = d.mtime ? `${Math.max(0, Math.round((now - d.mtime) / MINUTE_MS))} min ago` : "deleted";
		return `  ${d.path}  (${age})`;
	});
	if (dirty.length > LISTED) rows.push(`  ... and ${dirty.length - LISTED} more`);
	return rows.join("\n");
}

function reason(root: string, what: string, dirty: Dirty[], now: number): string {
	const repo = basename(root);
	return [
		`Blocked once: ${root} ${what}`,
		listed(dirty, now) || "  (no uncommitted changes now: HEAD moved)",
		"Another session, or the user, may be working in this tree (docs/rules/parallel_sessions.md).",
		"Do not edit here until you know whose changes these are. To work beside them, take your own worktree and branch:",
		`  git -C ${root} worktree add -b NAME ~/tmp/${repo}-NAME HEAD`,
		"If you only read here, or the user confirms the changes are theirs or yours, repeat the same call: it passes now.",
		"This tree is not checked again this session.",
	].join("\n");
}

/**
 * Before a call in ROOT: the block reason, or null to let it run. Records in
 * TREES that the call is running; `after` must follow when it ends.
 */
export function before(trees: Trees, root: string, snap: Snapshot, now: number): string | null {
	const tree = trees[root];
	if (!tree) {
		const recent = snap.dirty.filter((d) => d.mtime && now - d.mtime < RECENT_MINUTES * MINUTE_MS);
		if (recent.length > 0) {
			trees[root] = { fingerprint: snap.fingerprint, warned: true, pending: 0, since: now };
			return reason(root, `has uncommitted changes this session did not make, some under ${RECENT_MINUTES} min old:`, snap.dirty, now);
		}
		trees[root] = { fingerprint: snap.fingerprint, warned: false, pending: 1, since: now };
		return null;
	}
	if (tree.pending > 0 && now - tree.since > PENDING_MINUTES * MINUTE_MS) tree.pending = 0;
	if (!tree.warned && tree.pending === 0 && tree.fingerprint !== snap.fingerprint) {
		tree.warned = true;
		tree.fingerprint = snap.fingerprint;
		return reason(root, "changed between this session's tool calls, and not by this session:", snap.dirty, now);
	}
	if (tree.pending === 0) tree.since = now;
	tree.pending += 1;
	return null;
}

/** After a call in ROOT ended: what the tree looks like now is this session's doing. */
export function after(trees: Trees, root: string, snap: Snapshot): void {
	const tree = trees[root];
	if (!tree) return;
	tree.pending = Math.max(0, tree.pending - 1);
	tree.fingerprint = snap.fingerprint;
}

/** `before` for one tool call, from its name, input and working directory. */
export function sharedTreeBlock(
	trees: Trees,
	tool: string,
	input: Record<string, unknown>,
	cwd: string,
	now = Date.now(),
): string | null {
	const dir = callDir(tool, input, cwd);
	const root = dir && repoRoot(dir);
	const snap = root ? snapshot(root) : null;
	if (!root || !snap) return null;
	return before(trees, root, snap, now);
}

/** `after` for one tool call. True when TREES changed and should be saved. */
export function sharedTreeSettle(trees: Trees, tool: string, input: Record<string, unknown>, cwd: string): boolean {
	const dir = callDir(tool, input, cwd);
	const root = dir && repoRoot(dir);
	if (!root || !trees[root]) return false;
	const snap = snapshot(root);
	if (!snap) return false;
	after(trees, root, snap);
	return true;
}

export default function (pi: ExtensionAPI) {
	const trees: Trees = {};
	const running = new Map<string, { tool: string; input: Record<string, unknown>; cwd: string }>();

	pi.on("tool_call", (event, ctx) => {
		const input = (event.input ?? {}) as Record<string, unknown>;
		const cwd = ctx?.cwd ?? process.cwd();
		const reason = sharedTreeBlock(trees, event.toolName, input, cwd);
		if (reason) return { block: true, reason };
		const id = (event as { toolCallId?: string }).toolCallId;
		if (id) running.set(id, { tool: event.toolName, input, cwd });
	});

	pi.on("tool_result", (event) => {
		const id = (event as { toolCallId?: string }).toolCallId;
		const call = id ? running.get(id) : undefined;
		if (!id || !call) return;
		running.delete(id);
		sharedTreeSettle(trees, call.tool, call.input, call.cwd);
	});
}
