/**
 * check for git_squash.ts. Run:
 *   timeout 180 node --experimental-strip-types harness/tests/test_git_squash.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { GIT_COMMIT } from "../hook.ts";
import { CONFIG_PATH, fixupHint, jobHint, lastIds, backupRefs, readEnabled, readMode, refExists, reportHint, readRule, ruleSection, squashSwitch } from "../extensions/git_squash.ts";

const dir = mkdtempSync(join(homedir(), "tmp/git-squash-test-"));
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
assert.equal(readMode(join(dir, "absent.json")), "off", "default is off");
writeFileSync(join(dir, "broken.json"), "{not json");
assert.equal(readMode(join(dir, "broken.json")), "off");
writeFileSync(join(dir, "old_on.json"), '{"enabled": true}');
assert.equal(readMode(join(dir, "old_on.json")), "auto", "old on reads as auto");
writeFileSync(join(dir, "old_off.json"), '{"enabled": false}');
assert.equal(readMode(join(dir, "old_off.json")), "off", "old off reads as off");

const sw = join(dir, "switch.json");
assert.match(squashSwitch("off", sw) ?? "", /: off - rule found/);
assert.equal(readEnabled(sw), false);
assert.match(squashSwitch("ask", sw) ?? "", /: ask - /);
assert.equal(readEnabled(sw), true);
assert.match(squashSwitch("on", sw) ?? "", /: auto - /, "on means auto");
assert.match(squashSwitch("", sw) ?? "", /: auto - /, "a bare call shows state");
assert.equal(squashSwitch("bogus", sw), null);

const live = readRule();
assert.ok(live.startsWith("## Git squash suggestions"), live.slice(0, 40));
assert.match(live, /A fixup/);
assert.match(live, /A finished job/);
assert.match(ruleSection(live), /^## Git squash rules \(loaded from /);
assert.match(ruleSection(live, "x", "ask"), /Mode: ask\./);
assert.match(live, /Auto mode: failures and lessons/);
assert.match(live, /Undo: git reset --hard refs\/backup\/squash-/);
assert.equal(ruleSection(""), "");
assert.ok(CONFIG_PATH.endsWith(".local/state/agent1/git_squash.json"));

// the fixup test, on an invented repo
const repo = mkdtempSync(join(homedir(), "tmp/git-squash-repo-"));
process.on("exit", () => rmSync(repo, { recursive: true, force: true }));
const g = (...a: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=Demo", "-c", "user.email=demo@example.com", ...a]);
g("init", "-q");
writeFileSync(join(repo, "a.txt"), "1\n");
g("add", "."); g("commit", "-qm", "fix: root");
assert.equal(fixupHint(repo), "", "a root commit has no target");
writeFileSync(join(repo, "a.txt"), "2\n"); g("commit", "-qam", "feat: two");
assert.equal(fixupHint(repo), "", "a feat message is no fixup");
writeFileSync(join(repo, "a.txt"), "3\n"); g("commit", "-qam", "fix typo");
assert.match(fixupHint(repo, "ask"), /is a fixup of \w+ feat: two.*asking/);
assert.match(fixupHint(repo, "auto"), /Mode auto: .*squash the two now/);
writeFileSync(join(repo, "b.txt"), "x\n"); g("add", "."); g("commit", "-qm", "fix typo");
assert.equal(fixupHint(repo), "", "different files: no fixup");

assert.equal(lastIds(repo, 3).length, 3, "one call can make 3 commits");
assert.equal("git commit -m a && git commit -m b".match(new RegExp(GIT_COMMIT.source, "g"))?.length, 2);

// the finished-job test: two unpushed commits remind, a squash offer or one commit does not
const ids = ["HEAD~1", "HEAD"].map((r) => execFileSync("git", ["-C", repo, "rev-parse", r], { encoding: "utf8" }).trim());
assert.match(jobHint(repo, ids, "Done.", "ask"), /made 2 unpushed commits.*asking/);
assert.match(jobHint(repo, ids, "Done.", "auto"), /Mode auto: .*squash each group/);
assert.equal(jobHint(repo, ids, "Shall I squash these?"), "", "an offer already made");
assert.equal(jobHint(repo, ids.slice(1), "Done."), "", "one commit is no job to squash");
assert.equal(jobHint(repo, ["0000000000000000000000000000000000000000", ids[1]], "Done."), "", "a gone commit is dropped");

assert.equal(refExists(repo, "refs/backup/squash-none"), false, "a named ref that was never saved");
execFileSync("git", ["-C", repo, "update-ref", "refs/backup/squash-real", "HEAD"]);
assert.equal(refExists(repo, "refs/backup/squash-real"), true);

// the report check: a backup ref marks a squash, the reply must carry both lines
assert.deepEqual(backupRefs("git update-ref refs/backup/squash-abc1234 HEAD && git reset --soft HEAD~1"), ["refs/backup/squash-abc1234"]);
assert.deepEqual(backupRefs("git log refs/backup/squash-abc1234"), [], "a read is no squash");
assert.deepEqual(backupRefs('node -e \'f("git update-ref refs/backup/squash-abc1234 HEAD")\''), [], "quoted text is no squash");
assert.deepEqual(backupRefs("cd x && git -C ~/r update-ref refs/backup/squash-a1 HEAD"), ["refs/backup/squash-a1"]);
const ok = "Squashed 2 commits (aaa, bbb) into ccc.\nUndo: git reset --hard refs/backup/squash-abc1234";
assert.equal(reportHint(["refs/backup/squash-abc1234"], ok), "");
assert.match(reportHint(["refs/backup/squash-abc1234"], "Done."), /does not report the squash/);
assert.doesNotMatch(reportHint(["refs/backup/squash-abc1234"], "Done."), /diff/, "a commit's diff is never shown (experimental.md)");
assert.match(reportHint(["refs/backup/squash-abc1234"], "Undo: git reset --hard refs/backup/squash-abc1234"), /does not report/, "Squashed line missing");
assert.match(reportHint(["refs/backup/squash-abc1234", "refs/backup/squash-def5678"], ok), /squash-def5678 but/, "one of two missing");

for (const c of ["git commit -m x", "git -C ~/x commit", "cd x && git commit -qam y"]) assert.match(c, GIT_COMMIT, c);
for (const c of ["git log --grep commit", "git show HEAD # commit", "echo commit"]) assert.doesNotMatch(c, GIT_COMMIT, c);

console.log(`git_squash ok: switch, ${live.length} chars of rule`);
