/**
 * machine map: pi's half of the SessionStart hook that Claude Code and Codex
 * run. Appends the output of `scripts/ignite.sh --map` (every git repo under
 * ~/repos and ~/dot, and every ~/icloud folder with a purpose.txt, each with
 * its purpose.txt) to the system prompt, so a session knows where every repo
 * is and what it is for. Computed once per session, at session_start, since
 * the scan takes about 2 s; /ignite prints a fresh copy on request.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

const IGNITE = join(homedir(), "repos/agent1/scripts/ignite.sh");

export function machineMap(): string {
	try {
		return execFileSync("bash", [IGNITE, "--map"], { encoding: "utf8", timeout: 10_000 }).trim();
	} catch {
		return "";
	}
}

export default function (pi: ExtensionAPI) {
	let map = "";
	pi.on("session_start", () => {
		map = machineMap();
	});
	pi.on("before_agent_start", (event) => {
		if (!map) return;
		return { systemPrompt: `${event.systemPrompt}\n\n${map}` };
	});
}
