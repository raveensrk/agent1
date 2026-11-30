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
import breakReminder, { type BreakState, breakEnds, isSkip, onActivity, onPrompt, skip, statusText } from "../extensions/break_reminder.ts";
import questionGuard, { optionRow, questionBlock, questionGapBlock, QUESTION_GAP_MS, STEER, trailingQuestion } from "../extensions/question_guard.ts";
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

// question gap: a second question inside QUESTION_GAP_MS is refused, and the gap restarts at the answer
assert.equal(questionGapBlock(undefined, 0), undefined);
assert.match(questionGapBlock(0, 60_000) ?? "", /one question per 5 min, and the last was 60 s ago[^]*again in 240 s/);
assert.equal(questionGapBlock(0, QUESTION_GAP_MS), undefined);
assert.equal(questionGapBlock(60_000, 0), undefined, "a clock set back must not lock the tool");
const gapEvent = { session_id: "gap", tool_name: "AskUserQuestion", tool_input: {} };
const gapState = join(dir, ".local/state/agent1/sessions/gap.json");
const setAsked = (asked: number) => writeFileSync(gapState, JSON.stringify({ ...JSON.parse(readFileSync(gapState, "utf8")), asked }));
assert.equal(run(["guard"], gapEvent, dir).status, 0, "the first question is asked");
const early = run(["guard"], gapEvent, dir);
assert.equal(early.status, 2);
assert.match(early.stderr, /one question per 5 min/);
setAsked(Date.now() - QUESTION_GAP_MS);
assert.equal(run(["guard"], gapEvent, dir).status, 0, "the gap is over");
setAsked(Date.now() - QUESTION_GAP_MS);
run(["nudge"], { ...gapEvent, hook_event_name: "PostToolUse" }, dir);
assert.equal(run(["guard"], gapEvent, dir).status, 2, "the answer restarts the gap");
assert.equal(run(["guard"], { tool_name: "AskUserQuestion" }, dir).status, 0, "no session, no state to hold the gap");

// question: pi is steered to its own tool, and a select row carries the description
assert.match(questionBlock("Which one?", STEER.pi) ?? "", /ask_question\(/);
assert.equal(optionRow({ label: "Yes", description: "push now" }), "Yes - push now");
assert.equal(optionRow({ label: "No" }), "No");

// question: the pi side, driven through a stand-in for pi's extension API
let askTool: any;
let settle: any;
let clock = 0;
questionGuard({ registerTool: (tool: any) => (askTool = tool), on: (_name: string, handler: any) => (settle = handler) } as never, () => clock);
const ui = (pick?: string, typed?: string) => ({ hasUI: true, ui: { select: async () => pick, input: async () => typed } });
const answer = async (ctx: unknown) =>
	(await askTool.execute("id", { question: "Push?", options: [{ label: "Yes", description: "now" }, { label: "No" }] }, null, null, ctx)).content[0].text;
assert.equal(await answer(ui("Yes - now")), "User picked: Yes");
assert.match(await answer(ui("Yes - now")), /one question per 5 min/, "pi holds the same gap");
clock += QUESTION_GAP_MS;
assert.equal(await answer(ui("Type something else", " later ")), "User wrote: later");
clock += QUESTION_GAP_MS;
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

// break: 15 min of work, then a prompt is held until 15 min have passed without one
const MIN = 60_000;
const day = new Date(2026, 10, 30, 9, 0).getTime();
const at = (min: number) => day + min * MIN;
const desk: BreakState = { skips: [] };
assert.equal(onPrompt(desk, at(0)), undefined, "the first prompt starts the work clock");
assert.equal(onPrompt(desk, at(14)), undefined);
assert.equal(onActivity(desk, at(14.5)), undefined, "no line before the time is up");
assert.match(onActivity(desk, at(15)) ?? "", /Break time: 15 min of work are up\. Prompts wait until 09:29 \(14 min\)/);
assert.equal(onActivity(desk, at(16)), undefined, "the line is printed once per work stretch");
assert.match(onPrompt(desk, at(20)) ?? "", /open again at 09:29, in 9 min[^]*break skip/);
assert.equal(desk.lastPrompt, at(14), "a held prompt is not counted");
assert.equal(breakEnds(desk, at(29)), undefined);
assert.equal(onPrompt(desk, at(29)), undefined, "15 min without a prompt is the break");
assert.equal(desk.workStart, at(29), "and the work clock starts again");
assert.match(statusText(desk, at(30)), /working since 09:29, break due at 09:44; 0 skipped today/);

// break: time away counts whenever it was taken, and a clock set back holds nothing
const away: BreakState = { skips: [] };
onPrompt(away, at(0));
onPrompt(away, at(2));
assert.equal(onPrompt(away, at(17)), undefined, "away since minute 2");
assert.equal(away.workStart, at(17));
assert.equal(breakEnds({ skips: [], workStart: at(20), lastPrompt: at(40) }, at(39)), undefined);

// break: a skip lifts the wait once, starts a new stretch and is counted per day
const hurry: BreakState = { skips: [at(-24 * 60)] };
onPrompt(hurry, at(0));
onPrompt(hurry, at(14));
assert.match(skip(hurry, at(10)), /nothing to skip/);
assert.match(skip(hurry, at(16)), /skipped and logged: 1 today\. The next break is due at 09:31/);
assert.equal(onPrompt(hurry, at(17)), undefined);
assert.match(onPrompt(hurry, at(31.5)) ?? "", /On a break/);
assert.ok(isSkip(" /Break  skip ") && isSkip("break skip") && !isSkip("break skip please"));

// break: the hook holds a prompt with decision block, prints the line once, and takes the skip
const breakFile = join(dir, ".local/state/agent1/break.json");
const prompt = (text: string) => run(["break"], { hook_event_name: "UserPromptSubmit", prompt: text }, dir).stdout;
assert.equal(prompt("hello"), "", "the first prompt goes through");
const worked = (start: number, last: number) =>
	writeFileSync(breakFile, JSON.stringify({ skips: [], workStart: Date.now() - start * MIN, lastPrompt: Date.now() - last * MIN }));
worked(16, 1);
assert.match(JSON.parse(run(["nudge"], { session_id: "b", hook_event_name: "PostToolUse", tool_name: "Read" }, dir).stdout).systemMessage, /Break time/);
assert.equal(run(["break"], { hook_event_name: "Stop" }, dir).stdout, "", "the line was already printed");
const heldPrompt = JSON.parse(prompt("carry on"));
assert.equal(heldPrompt.decision, "block");
assert.match(heldPrompt.reason, /in 14 min/);
assert.match(run(["break", "status"], {}, dir).stdout, /on a break until/);
assert.match(JSON.parse(prompt("break skip")).reason, /skipped and logged: 1 today/);
assert.equal(prompt("carry on"), "", "the skip opened prompts");
worked(16, 1);
assert.match(JSON.parse(run(["break"], { hook_event_name: "Stop" }, dir).stdout).systemMessage, /Break time/);
assert.match(run(["break", "skip"], {}, dir).stdout, /skipped and logged/);
assert.equal(run(["break", "nap"], {}, dir).status, 1);

// break: the pi side holds typed input only, and /break skip opens it
const piHooks: Record<string, any> = {};
let breakCommand: any;
let piNow = at(0);
const piFile = join(dir, "pi_break.json");
breakReminder(
	{ on: (name: string, handler: any) => (piHooks[name] = handler), registerCommand: (_name: string, command: any) => (breakCommand = command) } as never,
	() => piNow,
	piFile,
);
const notes: string[] = [];
const desktop = { hasUI: true, ui: { notify: (text: string) => notes.push(text) } };
const typed = { text: "go", source: "interactive" };
assert.equal(piHooks.input(typed, desktop), undefined);
piNow = at(14);
assert.equal(piHooks.input(typed, desktop), undefined);
piNow = at(16);
piHooks.tool_result({}, desktop);
assert.match(notes.at(-1) ?? "", /Break time[^]*\/break skip/);
assert.deepEqual(piHooks.input(typed, desktop), { action: "handled" });
assert.match(notes.at(-1) ?? "", /run \/break skip/);
assert.equal(piHooks.input(typed, { hasUI: false }), undefined, "print mode has no one at the desk");
assert.equal(piHooks.input({ ...typed, source: "extension" }, desktop), undefined);
await breakCommand.handler("skip", desktop);
assert.match(notes.at(-1) ?? "", /skipped and logged/);
assert.equal(piHooks.input(typed, desktop), undefined);
await breakCommand.handler("", desktop);
assert.match(notes.at(-1) ?? "", /^break: working since/);

// rules: the SessionStart context carries docs/rules/README.md
const rules = JSON.parse(run(["rules"], {}).stdout);
assert.match(rules.hookSpecificOutput.additionalContext, /docs\/rules\/README\.md/);

rmSync(dir, { recursive: true, force: true });
console.log("ok - hook");
