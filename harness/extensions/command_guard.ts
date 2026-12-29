/**
 * command guard: refuse the command shapes that hang before they run.
 *
 * Shapes measured on this machine, among them:
 *
 * - recursive grep. One `grep -rn` over ~/repos spent 111s of a 137s session
 *   (17 GB, 169,203 files) and had to be aborted; `rg -l` answered in 2.6s.
 * - curl or wget with no maximum time. ~/.bash_history holds 9 `curl ... | sh`
 *   installs with no `--max-time`, and a dead host blocks one of those forever.
 *
 * Blocking with the replacement command is the point: the next attempt must be
 * the right one. A guard that only says no sends it down the same dead end.
 *
 * What it reads is the command, minus the parts the shell never runs: quoted
 * spans and heredoc bodies are data. A measured false positive blocked a call
 * whose only offence was a runner keyword inside a quoted echo, and another
 * inside a heredoc body, so both are dropped before the patterns match.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const GREP_NAMES = new Set(["grep", "egrep", "fgrep", "rgrep", "ggrep"]);
const FETCHERS = new Set(["curl", "wget"]);
const TIMEOUT_FLAG = /(^|\s)--(max-time|connect-timeout|timeout)(=\S+)?(\s|$)|(^|\s)-m(\s|$|\d)/;

// A test suite run with no shell bound. Measured 2026-10-03: one
// batch test run hung on a daemon waiting
// for a keypress, burned the full 300s tool timeout, and cost another 194s when
// it was aborted - the same suite finishes in 5s when it is healthy.
const RUNNERS = [
	/\bpytest\b/,
	/\bcargo\s+test\b/,
	/\bswift\s+test\b/,
	/\bgo\s+test\b/,
	/\bnpm\s+(run\s+)?test\b/,
	/\byarn\s+test\b/,
];
const SHELL_BOUND = /(^|[\s({;&|])timeout\s+\d+/;

/**
 * COMMAND with heredoc bodies removed: a body is data, not something the shell
 * runs. An unterminated heredoc swallows the rest of the command, which can
 * hide a hit - the right side to err on, since a guard that invents a block
 * costs a real call.
 */
function stripHeredocs(command: string): string {
	const kept: string[] = [];
	let terminator: string | null = null;
	for (const line of command.split("\n")) {
		if (terminator) {
			if (line.trim() === terminator) terminator = null;
			continue;
		}
		kept.push(line);
		const opener = line.match(
			/<<-?[ \t]*(?:'([A-Za-z_][A-Za-z0-9_]*)'|"([A-Za-z_][A-Za-z0-9_]*)"|([A-Za-z_][A-Za-z0-9_]*))/,
		);
		if (opener) terminator = opener[1] ?? opener[2] ?? opener[3] ?? null;
	}
	return kept.join("\n");
}

/**
 * The part of COMMAND that would actually run. Quoted spans and heredoc bodies
 * are dropped, which is what the two measured false positives needed: a runner
 * keyword in a quoted echo, and one in a heredoc body, both blocked real work.
 */
export function executableText(command: string): string {
	return stripHeredocs(command)
		.replace(/'[^']*'/g, "''")
		.replace(/"[^"]*"/g, '""');
}

/**
 * True when COMMAND runs `sed -i` with no backup suffix, as GNU sed takes it.
 * BSD sed reads the next word as the suffix, so the script or a flag is eaten
 * and the file is not edited. `-i ''` and `-i .bak` are right.
 */
export function sedInPlaceNoSuffix(command: string): boolean {
	const text = stripHeredocs(command);
	// Quoted text that only mentions sed is data: the command word must run.
	if (!/(?:^|[\s;|&(/])sed\s/.test(executableText(command))) return false;
	const script = String.raw`(?:-[A-Za-z]|['"]?(?:s([^\w\s])|\d|\$|/))`;
	return new RegExp(String.raw`(?:^|[\n;|&(]|\bdo\s|\bthen\s)\s*(?:sudo\s+)?(?:/usr/bin/)?sed\s+(?:-[A-Za-hj-z]+\s+)*-[A-Za-hj-z]*i\s+${script}`).test(text);
}

/**
 * The `python3 -m http.server` call in COMMAND, or null. Its fixed port may
 * belong to another app, and its error then sits in a log. Port 0 passes: the
 * system picks a free one. A heredoc is data unless it writes a script, one
 * that starts with a shebang: the call that opened the wrong app was in one.
 */
export function fixedPortServer(command: string): string | null {
	const scripts = [...command.matchAll(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n(#![\s\S]*?)\n\s*\2(?=\n|$)/g)].map((found) => found[3]);
	for (const text of [command, ...scripts]) {
		for (const raw of wordsOf(text)) {
			const words = raw.map((word) => word.replace(/^[({]+/, "")).filter(Boolean);
			const at = words.findIndex((word, i) => word === "-m" && words[i + 1] === "http.server");
			if (at < 1 || !/^(?:\S*\/)?python[\d.]*$/.test(words[at - 1])) continue;
			const leads = words.slice(0, at - 1);
			if (!leads.every((word) => LEADS.has(word) || /^(?:nohup|env|exec|timeout|\d+[smh]?|-\w+|[A-Za-z_]\w*=.*)$/.test(word))) continue;
			const args = words.slice(at + 2);
			if (!args.some((word) => word === "0" || word === "-h" || word === "--help")) return "python3 -m http.server";
		}
	}
	return null;
}

/** The test runner in COMMAND with no shell bound, or null. */
function unboundedRunner(command: string): string | null {
	const text = executableText(command);
	if (SHELL_BOUND.test(text)) return null;
	for (const runner of RUNNERS) {
		const found = text.match(runner);
		if (found) return found[0];
	}
	return null;
}

// ~/tmp itself is shared by every session, so a wildcard there takes their
// files too; one inside a session's own folder (~/tmp/run1/*.png) is its own.
const REMOVERS = new Set(["rm", "trash"]);
const LEADS = new Set(["sudo", "command", "then", "do", "else", "{", "("]);
const SHARED_TMP_GLOB = /^(?:~|\$HOME|\$\{HOME\}|""|\/Users\/[^/]+|\/home\/[^/]+)\/tmp\/[^/]*[*?[][^/]*\/?$/;

/** The wildcard in ~/tmp that WORDS, one simple command, would remove, or null. */
function sharedTmpGlob(words: string[]): string | null {
	const at = words.findIndex((word) => !LEADS.has(word));
	if (!REMOVERS.has(words[at]?.split("/").pop() ?? "")) return null;
	return words.slice(at + 1).find((word) => SHARED_TMP_GLOB.test(word)) ?? null;
}

/** The top-level names in DIR, or [] when it cannot be read. */
function namesIn(dir: string): string[] {
	try {
		return readdirSync(dir);
	} catch {
		return [];
	}
}

/**
 * The folder in ~/tmp that a `mkdir -p` in COMMAND would join, or null: one in
 * BEFORE, the names there when the session started, that holds something. A
 * variable set to the path in the same command counts. ~/tmp/keep is shared on
 * purpose. A folder another session made since the start is not seen.
 */
export function reusedScratch(command: string, before: string[], dir = join(homedir(), "tmp")): string | null {
	let text = command;
	for (const [, name, path] of command.matchAll(/(?:^|[\s;&|(])([A-Za-z_]\w*)=((?:~|\$HOME|\$\{HOME\})\/tmp\/[\w.\/-]+)/g)) {
		text = text.replace(new RegExp(`"?\\$(?:${name}\\b|\\{${name}\\})((?:/[\\w./-]+)?)"?`, "g"), (_, rest) => path + rest);
	}
	for (const words of wordsOf(text)) {
		const at = words.findIndex((word) => !LEADS.has(word));
		const args = words.slice(at + 1);
		if (words[at]?.split("/").pop() !== "mkdir" || !args.some((word) => word === "--parents" || /^-[^-]*p/.test(word))) continue;
		for (const word of args) {
			const name = /^(?:~|\$HOME|\$\{HOME\}|""|\/Users\/[^/]+|\/home\/[^/]+)\/tmp\/([\w.-]+)/.exec(word)?.[1];
			if (name && name !== "keep" && before.includes(name) && namesIn(join(dir, name)).length > 0) return name;
		}
	}
	return null;
}

// Mail goes out only by the user's own hand; an agent stops at a draft.
const MAILER_VALUE_FLAGS = new Set(["-c", "--config", "-a", "--account", "-b", "--backend", "--log-level", "--log", "--log-file"]);
const MAIL_SEND_TOOL = /^mcp__.*(?:mail|outlook).*__(?:send|reply|forward)(?:_|$)/i;
const DRAFT_INSTEAD = [
	"Save a draft; the user opens it in their mail app and sends it:",
	"  himalaya message compose --to ADDR --subject TEXT --body-file FILE --save drafts",
	"  himalaya message reply ID --body-file FILE --save drafts",
].join("\n");

/** The part of WORDS, one simple command, that makes himalaya send mail, or null. */
function himalayaSend(words: string[]): string | null {
	const at = words.findIndex((word) => word.split("/").pop() === "himalaya");
	if (at === -1 || !words.slice(0, at).every((word) => LEADS.has(word) || /^[A-Za-z_]\w*=/.test(word) || word === "env")) return null;
	const args = words.slice(at + 1);
	if (args.includes("--send")) return "--send";
	const names: string[] = [];
	for (let i = 0; i < args.length && names.length < 3; i++) {
		if (MAILER_VALUE_FLAGS.has(args[i])) i++;
		else if (!args[i].startsWith("-")) names.push(args[i]);
	}
	const [group, verb, last] = names;
	if (args.some((word) => word === "-h" || word === "--help")) return null;
	if (group === "smtp" || group === "repl" || group === "mcp") return group;
	if ((group === "message" || group === "msg") && verb === "send") return "message send";
	if (["gmail", "jmap", "msgraph"].includes(group)) {
		if (verb === "request" || verb === "submission") return `${group} ${verb}`;
		if (last === "send" || last === "reply" || last === "forward") return `${group} ${verb} ${last}`;
	}
	return null;
}

/** Why a tool that is not the shell, such as a mail connector, is refused, or null. */
export function mailToolBlock(tool: string): string | null {
	if (!MAIL_SEND_TOOL.test(tool)) return null;
	return `Blocked: ${tool}, which sends mail. Mail goes out only by the user's own hand.\n${DRAFT_INSTEAD}`;
}

// Printed values stay in the transcript on disk, secrets among them. Names that
// only hold an id, such as CLAUDE_CODE_SESSION_ID, are not secret.
const SECRET_NAME = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|CREDENTIALS?)(_|$)|^BW_SESSION$/i;
const DUMP_LEADS = new Set([...LEADS, "if", "!", "time"]);
const ENV_VALUE_FLAGS = new Set(["-u", "--unset", "-C", "--chdir", "-P"]);

/** The words of STAGE, one pipeline stage, with leads, redirects and a comment removed. */
function dumpWords(stage: string): string[] {
	const words = stage
		.replace(/(^|\s)#.*$/, "")
		.replace(/(?:\d|&)?>>?\s*(?:&\d|[^\s&]+)/g, " ")
		.replace(/^[\s(]+|[\s)]+$/g, "")
		.split(/\s+/)
		.filter(Boolean);
	const at = words.findIndex((word) => !DUMP_LEADS.has(word) && !/^[A-Za-z_]\w*=/.test(word));
	return at === -1 ? [] : words.slice(at);
}

/** What STAGE prints: "all" for every variable's value, a secret's name, or null. */
function printedSecret(stage: string): string | null {
	const [head = "", ...args] = dumpWords(stage);
	const name = head.split("/").pop();
	if (name === "set") return args.length === 0 ? "all" : null;
	if (args.some((word) => word === "--help" || word === "--version")) return null;
	if (name === "printenv") {
		const names = args.filter((word) => !word.startsWith("-"));
		return names.length === 0 ? "all" : (names.find((word) => SECRET_NAME.test(word)) ?? null);
	}
	if (name !== "env") return null;
	for (let i = 0; i < args.length; i++) {
		// -i starts from an empty environment; -S carries a command to run
		if (/^-$|^-[0v]*[iS]|^--(ignore-environment|split-string)/.test(args[i])) return null;
		if (ENV_VALUE_FLAGS.has(args[i])) i++;
		else if (!args[i].startsWith("-") && !/^[A-Za-z_]\w*=/.test(args[i])) return null;
	}
	return "all";
}

/** True when STAGE, fed the dump, prints no values: names only, or a count. */
function hidesValues(stage: string, dump: string): boolean {
	const words = dumpWords(stage);
	const name = words[0]?.split("/").pop() ?? "";
	if (name === "wc") return true;
	if (name === "rg" || GREP_NAMES.has(name)) {
		return words.some((word) => /^-[invwFE]*[qc]$|^--(quiet|count)$/.test(word));
	}
	const flags = words.join(" ");
	return dump === "all" && name === "cut" && /\s-s?d ?=(\s|$)/.test(flags) && /\s-f ?1(\s|$)/.test(flags);
}

/**
 * "all" or the secret's name when COMMAND prints environment values, or null.
 * `env | rg -i session` put a live vault key in a transcript on 2026-12-15.
 * Not read: $(env), a quoted `bash -c 'env'`, `echo $NAME`, `export -p`.
 */
function environmentDump(command: string): string | null {
	const text = executableText(command.replace(/(['"])=\1/g, "="))
		.replace(/\\\n/g, " ")
		.replace(/(?<!\|)\|&/g, "|")
		.replace(/\|[ \t]*\n/g, "| ");
	for (const pipeline of text.split(/\|\||&&|[;\n]|(?<![>&])&(?![>&\d])/)) {
		const stages = pipeline.split("|");
		for (let i = 0; i < stages.length; i++) {
			const dump = printedSecret(stages[i]);
			if (!dump) continue;
			const rest = stages.slice(i);
			if (rest.some((stage) => /(^|[\s\w)])[1&]?>\s*\/dev\/null/.test(stage.replace(/2>\s*\S+/g, "")))) continue;
			if (!rest.slice(1).some((stage) => hidesValues(stage, dump))) return dump;
		}
	}
	return null;
}

/**
 * True for `claude --plugin-dir DIR` with no --restricted: a test session that
 * loads the user's real rules, skills and hooks. It reads literal flags only, so
 * a session started without --plugin-dir, or with flags in a variable, passes.
 */
export function openPluginTest(command: string): boolean {
	for (const words of wordsOf(command.replace(/\\\n/g, " "))) {
		const at = words.findIndex((word, i) => {
			const lead = words[i - 1] ?? "";
			const starts = i === 0 || LEADS.has(lead) || lead === "--" || lead === "env" || lead === "exec";
			return /(?:^|[/(`])claude$/.test(word) && (starts || /[(`]/.test(word) || /^\d+[smh]?$|^[A-Za-z_]\w*=/.test(lead));
		});
		if (at === -1) continue;
		const flags = words.slice(at + 1);
		if (flags.some((word) => /^--plugin-dir(=|$)/.test(word)) && !flags.some((word) => /^--restricted\b/.test(word))) return true;
	}
	return false;
}

/** screencapture's flags that take a value; the letters after one are its value. */
const CAPTURE_VALUE_FLAGS = "BDGJTVt";

/**
 * The full-screen capture in WORDS, one simple command, or null. A window by
 * its number (-l), a rectangle (-R) and a pick by hand (-i, -s, -w, -W) pass.
 * So does a call that starts with SCREEN_OK=1: the user asked for the screen.
 */
function fullScreenCapture(words: string[]): string | null {
	const clean = words.map((word) => word.replace(/^[({]+/, "")).filter(Boolean);
	const at = clean.findIndex((word) => word.split("/").pop() === "screencapture");
	const leads = clean.slice(0, at);
	if (at === -1 || leads.includes("SCREEN_OK=1")) return null;
	if (!leads.every((word) => DUMP_LEADS.has(word) || word === "env" || /^timeout$|^\d+[smh]?$|^[A-Za-z_]\w*=/.test(word))) return null;
	const args = clean.slice(at + 1);
	if (args.some((word) => word === "-h" || word === "--help")) return null;
	let narrow = false;
	for (const word of args) {
		if (!/^-[A-Za-z]/.test(word)) continue;
		for (const flag of word.slice(1)) {
			if (flag === "S") return "screencapture -S";
			if ("lRiswW".includes(flag)) narrow = true;
			if (`lR${CAPTURE_VALUE_FLAGS}`.includes(flag)) break;
		}
	}
	return narrow ? null : "screencapture";
}

type Hit = { name: string; measured: string; fix: string };

function isRecursiveFlag(word: string): boolean {
	if (word === "--recursive") return true;
	if (!/^-[^-]/.test(word)) return false;
	return word.includes("r") || word.includes("R");
}

function wordsOf(command: string): string[][] {
	// ponytail: quoted spans and heredoc bodies are dropped, not parsed, so a heredoc can hide a hit
	return executableText(command)
		.split(/\|\||&&|[;|\n]/)
		.map((segment) => segment.trim().split(/\s+/));
}

/**
 * `ls ... 2>/dev/null && echo|cat|printf`. The suppressed error hides a missing
 * path, and the `&&` then skips the print, so the call exits 1 having printed
 * nothing - which reads as a failure and silently drops the rest of the command.
 * Measured 2026-10-04 across 147 pi transcripts and 4612 bash commands: 4
 * instances, every one this shape, and one aborted a per-file plan mid-command.
 * The tail must be
 * a print, so `ls X 2>/dev/null && ./X` - skip the work when it is missing -
 * stays allowed, and ~/.bash_history holds 0 of either, so this is an agent
 * habit rather than a typed one.
 */
function lsSuppressedThenPrint(command: string): boolean {
	// Split on ; and newline and a single |, but never inside a ||: a || is the
	// fallback that makes the whole shape correct.
	for (const segment of executableText(command).split(/[;\n]|(?<!\|)\|(?!\|)/)) {
		// A `||` anywhere in the segment means the failure is handled, which is
		// the shape `ls X 2>/dev/null && echo exists || { fallback; }`.
		if (segment.includes("||")) continue;
		const parts = segment.split("&&").map((part) => part.trim());
		for (let i = 0; i < parts.length - 1; i++) {
			if (!/(?:^|\s)(?:\S*\/)?ls\s/.test(parts[i])) continue;
			if (!/2>\s*\/dev\/null/.test(parts[i])) continue;
			// The print must END the chain: `ls X && echo hdr && ./X` is a guard
			// on the next step, and skipping it when X is missing is intended.
			if (i + 1 !== parts.length - 1) continue;
			if (/^(?:echo|cat|printf)\b/.test(parts[i + 1])) return true;
		}
	}
	return false;
}

/**
 * `sed` with `\b` in its script. macOS sed has no `\b`: it matches nothing,
 * changes nothing and exits 0, so the edit looks done. Measured 2026-12-24 over
 * 8191 agent bash commands: 3 different edits had it. Reads the quoted script, so
 * quoted text is masked, not dropped, to find where the sed command ends.
 */
function sedWordBoundary(command: string): boolean {
	if (process.platform !== "darwin") return false;
	const text = stripHeredocs(command);
	const masked = text.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, (quoted) => "_".repeat(quoted.length));
	const sed = /(?:^|[;&|(\n]|\b(?:do|then|else|xargs))\s*(?:\/usr\/bin\/)?sed\s[^;&|\n]*/g;
	return [...masked.matchAll(sed)].some((m) => /(?<!\\)\\b/.test(text.slice(m.index, m.index + m[0].length)));
}

/** A path a copy is expected to be disposable at. */
const SCRATCH = /^(?:~\/tmp\/|\/tmp\/|\$TMPDIR\/|\/var\/folders\/)/;

/**
 * A browser cookie database copied into a scratch path and left there. Measured
 * 2026-10-04: `cp .../cookies.sqlite ~/tmp/ff_cookies.sqlite` put a live console
 * session in ~/tmp for 50 minutes, beside three copied browser profiles. The
 * copy itself is needed - the browser holds the database locked - so the fix is
 * to delete it in the same command, not to refuse the work.
 *
 * Reads the heredoc-stripped command, not the quote-stripped one: a destination
 * is often quoted, and a quoted span is exactly what the other patterns drop.
 */
function cookieCopyWithoutDelete(command: string): string | null {
	const text = stripHeredocs(command);
	const copy = text.match(
		/(?:^|[;&|\n])\s*cp\s[^;&|\n]*\/(?:cookies\.sqlite|Cookies)\s+("[^"]*"|'[^']*'|[^\s;&|]+)/,
	);
	if (!copy) return null;
	const dest = copy[1].replace(/^["']|["']$/g, "");
	if (!SCRATCH.test(dest)) return null;
	const escaped = dest.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const removed = new RegExp(`(?:^|[;&|\\n])\\s*(?:rm|unlink)\\s[^;&|\\n]*${escaped}`);
	return removed.test(text) ? null : dest;
}

/**
 * Whether COMMAND opens Arcadia's live database by itself: sqlite3, or a
 * Python script, given its path or a variable that holds it. Measured
 * 2026-12-29: 40 past commands in 7 sessions did, against Arcadia's rule that
 * agents go through its CLI. Reads heredoc bodies
 * too, as that is where the scripts were. A copy may be opened.
 */
function opensArcadia(command: string): boolean {
	const live = String.raw`\.local/share/arcadia/arcadia\.db(?![\w.-])`;
	const held = [...command.matchAll(new RegExp(String.raw`(\w+)\s*=[^\n;&|]*${live}`, "g"))].map((m) => m[1]);
	const shell = stripHeredocs(command);
	const given = (sign: string) => [live, ...held.map((name) => String.raw`${sign}\b${name}\b`)].join("|");
	if (new RegExp(String.raw`(?:^|[;&|(\n]|\btimeout\s+\d+\s)\s*(?:\S*/)?sqlite3\s[^\n;|&]*(?:${given("\\$\\{?")})`).test(shell)) return true;
	return /\bpython[\d.]*\b/.test(shell) && new RegExp(String.raw`sqlite3\.connect\([^\n]*(?:${given("")})`).test(command);
}

// rg flags that take the next word, so it is not the pattern or a path.
const RG_VALUES = "ABCEMTdfgjmrte";
const RG_LONG_VALUES = /^--(?:after-context|before-context|colors?|context|context-separator|dfa-size-limit|encoding|engine|field-context-separator|field-match-separator|glob|iglob|ignore-file|max-columns|max-count|max-depth|max-filesize|path-separator|pre|pre-glob|regex-size-limit|replace|sort|sortr|threads|type|type-add|type-clear|type-not)$/;
const NO_INPUT = /^(?:-h|--help|-V|--version|--files|--type-list|--pcre2-version|--generate(?:=.*)?|--files0-from(?:=.*)?)$/;
// A search cut to one line: it may print nothing, so a variable filled from it
// may be empty. A whole list is left alone, as quoting it would join the names.
const ONE_FOUND = /(?:^|[\s;|&(])(?:ls|fd|find|rg|grep)\s[\s\S]*\|\s*(?:head|tail)\s+-(?:n\s*)?1\b/;

/** The files WORDS, a call of rg, cat or wc, names; null when it reads none by design. */
function filesNamed(tool: string, words: string[]): string[] | null {
	if (words.some((word) => NO_INPUT.test(word))) return null;
	if (tool !== "rg") return words.filter((word) => word === "-" || !word.startsWith("-"));
	const operands: string[] = [];
	let hasPattern = false;
	for (let i = 0; i < words.length; i++) {
		const word = words[i];
		if (word === "--") {
			operands.push(...words.slice(i + 1));
			break;
		}
		if (/^--(?:regexp|file)(?:=|$)/.test(word)) {
			hasPattern = true;
			if (!word.includes("=")) i++;
		} else if (word.startsWith("--")) {
			if (RG_LONG_VALUES.test(word)) i++;
		} else if (/^-./.test(word)) {
			const at = [...word].findIndex((letter, n) => n > 0 && RG_VALUES.includes(letter));
			if (at > 0 && "ef".includes(word[at])) hasPattern = true;
			if (at === word.length - 1) i++;
		} else operands.push(word);
	}
	return hasPattern ? operands : operands.slice(1);
}

/**
 * The rg, cat or wc call in COMMAND that would read stdin, or null. An agent's
 * shell keeps stdin open and never writes to it, so the call waits for ever:
 * it names no file, or only `$f`, unquoted, where f came from a command that
 * can print nothing. Only the first stage of a pipeline outside any ( ), { } or
 * loop is judged: elsewhere stdin may be fed.
 */
export function waitsForInput(command: string): { call: string; variable?: string } | null {
	const bare = stripHeredocs(command).replace(/\\\n/g, " ");
	const maybeEmpty = new Set(
		[...bare.matchAll(/(?:^|[\s;&|])(\w+)=\$\(((?:[^()]|\([^()]*\))*)\)/g)]
			.filter((m) => ONE_FOUND.test(m[2]) && !new RegExp(`-n "?\\$\\{?${m[1]}\\b|-z "?\\$\\{?${m[1]}\\b|\\$\\{${m[1]}:`).test(bare))
			.map((m) => m[1]),
	);
	let text = bare.replace(/(^|\s)#[^\n]*|\\.|'[^']*'|"(?:[^"\\]|\\.)*"/g, (found, lead) => (/^\s*#/.test(found) ? (lead ?? "") : "Q"));
	for (let before = ""; before !== text; ) {
		before = text;
		text = text
			.replace(/[$<>]?\([^()]*\)/g, "Q")
			.replace(/(^|\s)\{\s[^{}]*\}/g, "$1Q")
			.replace(/\bdo\s(?:(?!\bdo\s)[\s\S])*?\bdone\b/g, "Q");
	}
	for (const statement of text.split(/&&|\|\||[;\n]|(?<![<>])&(?![>&])/)) {
		const stage = statement.split("|")[0];
		if (stage.includes("<")) continue;
		const words = stage.replace(/\d*>>?(?:&\d|&?\s*\S+)/g, " ").trim().split(/\s+/);
		while (words.length && (/^(?:if|then|else|elif|while|until|!|time|nohup|command)$/.test(words[0]) || /^\w+=/.test(words[0]))) words.shift();
		if (words[0] === "timeout") {
			words.shift();
			while (words.length && /^(?:-|\d)/.test(words[0])) words.shift();
		}
		const tool = words[0]?.split("/").pop() ?? "";
		if (!["rg", "cat", "wc"].includes(tool)) continue;
		const files = filesNamed(tool, words.slice(1));
		if (!files) continue;
		if (files.length === 0) return { call: tool };
		const names = files.map((name) => name.match(/^\$\{?(\w+)\}?$/)?.[1]);
		if (names.every((name) => name && maybeEmpty.has(name))) return { call: tool, variable: names[0] };
	}
	return null;
}

/** PATH with a leading ~ expanded, resolved against CWD. */
function resolvePath(path: string, cwd: string): string {
	if (path === "~") return homedir();
	if (path.startsWith("~/")) return join(homedir(), path.slice(2));
	return resolve(cwd, path);
}

function isDir(path: string): boolean {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

/**
 * The destination of a `git mv` whose parent directory does not exist, or null.
 * git refuses the move ("destination directory does not exist"), and a `set -e`
 * batch stops there (docs/rules/git.md). Follows a literal `cd DIR` and `git -C
 * DIR` and counts a `mkdir -p` earlier in the same command; a quoted or
 * variable path is skipped, since it cannot be read without running the shell.
 */
export function gitMvMissingParent(command: string, cwd: string): string | null {
	let here = cwd;
	const made = new Set<string>();
	for (const words of wordsOf(command)) {
		const plain = (word: string) => word !== "" && !/["'$`]/.test(word);
		if (words[0] === "cd") {
			if (!plain(words[1] ?? "")) return null;
			here = resolvePath(words[1], here);
			continue;
		}
		if (words[0] === "mkdir") {
			for (const word of words.slice(1)) if (plain(word) && !word.startsWith("-")) made.add(resolvePath(word, here));
			continue;
		}
		if (words[0] !== "git") continue;
		let at = 1;
		let root = here;
		while (words[at] === "-C") {
			if (!plain(words[at + 1] ?? "")) return null;
			root = resolvePath(words[at + 1], root);
			at += 2;
		}
		if (words[at] !== "mv") continue;
		const paths = words.slice(at + 1).filter((word) => !word.startsWith("-"));
		if (paths.length < 2 || !paths.every(plain)) continue;
		const dest = resolvePath(paths[paths.length - 1], root);
		if (existsSync(dest)) continue;
		const parent = paths.length > 2 ? dest : dirname(dest);
		if (isDir(parent) || made.has(parent)) continue;
		return paths[paths.length - 1];
	}
	return null;
}

const PILOT_FREE = new Set(["list", "close", "detach", "close-all", "kill-all", "open", "install", "install-browser", "help"]);

/** The playwright-cli sessions attached to the user's own Chrome, from `playwright-cli list`. */
export function attachedIn(listing: string): string[] {
	return [...listing.matchAll(/^- (\S+):\n(?: {2}.*\n?)*/gm)].filter((m) => m[0].includes("(attached)")).map((m) => m[1]);
}

function attachedSessions(): string[] {
	try {
		return attachedIn(execFileSync("playwright-cli", ["list"], { encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"] }));
	} catch {
		return [];
	}
}

/**
 * What hides the agent's steps from the user in their own Chrome: `bare`, a page
 * command through playwright-cli itself, or `quiet`, the card turned off. A session
 * named by a variable counts as any that is attached. Other sessions are left alone.
 */
export function hiddenPilot(command: string, attached: () => string[] = attachedSessions): "bare" | "quiet" | null {
	const text = executableText(command);
	const mine = (session: string | undefined) => {
		const now = attached();
		return !session || /[$"'`]/.test(session) ? now.length > 0 : now.includes(session);
	};
	for (const m of text.matchAll(/(?:^|[\s;&|({])(?:[^\s;&|({]*\/)?playwright-cli((?:[ \t]+-[^\s;&|]+)*)(?:[ \t]+([^\s;&|)<>]+))?/g)) {
		const [, flags, verb] = m;
		if (/(^|\s)(-h|--help|--version)(\s|$)/.test(flags) || (verb && PILOT_FREE.has(verb))) continue;
		if (!verb && !/-s=/.test(flags)) continue;
		if (mine(flags.match(/-s=(\S+)/)?.[1] ?? "default")) return "bare";
	}
	if (/(^|[\s;&|({])PW_FX_MS=(0|"0"|'0')(?=[\s;&|]|$)/m.test(stripHeredocs(command)) && /\bbrowse\b/.test(stripHeredocs(command))) {
		if (mine(text.match(/\bbrowse"?[ \t]+(?:-s|--session)[ =]?(\S+)/)?.[1])) return "quiet";
	}
	return null;
}

/** The command shape that would hang, or null when it is safe. */
export function guardHit(command: string, cwd: string = process.cwd()): Hit | null {
	if (/\bosascript\b/.test(executableText(command)) && /\bMail\b/.test(command) && /\bsend\b/i.test(command)) {
		return {
			name: "osascript telling Apple Mail to send",
			measured: "Mail goes out only by the user's own hand.",
			fix: DRAFT_INSTEAD,
		};
	}
	const dump = environmentDump(command);
	if (dump) {
		return {
			name: dump === "all" ? "a listing of environment values, secrets among them" : `printing the secret ${dump}`,
			measured: "Seen 2026-12-15: env piped to rg put a live BW_SESSION key in the transcript, which stays on disk.",
			fix: [
				"Print names only, one variable that is not secret, or whether one is set:",
				"  env | cut -s -d= -f1 | rg -i session",
				"  printenv PATH",
				`  if [ -n "$${dump === "all" ? "BW_SESSION" : dump}" ]; then echo set; else echo unset; fi`,
			].join("\n"),
		};
	}
	if (openPluginTest(command)) {
		const typed = command.trim();
		const isShort = !typed.includes("\n") && typed.length <= 200;
		return {
			name: "a plugin test session with the user's real rules, skills and data",
			measured: "Seen 2026-12-23: one added 3 tasks to the live task database.",
			fix: [
				"--restricted leaves out the user's settings, hooks and Bash, and the plugin still loads:",
				isShort
					? `  ${typed.replace("--plugin-dir", "--restricted --strict-mcp-config --plugin-dir")}`
					: "  claude --restricted --strict-mcp-config --plugin-dir DIR",
				"Or let scripts/claude_try drive one and clean up after it (claude_try --help).",
				"Add --tools Bash,Edit only when the test needs them, on sample files.",
			].join("\n"),
		};
	}
	const moved = gitMvMissingParent(command, cwd);
	if (moved) {
		return {
			name: `git mv into ${moved}, whose directory does not exist`,
			measured: "git refuses the move, and a set -e batch stops there (docs/rules/git.md).",
			fix: [
				"Make the parent first, in the same command:",
				`  mkdir -p ${dirname(moved)} && git mv SRC ${moved}`,
			].join("\n"),
		};
	}
	if (process.platform === "darwin" && sedInPlaceNoSuffix(command)) {
		return {
			name: "sed -i with no suffix, which BSD sed does not edit with",
			measured: "Measured 2026-12-25: two such edits in one session changed nothing, and a test run failed on one.",
			fix: [
				"macOS sed takes the word after -i as a backup suffix. Give it an empty one:",
				"  sed -i '' 's/old/new/' FILE",
				"  sed -i '' -E 's/(old)/new/' FILE",
			].join("\n"),
		};
	}
	const waits = waitsForInput(command);
	if (waits) {
		const { call, variable } = waits;
		const words = call === "rg" ? 'rg -n "pattern"' : call === "wc" ? "wc -l" : "cat";
		return {
			name: variable ? `${call} $${variable}, which waits for input for ever when ${variable} is empty` : `${call} with no file, which waits for input for ever`,
			measured: "Seen 2026-12-29: wc -l $f with an empty f hung for 58 minutes; on 2026-12-09 a bare rg took 120 s.",
			fix: variable
				? ["Quote it, so an empty one is an error and not a wait:", `  ${words} "$${variable}"`].join("\n")
				: ["Name the file or folder:", `  ${words} ${call === "rg" ? "." : "FILE"}`].join("\n"),
		};
	}
	const server = fixedPortServer(command);
	if (server) {
		return {
			name: `${server} on a fixed port, which another app may already have`,
			measured: "Seen 2026-12-26: the port was taken, the error went to a log, and a test read the user's own app instead.",
			fix: [
				"serve_dir picks a free port, runs the command with it in $URL, then stops:",
				"  ~/repos/agent1/scripts/serve_dir --log ~/tmp/site.log DIR sh -c 'playwright-cli open \"$URL\"'",
				"Or keep it running in the background and read the address it prints:",
				"  ~/repos/agent1/scripts/serve_dir DIR > ~/tmp/url.txt &",
			].join("\n"),
		};
	}
	const hidden = hiddenPilot(command);
	if (hidden) {
		return {
			name: hidden === "bare" ? "playwright-cli in the user's own Chrome, with no reason shown" : "PW_FX_MS=0 in the user's own Chrome, which hides every reason",
			measured: "Seen 2026-12-29: 103 bare calls and 78 with the card off in one session, so the user could not see what was being done.",
			fix: [
				"Go through browse, which shows each step and why, and leave PW_FX_MS unset:",
				"  B=~/repos/agent1/skills/browser-pilot/scripts/browse",
				'  $B -s NAME -w "Reading the age, to compare it with the saved one" snapshot --filename=page.yml',
				"playwright-cli list, close and detach may still be called by themselves.",
			].join("\n"),
		};
	}
	if (lsSuppressedThenPrint(command)) {
		return {
			name: "ls with a suppressed error, chained to a print",
			measured:
				"Measured 2026-10-04: 4 of 4612 agent bash commands had this shape, and one aborted a per-file plan mid-command.",
			fix: [
				"A missing path fails the ls, and the && then skips the print, so the",
				"call exits 1 having printed nothing (docs/rules/README.md):",
				"  ls A B 2>/dev/null || true      # a listing that may be empty",
				"  if [ -d A ]; then cd A; fi      # act only when it exists",
			].join("\n"),
		};
	}
	if (sedWordBoundary(command)) {
		return {
			name: "sed with \\b, which macOS sed does not have",
			measured: "It matches nothing, changes nothing and exits 0, so the edit looks done (seen 2026-12-24).",
			fix: [
				"Use the BSD word boundaries, or perl:",
				"  sed -E 's/[[:<:]]word[[:>:]]/new/g' FILE",
				"  perl -pe 's/\\bword\\b/new/g' FILE",
			].join("\n"),
		};
	}
	if (opensArcadia(command)) {
		return {
			name: "opening Arcadia's live database directly",
			measured: "Agents read and change it only through its command line (arcadia/rules/must_hold.md). Measured 2026-12-29: 40 past commands in 7 sessions opened it.",
			fix: [
				"Ask arcadia, which prints JSON:",
				"  arcadia --json list prospects",
				"  arcadia show prospect ID --fields",
				"For what no command shows, such as the tables, read a copy and then trash it:",
				"  D=$(mktemp -d ~/tmp/arc.XXXX); arcadia backup \"$D\"; sqlite3 \"$D\"/arcadia-*.db .schema; trash \"$D\"",
			].join("\n"),
		};
	}
	const copied = cookieCopyWithoutDelete(command);
	if (copied) {
		return {
			name: `a browser cookie database copied to ${copied} and left there`,
			measured:
				"Measured 2026-10-04: a copied cookies.sqlite left a live console session in ~/tmp for 50 minutes.",
			fix: [
				"The copy is fine; leaving it is not. Delete it in the same command:",
				'  D=~/tmp/cookies.sqlite; cp SRC "$D" && sqlite3 "$D" "select 1"; rm -f "$D"',
			].join("\n"),
		};
	}
	for (const words of wordsOf(command)) {
		const names = words.map((word) => word.split("/").pop() ?? "");
		const grepAt = names.findIndex((name) => GREP_NAMES.has(name));
		if (grepAt !== -1 && words.slice(grepAt + 1).some(isRecursiveFlag)) {
			return {
				name: "recursive grep",
					measured:
						"Measured here: one recursive grep over ~/repos ran 111s of a 137s session and was aborted; rg -l answered in 2.6s.",
				fix: [
					"Use rg, which skips hidden and gitignored paths:",
					'  rg -n "pattern" ~/repos',
				].join("\n"),
			};
		}
		const fetchAt = names.findIndex((name) => FETCHERS.has(name));
		if (fetchAt !== -1) {
			const flags = words.slice(fetchAt + 1).join(" ");
			if (!TIMEOUT_FLAG.test(flags)) {
				return {
					name: "curl or wget with no maximum time",
						measured:
							"Measured here: ~/.bash_history holds 9 curl installs with no --max-time, and a dead host blocks one forever.",
					fix: [
						"A dead host blocks forever without one:",
						"  curl -fsSL --max-time 60 URL | sh",
						"  wget --timeout=60 URL",
					].join("\n"),
				};
			}
		}
		const catAt = names.findIndex((name) => name === "cat");
		if (catAt !== -1 && words.slice(catAt + 1).some((word) => /^-[^-]*A/.test(word))) {
			return {
				name: "cat -A, which BSD cat does not have",
				measured: "macOS ships BSD cat, which rejects -A and fails the call.",
				fix: [
					"docs/rules/README.md: BSD cat has no -A, and the flag aborts the call:",
					"  cat -v -e FILE",
					"  sed -n l FILE",
				].join("\n"),
			};
		}
		// A symlink: docs/rules/README.md forbids creating one, and no_symlinks.py only
		// catches it after the fact. The 8 installer links in dot/config/pi
		// (deleted 2026-10-06) were each one `ln -s`.
		const lnAt = names.findIndex((name) => name === "ln");
		if (
			lnAt !== -1 &&
			words.slice(lnAt + 1).some((word) => word === "--symbolic" || /^-[^-]*s/.test(word))
		) {
			return {
				name: "ln -s, which creates a symlink",
				measured: "The 8 installer symlinks in dot/config/pi, deleted 2026-10-06, were each one ln -s.",
				fix: [
					"docs/rules/README.md: never create a symlink. Pick the real alternative and say which:",
					"  cp SRC DEST                      # a real file; an installer re-copies it",
					'  "packages": ["~/repos/x"]        # pi loads a package in place',
					"  use the real path                # point the caller at SRC itself",
				].join("\n"),
			};
		}
		const sends = himalayaSend(words);
		if (sends) {
			return {
				name: `himalaya ${sends}, which can send mail`,
				measured: "Mail goes out only by the user's own hand.",
				fix: DRAFT_INSTEAD,
			};
		}
		const screen = fullScreenCapture(words);
		if (screen) {
			return {
				name: `a full-screen picture (${screen}), which can show private windows`,
				measured: "Seen 2026-12-19 and 2026-12-26: full-screen pictures put the user's private windows in the chat.",
				fix: [
					"Capture only the app you are testing:",
					"  pilot shot APP --out ~/tmp/shot.png",
					"  screencapture -o -x -l WINDOW_ID ~/tmp/shot.png",
					"Only when the user asked for their whole screen, in this session:",
					"  SCREEN_OK=1 screencapture -x ~/tmp/shot.png",
				].join("\n"),
			};
		}
		const glob = sharedTmpGlob(words);
		if (glob) {
			return {
				name: `a wildcard removal in the shared ~/tmp (${glob})`,
				measured: "Every session writes to ~/tmp; a wildcard once took 32 folders where 1 was meant.",
				fix: [
					"List first, then name only what this session made (docs/rules/removal.md):",
					`  ls -ld ${glob}`,
					"  trash ~/tmp/NAME1 ~/tmp/NAME2",
				].join("\n"),
			};
		}
		const tmpAt = words.findIndex(
			(word, index) =>
				/^[0-9&]?>>?\/tmp\//.test(word) ||
				(/^[0-9&]?>>?$/.test(word) && (words[index + 1] ?? "").startsWith("/tmp/")),
		);
		if (tmpAt !== -1) {
			return {
				name: "a temp file written under /tmp",
				measured: "docs/rules/README.md keeps temp files in ~/tmp, where they are found and cleaned up.",
				fix: [
					"Temp files go under ~/tmp, never /tmp (docs/rules/README.md):",
					"  D=$(mktemp -d ~/tmp/review.XXXX); cmd 2> $D/err.txt",
				].join("\n"),
			};
		}
	}
	const runner = unboundedRunner(command);
	if (runner) {
		// The fix shows the command that was typed, bounded: an example for
		// another runner (bun, swift) sent a pytest caller the wrong way.
		const typed = command.trim();
		const own = typed.includes("\n") || typed.length > 200 ? [] : [`  timeout 180 ${typed}`];
		return {
			name: `unbounded test run (${runner})`,
			measured:
				"Measured 2026-10-03: one unbounded test run hung for the full 300s tool timeout plus 194s to abort; healthy, it takes 5s.",
			fix: [
				"Bound it, and state the ETA before starting it (docs/rules/jobs.md):",
				...own,
				"  timeout 180 bun test",
				"  timeout 900 swift test",
				"  timeout 180 pytest harness/tests/test_lint.py",
				"A run over 60 seconds goes in the background.",
			].join("\n"),
		};
	}
	return null;
}

/** The refusal for joining the folder NAME, which was in ~/tmp before the session. */
function scratchHit(name: string): Hit {
	return {
		name: `mkdir -p joins ~/tmp/${name}, which was there before this session and holds files`,
		measured: "Seen 2026-12-24: a session joined ~/tmp/ts this way, then moved it to the Trash with six files of another job.",
		fix: [
			"Make a folder of your own, and use its name from then on:",
			`  D=$(mktemp -d ~/tmp/${name}.XXXX); echo $D`,
			"To work in the old folder on purpose, leave the mkdir out: it is there already.",
		].join("\n"),
	};
}

/**
 * The refusal for COMMAND, or null when it may run. Shared with harness/hook.ts.
 * BEFORE holds the names in ~/tmp when the session started, where that is known.
 */
export function commandBlock(command: string, cwd: string = process.cwd(), before: string[] = []): string | null {
	const reused = reusedScratch(command, before);
	const hit = guardHit(command, cwd) ?? (reused ? scratchHit(reused) : null);
	if (!hit) return null;
	return `Blocked: ${hit.name}. ${hit.measured}\n${hit.fix}`;
}

export default function (pi: ExtensionAPI) {
	// Kept across /reload, or a folder this session made would look like an old one.
	const kept = globalThis as { agent1TmpBefore?: string[] };
	const before = (kept.agent1TmpBefore ??= namesIn(join(homedir(), "tmp")));
	pi.on("tool_call", (event) => {
		if (event.toolName !== "bash") return;
		const command = (event.input as { command?: unknown }).command;
		if (typeof command !== "string") return;
		const reason = commandBlock(command, process.cwd(), before);
		if (reason) return { block: true, reason };
	});
}
