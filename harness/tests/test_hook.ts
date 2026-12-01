/**
 * check for hook.ts, the Claude Code side of the harness. Run:
 *   node --experimental-strip-types harness/tests/test_hook.ts
 *
 * Drives the CLI the way Claude does - event JSON on stdin - and checks the
 * contract: exit 2 with the reason on stderr blocks, exit 0 lets it run.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import questionGuard, { optionRow, questionBlock, STEER, trailingQuestion } from "../extensions/question_guard.ts";
import { errorBlock, freshHits, ignorePhrases, signLines, turnHits } from "../extensions/error_menu.ts";
import { editedFiles, lastReply } from "../hook.ts";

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

// question: only the ending counts, past closing markdown and the self-improvement line
assert.equal(trailingQuestion("Done.\n\n**Shall I push?**"), "**Shall I push?**");
assert.equal(trailingQuestion("Shall I push?\nOptimus Prime: add a check; harness/lint.py"), "Shall I push?");
assert.equal(trailingQuestion("Why did it fail? The path was wrong.\nFixed."), undefined);
assert.equal(trailingQuestion("Run `ls a?`."), undefined);

// question: Stop is blocked with the tool call to use, twice in a row at most, and a clean reply resets it
const ask = { session_id: "q", last_assistant_message: "Done.\nShall I push?" };
const asked = JSON.parse(run(["question"], ask, dir).stdout);
assert.equal(asked.decision, "block");
assert.match(asked.reason, /AskUserQuestion\(/, "the block must name the replacement call");
assert.notEqual(run(["question"], ask, dir).stdout, "");
assert.equal(run(["question"], ask, dir).stdout, "", "a third block in a row would loop");
assert.equal(run(["question"], { ...ask, last_assistant_message: "Pushed." }, dir).stdout, "");
assert.notEqual(run(["question"], ask, dir).stdout, "", "a clean reply resets the count");

// question: without last_assistant_message the reply comes from the transcript
const said = (text: string) => JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } });
const tool = JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: {} }] } });
assert.equal(lastReply([said("First."), said("Which one?"), tool, "not json"].join("\n")), "Which one?");
writeFileSync(log, `${said("Which one?")}\n`);
assert.equal(JSON.parse(run(["question"], { session_id: "q2", transcript_path: log }, dir).stdout).decision, "block");

// question: a sub-agent is blocked once, told to state the open decision, and reads its own transcript
const sub = { session_id: "q", hook_event_name: "SubagentStop", last_assistant_message: "Which one?" };
const subBlock = JSON.parse(run(["question"], sub, dir).stdout);
assert.match(subBlock.reason, /Open decision:/);
assert.doesNotMatch(subBlock.reason, /AskUserQuestion/, "a sub-agent has no question tool");
assert.equal(run(["question"], { ...sub, stop_hook_active: true }, dir).stdout, "");
const parent = join(dir, "parent.jsonl");
writeFileSync(parent, `${said("Done.")}\n`);
const fromFile = { session_id: "q", hook_event_name: "SubagentStop", transcript_path: parent, agent_transcript_path: log };
assert.equal(JSON.parse(run(["question"], fromFile, dir).stdout).decision, "block");

// question: pi is steered to its own tool, and a select row carries the description
assert.match(questionBlock("Which one?", STEER.pi) ?? "", /ask_question\(/);
assert.equal(optionRow({ label: "Yes", description: "push now" }), "Yes - push now");
assert.equal(optionRow({ label: "No" }), "No");

// question: the pi side, driven through a stand-in for pi's extension API
let askTool: any;
let settle: any;
questionGuard({ registerTool: (tool: any) => (askTool = tool), on: (_name: string, handler: any) => (settle = handler) } as never);
const ui = (pick?: string, typed?: string) => ({ hasUI: true, ui: { select: async () => pick, input: async () => typed } });
const answer = async (ctx: unknown) =>
	(await askTool.execute("id", { question: "Push?", options: [{ label: "Yes", description: "now" }, { label: "No" }] }, null, null, ctx)).content[0].text;
assert.equal(await answer(ui("Yes - now")), "User picked: Yes");
assert.equal(await answer(ui("Type something else", " later ")), "User wrote: later");
assert.match(await answer(ui()), /dismissed/);
assert.match(await answer({ hasUI: false }), /No user to ask/);
const ended = (text: string, outcome = "completed") => ({
	outcome,
	entries: [],
	context: { canContinue: true, contextMessages: [{ role: "assistant", content: [{ type: "text", text }] }] },
});
const held = settle(ended("Done.\nShall I push?"), { hasUI: true });
assert.equal(held.continue, true);
assert.match(held.entries[0].content, /ask_question\(/);
assert.equal(settle(ended("Pushed."), { hasUI: true }), undefined);
assert.equal(settle(ended("Shall I push?"), { hasUI: false }), undefined, "print mode has no one to ask");
assert.equal(settle(ended("Shall I push?", "aborted"), { hasUI: true }), undefined);

// rules: the SessionStart context carries docs/rules/README.md
const rules = JSON.parse(run(["rules"], {}).stdout);
assert.match(rules.hookSpecificOutput.additionalContext, /docs\/rules\/README\.md/);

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

// errors: seen keys and ignore phrases drop a hit; the block names the menu call and the ignore command
assert.deepEqual(ignorePhrases("# note\n\nNot Found \n"), ["not found"]);
assert.deepEqual(freshHits(hits, [hits[1].key], []).map((hit) => hit.tool), ["Bash"]);
assert.deepEqual(freshHits(hits, [], ["not found"]).map((hit) => hit.tool), ["Read"]);
const menu = errorBlock(hits, "IGNORE");
assert.match(menu, /AskUserQuestion\(/);
assert.match(menu, /Fix now.*Add a task.*Ignore always.*Skip/s);
assert.match(menu, /IGNORE "</);

// errors: Stop is blocked once per error per session, never on a stop that follows a block
const runErrors = (event: unknown, attended: string) =>
	spawnSync("node", ["--experimental-strip-types", "--no-warnings", HOOK, "errors"], {
		input: JSON.stringify(event),
		encoding: "utf8",
		env: { ...process.env, HOME: dir, CLAUDE_CODE_SESSION_ATTENDED: attended },
	});
const errLog = join(dir, "errors.jsonl");
writeFileSync(errLog, `${turn}\n`);
const stopped = { session_id: "e1", transcript_path: errLog, cwd: dir };
assert.equal(runErrors({ ...stopped, stop_hook_active: true }, "1").stdout, "");
const offered = JSON.parse(runErrors(stopped, "1").stdout);
assert.equal(offered.decision, "block");
assert.match(offered.reason, /HTTP 404/);
assert.equal(runErrors(stopped, "1").stdout, "", "an error is offered once per session");

// errors: an unattended run is never held; its hits go to the log
assert.equal(runErrors({ ...stopped, session_id: "e2" }, "0").stdout, "");
const logged = readFileSync(join(dir, ".local/state/agent1/errors.log"), "utf8").trim().split("\n").map((row) => JSON.parse(row));
assert.deepEqual(logged.map((row) => [row.session, row.tool]), [["e2", "Bash"], ["e2", "Read"]]);

// errors: an ignored phrase is dropped for good; error-ignore adds it once and lists the file
assert.equal(run(["error-ignore"], {}, dir).status, 1);
run(["error-ignore", "Not Found"], {}, dir);
assert.match(run(["error-ignore", "not found"], {}, dir).stdout, /error_ignore\.txt:\nNot Found\n$/, "a phrase is stored once");
run(["error-ignore", "does not exist"], {}, dir);
assert.equal(runErrors({ ...stopped, session_id: "e3" }, "1").stdout, "");

rmSync(dir, { recursive: true, force: true });
console.log("ok - hook");
