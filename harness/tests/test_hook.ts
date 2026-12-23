/**
 * check for hook.ts, the Claude Code side of the harness. Run:
 *   node --experimental-strip-types harness/tests/test_hook.ts
 *
 * Drives the CLI the way Claude does - event JSON on stdin - and checks the
 * contract: exit 2 with the reason on stderr blocks, exit 0 lets it run.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { freshHits, hitList, signLines, turnHits } from "../extensions/error_scan.ts";
import { editedFiles } from "../hook.ts";

const HOOK = join(dirname(fileURLToPath(import.meta.url)), "..", "hook.ts");

function run(args: string[], event: unknown, home?: string) {
	return spawnSync("node", ["--experimental-strip-types", "--no-warnings", HOOK, ...args], {
		input: JSON.stringify(event),
		encoding: "utf8",
		env: home ? { ...process.env, HOME: home } : process.env,
	});
}

// help: -h is the header's first line plus the usage; `help` is the whole header
assert.match(run(["-h"], {}).stdout, /^hook: agent1's harness for Claude Code.*\nusage: hook\.ts/);
const help = run(["help"], {});
assert.equal(help.status, 0);
assert.match(help.stdout, /^Exit: 0 allow/m);

// guard: the pi command_guard rules, refused with the replacement command
const grep = run(["guard"], { tool_name: "Bash", tool_input: { command: "grep -rn foo ~/repos" } });
assert.equal(grep.status, 2);
assert.match(grep.stderr, /rg -n/);
assert.equal(run(["guard"], { tool_name: "Bash", tool_input: { command: "rg -n foo ~/repos" } }).status, 0);

// guard: a mail connector may draft and read, never send
for (const name of ["send_message", "reply", "forward"])
	assert.equal(run(["guard"], { tool_name: `mcp__claude_ai_Gmail__${name}`, tool_input: {} }).status, 2);
for (const name of ["create_draft", "search_threads", "get_message"])
	assert.equal(run(["guard"], { tool_name: `mcp__claude_ai_Gmail__${name}`, tool_input: {} }).status, 0);

// guard: the pi edit_guard rule, mapped from Claude's Edit input
const dir = mkdtempSync(join(tmpdir(), "hook-test-"));
const file = join(dir, "a.txt");
writeFileSync(file, "one\ntwo\ntwo\n");
const edit = (old: string, all = false) =>
	run(["guard"], { tool_name: "Edit", tool_input: { file_path: file, old_string: old, new_string: "x", replace_all: all } });
assert.equal(edit("one").status, 0);
assert.equal(edit("two").status, 2, "two occurrences are refused");
assert.equal(edit("two", true).status, 0, "replace_all wants every occurrence");
assert.equal(edit("missing").status, 2);

// transcript: only Edit, Write and NotebookEdit paths, once each
const transcript = [
	{ type: "assistant", message: { content: [{ type: "tool_use", name: "Write", input: { file_path: "/a" } }] } },
	{ type: "assistant", message: { content: [{ type: "tool_use", name: "Edit", input: { file_path: "/a" } }] } },
	{ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: "/b" } }] } },
	{ type: "assistant", message: { content: [{ type: "tool_use", name: "NotebookEdit", input: { notebook_path: "/c" } }] } },
].map((line) => JSON.stringify(line)).join("\n");
assert.deepEqual(editedFiles(`${transcript}\nnot json`), ["/a", "/c"]);

// nudge: one systemMessage on the second failure in a row, none after
const event = { session_id: "t", hook_event_name: "PostToolUseFailure", tool_name: "Bash" };
const outs = [1, 2, 3].map(() => run(["nudge"], event, dir).stdout);
assert.deepEqual(outs.map((out) => out.includes("systemMessage")), [false, true, false]);
run(["nudge"], { ...event, hook_event_name: "PostToolUse" }, dir);
assert.equal(run(["nudge"], event, dir).stdout, "", "a success resets the streak");

// lint: a failed check blocks Stop once, as lint.py's own line; the rerun is quiet.
// HOME is the temp dir, so hook.ts runs this stub in place of ~/repos/agent1/harness/lint.py.
const stub = join(dir, "repos", "agent1", "harness");
mkdirSync(stub, { recursive: true });
const failure = { check: "broken", root: "/r", error: "exit 1: boom" };
writeFileSync(join(stub, "lint.py"), `print(${JSON.stringify(JSON.stringify({ findings: [], failures: [failure] }))})\n`);
const log = join(dir, "transcript.jsonl");
writeFileSync(log, `${JSON.stringify({ message: { content: [{ type: "tool_use", name: "Write", input: { file_path: file } }] } })}\n`);
const stop = { session_id: "lint", transcript_path: log, cwd: dir };
const blocked = run(["lint"], stop, dir).stdout;
assert.match(blocked, /lint: check broken failed in \/r: exit 1: boom/, "a failed check must reach the agent");
assert.equal(JSON.parse(blocked).decision, "block");
assert.equal(run(["lint"], stop, dir).stdout, "", "a failure already reported must not block again");

// lint: lint.py itself crashing is a failure too, never a clean run
writeFileSync(join(stub, "lint.py"), `import sys\nsys.exit("Traceback (most recent call last):\\nKeyError: 'x'")\n`);
const crash = { ...stop, session_id: "crash" };
const crashed = run(["lint"], crash, dir).stdout;
assert.ok(crashed.includes(`lint: check lint.py failed in ${dir}: exit 1: KeyError: 'x'`), crashed);
assert.equal(run(["lint"], crash, dir).stdout, "", "a crash already reported must not block again");

// rules: the SessionStart context carries docs/rules/README.md
const rules = JSON.parse(run(["rules"], {}).stdout);
assert.match(rules.hookSpecificOutput.additionalContext, /docs\/rules\/README\.md/);

// voice: a prompt with the user's own sentences gets the reminder; a letter or a command gets nothing
// The switch is read from HOME, so the user's own setting never decides this test.
const voiceHome = mkdtempSync(join(tmpdir(), "hook-voice-"));
const style = { prompt: "I want to add an experimental rule." };
const voiced = JSON.parse(run(["voice"], style, voiceHome).stdout);
assert.equal(voiced.hookSpecificOutput.hookEventName, "UserPromptSubmit");
assert.match(voiced.hookSpecificOutput.additionalContext, /^Talk like me:/);
for (const prompt of ["D", "yes do it", "/telegraph off please now", "! git status --short now", ""]) {
	assert.equal(run(["voice"], { prompt }).stdout, "", `no reminder for: ${prompt}`);
}
// telegraph on replaces that reminder; off brings it back
for (const [word, want] of [["on", /^Telegraph voice is on/], ["off", /^Talk like me:/]] as const) {
	assert.match(run(["telegraph", word], {}, voiceHome).stdout, new RegExp(`^telegraph rule: ${word} `));
	assert.match(JSON.parse(run(["voice"], style, voiceHome).stdout).hookSpecificOutput.additionalContext, want);
}
rmSync(voiceHome, { recursive: true });

// question-judge: opt-in, off by default; while off every judge command lets the question through
{
	const failing = "## ❓ Which one?\n\nA.  **Yes**\n\nB.  **No**\n";
	const offRun = (args: string[], input: string, env: Record<string, string> = {}) =>
		spawnSync("node", ["--experimental-strip-types", "--no-warnings", HOOK, ...args], { input, encoding: "utf8", env: { ...process.env, HOME: dir, ...env } });
	assert.match(offRun(["question-judge", "status"], "").stdout, /^question judge: off - /, "off by default");
	assert.equal(offRun(["judge-gate", "off"], failing).stdout, "show\n", "gate shows while off");
	assert.match(offRun(["judge-draft"], failing, { CLAUDE_CODE_SESSION_ID: "off" }).stdout, /^question judge off: print/);
	assert.equal(run(["judge"], { session_id: "off", last_assistant_message: failing }, dir).stdout, "", "Stop hook silent while off");
	assert.doesNotMatch(offRun(["rules"], "").stdout, /Question judge rules/, "rule left out while off");
	assert.equal(offRun(["question-judge", "maybe"], "").status, 1, "a bad word is refused");
	assert.match(offRun(["question-judge", "on"], "").stdout, /^question judge: on - rule found/);
	assert.match(JSON.parse(offRun(["rules"], "").stdout).hookSpecificOutput.additionalContext, /Question judge rules[\s\S]*judge-draft/, "rule loads while on");
}
// judge-draft: a draft is judged before it is printed; the one let through is not judged again
const draftRun = (input: string) =>
	spawnSync("node", ["--experimental-strip-types", "--no-warnings", HOOK, "judge-draft"], {
		input,
		encoding: "utf8",
		env: { ...process.env, HOME: dir, CLAUDE_CODE_SESSION_ID: "draft" },
	});
const bare = "## ❓ Which one?\n\nA.  **Yes**\n\nB.  **No**\n"; // no context: fails on format, before Jev
for (const turn of [1, 2]) {
	const sent = draftRun(bare);
	assert.equal(sent.status, 0);
	assert.match(sent.stdout, /No context[\s\S]*run judge-draft on it again/, `draft ${turn} goes back`);
}
assert.match(draftRun(bare).stdout, /^⚠️ judge: format, context\nPrint that line above/, "the third draft is let through with its note");
const printed = { session_id: "draft", last_assistant_message: `⚠️ judge: format, context\n\n${bare}` };
assert.equal(run(["judge"], printed, dir).stdout, "", "a cleared question is not judged again");
const other = { session_id: "draft", last_assistant_message: bare.replace("one", "two") };
assert.equal(JSON.parse(run(["judge"], other, dir).stdout).decision, "block", "any other question still is");
// judge-gate: the painter's gate judges before the user sees it; judge reuses that verdict
const gateRun = (session: string, input: string) =>
	spawnSync("node", ["--experimental-strip-types", "--no-warnings", HOOK, "judge-gate", session], { input, encoding: "utf8", env: { ...process.env, HOME: dir } });
assert.equal(gateRun("gate", bare).stdout, "block\n", "the gate holds a failing question back");
const reused = JSON.parse(run(["judge"], { session_id: "gate", last_assistant_message: bare }, dir).stdout);
assert.match(reused.reason, /No context/, "judge sends back with the gate's reason");
assert.equal(gateRun("draft", printed.last_assistant_message).stdout, "show\n", "a cleared question passes the gate");
assert.equal(gateRun("gate", "no question").stdout, "show\n", "a reply with no question passes");
assert.equal(gateRun("", bare).status, 1, "the gate needs a session");
const none = draftRun("no question here");
assert.equal(none.status, 1);
assert.match(none.stderr, /^hook\.ts: judge-draft found no question/);

// errors: a sign is a short message line, not any line that mentions an error
assert.deepEqual(signLines("ok\ngh: Not Found (HTTP 404)\nfatal: not a git repository\nconst error = 1;"), [
	"gh: Not Found (HTTP 404)",
	"fatal: not a git repository",
]);
assert.deepEqual(signLines(`fatal: ${"x".repeat(400)}`), [], "a very long line is data");

// errors: only this turn's results count; a failed call, a sign in exit-0 output, never a file's own text
const use = (id: string, name: string, input: unknown) =>
	JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const got = (id: string, content: string, is_error = false) =>
	JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] } });
const prompt = (text: string) => JSON.stringify({ type: "user", message: { content: text } });
const meta = JSON.stringify({ type: "user", isMeta: true, message: { content: [{ type: "text", text: "skill text" }] } });
const turn = [
	prompt("first"),
	use("a", "Bash", { command: "old" }),
	got("a", "fatal: from the turn before"),
	prompt("second"),
	use("b", "Bash", { command: "gh api repos/x/pages" }),
	got("b", "gh: Not Found (HTTP 404)"),
	meta,
	use("c", "Read", { file_path: "/x.ts" }),
	got("c", "fatal: quoted from a file"),
	use("d", "Read", { file_path: "/missing" }),
	got("d", "File does not exist.", true),
	use("e", "Bash", { command: "rm x" }),
	got("e", "The user doesn't want to proceed with this tool use.", true),
	use("f", "Bash", { command: "gh api repos/y/pages" }),
	got("f", "gh: Not Found (HTTP 404)"),
	"not json",
].join("\n");
const hits = turnHits(turn);
assert.deepEqual(hits.map((hit) => [hit.tool, hit.lines[0]]), [
	["Bash", "gh: Not Found (HTTP 404)"],
	["Read", "File does not exist."],
]);
assert.equal(hits[0].call, "gh api repos/x/pages", "the same error twice is one hit, at its first call");

// errors: a server that did not connect and a hook that failed are hits in any turn, once each
const attach = (attachment: unknown) => JSON.stringify({ type: "attachment", attachment });
const startup = [
	attach({ type: "deferred_tools_delta", failedMcpServers: [{ name: "cua", errorCode: "ENOENT", error: "ENOENT: no such file, posix_spawn '/x/cua'" }] }),
	attach({ type: "hook_non_blocking_error", hookName: "SessionStart:startup", hookEvent: "SessionStart", stderr: "Failed with non-blocking status code: boom", exitCode: 1, command: "boot.sh" }),
	attach({ type: "hook_success", hookName: "SessionStart:startup", stderr: "", exitCode: 0, command: "fine.sh" }),
	attach({ type: "deferred_tools_delta", failedMcpServers: [{ name: "cua", errorCode: "ENOENT", error: "ENOENT again" }] }),
	prompt("first"),
	prompt("second"),
].join("\n");
assert.deepEqual(turnHits(startup).map((hit) => [hit.tool, hit.call, hit.lines[0]]), [
	["MCP server", "cua failed to connect", "ENOENT: no such file, posix_spawn '/x/cua'"],
	["SessionStart:startup hook", "boot.sh", "Failed with non-blocking status code: boom"],
]);
assert.deepEqual(turnHits(`${startup}\n${turn}`).map((hit) => hit.tool), ["MCP server", "SessionStart:startup hook", "Bash", "Read"]);

// errors: a guard's refusal is not a hit; the whole session keeps a hit from an earlier prompt
const refused = [prompt("go"), use("g", "Bash", { command: "pytest" }), got("g", "PreToolUse:Bash hook error: [command hook 2]: Blocked: no timeout", true)].join("\n");
assert.deepEqual(turnHits(refused), []);
assert.deepEqual(turnHits(turn, true).map((hit) => hit.lines[0]), ["fatal: from the turn before", "gh: Not Found (HTTP 404)", "File does not exist."]);

// errors: seen keys drop a hit; the list numbers each hit under its call, and says how many it left out
assert.deepEqual(freshHits(hits, [hits[1].key]).map((hit) => hit.tool), ["Bash"]);
assert.equal(hitList(hits), '1. Bash: gh api repos/x/pages\n     gh: Not Found (HTTP 404)\n2. Read: {"file_path":"/missing"}\n     File does not exist.\n');
const many = Array.from({ length: 41 }, (_, i) => ({ key: String(i), tool: "Bash", call: "c", lines: ["l"] }));
assert.match(hitList(many), /\n40\. Bash: c\n     l\n\(1 more not shown\)\n$/);

// errors: Stop is never held; a new hit is logged once per session, and the transcript's path is kept
const errLog = join(dir, "errors.jsonl");
writeFileSync(errLog, `${turn}\n`);
const stopped = { session_id: "e1", transcript_path: errLog, cwd: dir };
const first = run(["errors"], stopped, dir);
assert.equal(first.status, 0);
assert.equal(first.stdout, "", "a stop is never held");
assert.equal(run(["errors"], { ...stopped, stop_hook_active: true }, dir).stdout, "");
const logged = () => readFileSync(join(dir, ".local/state/agent1/errors.log"), "utf8").trim().split("\n").map((row) => JSON.parse(row));
assert.deepEqual(logged().map((row) => [row.session, row.tool]), [["e1", "Bash"], ["e1", "Read"]], "a hit is logged once per session");
const sessions = join(dir, ".local/state/agent1/sessions");
assert.equal(JSON.parse(readFileSync(join(sessions, "e1.errors.json"), "utf8")).transcript, errLog);

// errors: a session file from before, a bare list of keys, still drops what it names
writeFileSync(join(sessions, "e2.errors.json"), JSON.stringify([hits[0].key]));
run(["errors"], { ...stopped, session_id: "e2" }, dir);
assert.deepEqual(logged().filter((row) => row.session === "e2").map((row) => row.tool), ["Read"]);

// error-list: the whole session, scanned now; the id is the argument, else the environment's
const list = (args: string[], id = "") =>
	spawnSync("node", ["--experimental-strip-types", "--no-warnings", HOOK, "error-list", ...args], {
		encoding: "utf8",
		env: { ...process.env, HOME: dir, CLAUDE_CODE_SESSION_ID: id },
	});
assert.match(list(["e1"]).stdout, /^3 recorded\n1\. Bash: old\n     fatal: from the turn before\n2\. Bash: gh api repos\/x\/pages\n/);
assert.equal(list([], "e1").stdout, list(["e1"]).stdout);
assert.equal(list(["nobody"]).stdout, "0 recorded\n");
const noId = list([]);
assert.equal(noId.status, 1);
assert.equal(noId.stderr, "hook.ts: error-list needs a session id\n");

// install-drift: said once per session, and again only when the list changes
const agentRepo = join(dir, "repos/agent1");
mkdirSync(agentRepo, { recursive: true });
const plan = (line: string, status = 1) =>
	writeFileSync(join(agentRepo, "install.py"), `#!/bin/sh\necho '${line}'\nexit ${status}\n`, { mode: 0o755 });
const settingsRead = { session_id: "d1", tool_name: "Bash", tool_input: { command: "cat ~/.claude/settings.json" } };
const said = (event: object = settingsRead) => run(["install-drift"], event, dir).stdout;
plan("run       demo one");
assert.match(said(), /demo one/);
assert.equal(said(), "", "the same list is not repeated");
assert.match(said({ ...settingsRead, session_id: "d2" }), /demo one/, "another session hears it");
plan("run       demo two");
assert.match(said(), /demo two/, "a changed list is said");
plan("ok        a", 0);
assert.equal(said(), "");
plan("run       demo two");
assert.match(said(), /demo two/, "drift that went away and came back is said");

// guard codex: the command guard alone, with no shared tree state
const greps = { session_id: "c1", cwd: dir, tool_name: "Bash", tool_input: { command: "grep -rn x ~/repos" } };
const codexRefused = run(["guard", "codex"], greps, dir);
assert.equal(codexRefused.status, 2);
assert.match(codexRefused.stderr, /recursive grep/);
assert.equal(run(["guard", "codex"], { ...greps, tool_input: { command: "ls" } }, dir).status, 0);
assert.equal(existsSync(join(sessions, "c1.json")), false);

rmSync(dir, { recursive: true, force: true });
console.log("ok - hook");
