/**
 * check for git_squash.ts. Run:
 *   timeout 180 node --experimental-strip-types harness/tests/test_git_squash.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { GIT_COMMIT } from "../hook.ts";
import { CONFIG_PATH, fixupHint, jobHint, lastIds, readEnabled, readRule, ruleSection, squashSwitch } from "../extensions/git_squash.ts";

const dir = mkdtempSync(join(homedir(), "tmp/git-squash-test-"));
assert.equal(readEnabled(join(dir, "absent.json")), true, "default is on");
writeFileSync(join(dir, "broken.json"), "{not json");
assert.equal(readEnabled(join(dir, "broken.json")), true);

const sw = join(dir, "switch.json");
assert.match(squashSwitch("off", sw) ?? "", /: off - rule found/);
assert.equal(readEnabled(sw), false);
assert.match(squashSwitch("on", sw) ?? "", /: on - /);
assert.match(squashSwitch("", sw) ?? "", /: on - /, "a bare call shows state");
assert.equal(squashSwitch("bogus", sw), null);

const live = readRule();
assert.ok(live.startsWith("## Git squash suggestions"), live.slice(0, 40));
assert.match(live, /A fixup/);
assert.match(live, /A finished job/);
assert.match(ruleSection(live), /^## Git squash rules \(loaded from /);
assert.equal(ruleSection(""), "");
assert.ok(CONFIG_PATH.endsWith(".local/state/agent1/git_squash.json"));

// the fixup test, on an invented repo
const repo = mkdtempSync(join(homedir(), "tmp/git-squash-repo-"));
const g = (...a: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=Demo", "-c", "user.email=demo@example.com", ...a]);
g("init", "-q");
writeFileSync(join(repo, "a.txt"), "1\n");
g("add", "."); g("commit", "-qm", "fix: root");
assert.equal(fixupHint(repo), "", "a root commit has no target");
writeFileSync(join(repo, "a.txt"), "2\n"); g("commit", "-qam", "feat: two");
assert.equal(fixupHint(repo), "", "a feat message is no fixup");
writeFileSync(join(repo, "a.txt"), "3\n"); g("commit", "-qam", "fix typo");
assert.match(fixupHint(repo), /is a fixup of \w+ feat: two/);
writeFileSync(join(repo, "b.txt"), "x\n"); g("add", "."); g("commit", "-qm", "fix typo");
assert.equal(fixupHint(repo), "", "different files: no fixup");

assert.equal(lastIds(repo, 3).length, 3, "one call can make 3 commits");
assert.equal("git commit -m a && git commit -m b".match(new RegExp(GIT_COMMIT.source, "g"))?.length, 2);

// the finished-job test: two unpushed commits remind, a squash offer or one commit does not
const ids = ["HEAD~1", "HEAD"].map((r) => execFileSync("git", ["-C", repo, "rev-parse", r], { encoding: "utf8" }).trim());
assert.match(jobHint(repo, ids, "Done."), /made 2 unpushed commits/);
assert.equal(jobHint(repo, ids, "Shall I squash these?"), "", "an offer already made");
assert.equal(jobHint(repo, ids.slice(1), "Done."), "", "one commit is no job to squash");
assert.equal(jobHint(repo, ["0000000000000000000000000000000000000000", ids[1]], "Done."), "", "a gone commit is dropped");

for (const c of ["git commit -m x", "git -C ~/x commit", "cd x && git commit -qam y"]) assert.match(c, GIT_COMMIT, c);
for (const c of ["git log --grep commit", "git show HEAD # commit", "echo commit"]) assert.doesNotMatch(c, GIT_COMMIT, c);

console.log(`git_squash ok: switch, ${live.length} chars of rule`);
