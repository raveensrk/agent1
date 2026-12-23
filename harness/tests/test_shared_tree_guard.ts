/**
 * check for shared_tree_guard.ts. Run:
 *   node --experimental-strip-types harness/tests/test_shared_tree_guard.ts
 *
 * Builds a throwaway git repo and plays two sessions in it, the way the
 * 2026-11-30 collision went, plus the cases that must stay quiet.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	after,
	before,
	callDirs,
	PENDING_MINUTES,
	RECENT_MINUTES,
	repoRoot,
	sharedTreeBlock,
	sharedTreeSettle,
	snapshot,
	type Trees,
} from "../extensions/shared_tree_guard.ts";

const MIN = 60_000;
const base = realpathSync(mkdtempSync(join(tmpdir(), "shared-tree-")));
const repo = join(base, "repo");
mkdirSync(join(repo, "src"), { recursive: true });
const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { stdio: "pipe" });
git("init", "-q");
git("config", "user.email", "t@example.com");
git("config", "user.name", "t");
git("config", "core.hooksPath", "/dev/null");
const file = join(repo, "src", "a.txt");
writeFileSync(file, "one\n");
git("add", "-A");
git("commit", "-q", "-m", "one");
const snap = () => snapshot(repo) ?? assert.fail("snapshot of a repo must work");
const bash = (trees: Trees, now = Date.now()) => sharedTreeBlock(trees, "Bash", { command: "ls" }, repo, now);
const done = (trees: Trees) => sharedTreeSettle(trees, "Bash", { command: "ls" }, repo);

// where a call works
assert.equal(repoRoot(join(repo, "src")), repo);
assert.equal(repoRoot(base), null, "outside a repo there is nothing to guard");
assert.deepEqual(callDirs("Edit", { file_path: join(repo, "src", "new", "b.txt") }, base), [join(repo, "src")]);
assert.deepEqual(callDirs("Bash", { command: `cd ${repo}/src && ls` }, base), [base, join(repo, "src")]);
assert.deepEqual(callDirs("Bash", { command: `ls; cd "${repo}" ; git -C src status && (cd 'src' && ls)` }, base), [
	base,
	repo,
	join(base, "src"),
]);
assert.deepEqual(callDirs("Bash", { command: "echo abcd x; lscd y" }, base), [base], "cd inside a word is not a cd");
assert.deepEqual(callDirs("Read", { file_path: file }, base), [], "only Bash, Edit and Write are guarded");
assert.equal(sharedTreeBlock({}, "Bash", { command: "ls" }, base), null);

// a clean tree: a session works alone, and its own changes never block it
const mine: Trees = {};
assert.equal(bash(mine), null);
writeFileSync(file, "one\nmine\n");
assert.equal(done(mine), true);
assert.equal(bash(mine), null, "this session's own change is not someone else's");
done(mine);

// signal 2: the tree changes between this session's calls
writeFileSync(file, "one\nmine\ntheirs\n");
const between = bash(mine);
assert.ok(between, "a change between calls must block");
assert.match(between, /^Blocked once: .*changed between this session's tool calls/);
assert.match(between, /src\/a\.txt {2}\(0 min ago\)/);
assert.ok(between.includes(`git -C ${repo} worktree add -b NAME ~/tmp/repo-NAME HEAD`), "the block prints the command");
assert.ok(between.includes(`session_wrote.py --repo ${repo}`), "the block says how to look up whose changes they are");
assert.equal(bash(mine), null, "it blocks once; the repeat passes");
done(mine);
writeFileSync(file, "again\n");
assert.equal(bash(mine), null, "a warned tree is not checked again");

// signal 2 also sees a commit by someone else
const head: Trees = {};
git("commit", "-q", "-am", "theirs");
assert.equal(bash(head), null, "clean again after the commit");
done(head);
writeFileSync(file, "more\n");
git("commit", "-q", "-am", "theirs too");
assert.match(bash(head) ?? "", /HEAD moved/);

// signal 1: first call in a tree with fresh uncommitted changes
writeFileSync(file, "fresh\n");
const first = bash({});
assert.ok(first, "fresh foreign changes must block the first call");
assert.match(first, new RegExp(`did not make, some under ${RECENT_MINUTES} min old`));
// through an Edit too, by the file's own repo, wherever the session's cwd is
assert.ok(sharedTreeBlock({}, "Edit", { file_path: file }, base));
// old leftovers are the user's own: quiet
const old = (Date.now() - (RECENT_MINUTES + 5) * MIN) / 1000;
utimesSync(file, old, old);
const stale: Trees = {};
assert.equal(bash(stale), null, "leftovers older than the window do not block");
done(stale);

// calls that run at the same time do not see each other as strangers
const pair: Trees = {};
const s0 = snap();
const t = Date.now();
assert.equal(before(pair, repo, s0, t), null);
assert.equal(before(pair, repo, s0, t + 1), null);
writeFileSync(file, "by the first call\n");
after(pair, repo, snap());
writeFileSync(file, "by the second call, still running\n");
assert.equal(before(pair, repo, snap(), t + 2), null, "one call is still running: no comparison");
after(pair, repo, snap());
after(pair, repo, snap());
assert.equal(pair[repo].pending, 0);
// a call that never reported back (refused by the user) stops counting after a while
assert.equal(before(pair, repo, snap(), t + 10), null);
writeFileSync(file, "a stranger\n");
assert.equal(before(pair, repo, snap(), t + 11), null, "still inside the pending window");
assert.ok(before(pair, repo, snap(), t + 12 + PENDING_MINUTES * MIN), "the stale count is dropped, then it compares");

// a worktree the command itself makes and edits in is this session's own
const tree = join(base, "tree");
const made = { command: `git -C ${repo} worktree add -q -b side ${tree} HEAD && cd ${tree} && echo x >> src/a.txt` };
git("checkout", "-q", "--", ".");
const maker: Trees = {};
assert.equal(sharedTreeBlock(maker, "Bash", made, base), null);
execFileSync("git", ["-C", repo, "worktree", "add", "-q", "-b", "side", tree, "HEAD"]);
writeFileSync(join(tree, "src", "a.txt"), "x\n");
assert.equal(sharedTreeSettle(maker, "Bash", made, base), true);
assert.equal(maker[repo].pending, 0);
assert.equal(sharedTreeBlock(maker, "Bash", { command: "ls" }, tree), null, "its own new worktree does not block");
// but a command that walks into an existing tree with fresh foreign changes is stopped
writeFileSync(file, "fresh again\n");
const walker: Trees = {};
assert.equal(sharedTreeBlock(walker, "Bash", { command: "ls" }, base), null);
assert.ok(sharedTreeBlock(walker, "Bash", { command: `ls && cd ${repo} && ls` }, base), "a cd mid-command is seen");
git("checkout", "-q", "--", ".");

// through hook.ts, the way Claude Code calls it: state lives per session under HOME
const HOOK = join(dirname(fileURLToPath(import.meta.url)), "..", "hook.ts");
const home = join(base, "home");
mkdirSync(home);
const hook = (command: string, session: string, event: Record<string, unknown>) =>
	spawnSync("node", ["--experimental-strip-types", "--no-warnings", HOOK, command], {
		input: JSON.stringify({ session_id: session, cwd: repo, ...event }),
		encoding: "utf8",
		env: { ...process.env, HOME: home },
	});
git("checkout", "-q", "--", ".");
const call = { tool_name: "Bash", tool_input: { command: "ls" } };
assert.equal(hook("guard", "a", call).status, 0, "session a starts in a clean tree");
writeFileSync(file, "a's work\n");
assert.equal(hook("nudge", "a", { ...call, hook_event_name: "PostToolUse" }).status, 0);
assert.equal(hook("guard", "a", call).status, 0, "a's own change passes");
hook("nudge", "a", { ...call, hook_event_name: "PostToolUse" });
const b = hook("guard", "b", { tool_name: "Write", tool_input: { file_path: file, content: "x" } });
assert.equal(b.status, 2, "session b walks into a's fresh work");
assert.match(b.stderr, /worktree add -b NAME/);
assert.equal(hook("guard", "b", call).status, 0, "b was told once");
writeFileSync(file, "b wrote here anyway\n");
const a = hook("guard", "a", call);
assert.equal(a.status, 2, "and a learns of b at its next call");
assert.match(a.stderr, /changed between this session's tool calls/);
// the older guards still come first
assert.match(hook("guard", "c", { tool_name: "Bash", tool_input: { command: "grep -rn foo ." } }).stderr, /rg -n/);

rmSync(base, { recursive: true, force: true });
console.log("ok - shared_tree_guard");
