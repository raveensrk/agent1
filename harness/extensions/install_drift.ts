/**
 * install_drift: after a tool call that changes Claude Code's live settings,
 * run agent1's `install.py --check` and, on drift, tell the agent which lines
 * the next `./install.py --apply` puts back. A hand edit to a key the
 * installer owns is undone silently otherwise: on 19 Dec 2026 a /doctor run
 * turned a plugin off, and the installer's plan would have turned it back on.
 */
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

const SETTINGS = /\.claude\/settings\.json|\bclaude\s+plugin\s+(enable|disable|install|uninstall|marketplace)\b/;

/** True when the call may have changed ~/.claude/settings.json or a plugin. */
export function touchesSettings(tool: string | undefined, input: Record<string, unknown> | undefined): boolean {
	if (!input) return false;
	if (tool === "Bash") return SETTINGS.test(String(input.command ?? ""));
	if (tool === "Write" || tool === "Edit" || tool === "MultiEdit") {
		return String(input.file_path ?? "").endsWith(join(".claude", "settings.json"));
	}
	return false;
}

/** The lines of a --check plan that are not `ok`, `skip` or the header. */
export function driftLines(plan: string): string[] {
	return plan
		.split("\n")
		.filter((l) => l.trim() && !/^(ok|skip)\s/.test(l) && !l.startsWith("dry run:") && !l.startsWith("=="));
}

export function hint(lines: string[]): string {
	return [
		"install drift: the next `~/repos/agent1/install.py --apply` changes this back:",
		...lines.map((l) => `  ${l}`),
		"To keep the change, make it in agent1's source (config/claude/settings.json or install.py) and commit it;",
		"otherwise tell the user it will be undone.",
	].join("\n");
}

/** Run the installer check; null when it is missing, fails to run or shows no drift. */
export function check(repo = join(homedir(), "repos", "agent1")): string[] | null {
	const run = spawnSync(join(repo, "install.py"), ["--check"], { cwd: repo, encoding: "utf8", timeout: 8000 });
	if (run.error || run.status === 0) return null;
	const lines = driftLines(run.stdout ?? "");
	return lines.length ? lines : null;
}
