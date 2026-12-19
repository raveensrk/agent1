/**
 * check for install_drift. Run:
 *   node --experimental-strip-types harness/tests/test_install_drift.ts
 */
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { check, driftLines, hint, touchesSettings } from "../extensions/install_drift.ts";

// which calls count
assert.ok(touchesSettings("Bash", { command: "jq '.a=1' ~/.claude/settings.json > t && mv t ~/.claude/settings.json" }));
assert.ok(touchesSettings("Bash", { command: "claude plugin disable demo@demo --scope user" }));
assert.ok(touchesSettings("Edit", { file_path: "/home/demo/.claude/settings.json" }));
assert.ok(!touchesSettings("Edit", { file_path: "/home/demo/.claude/settings.local.json.bak" }));
assert.ok(!touchesSettings("Bash", { command: "ls ~/.claude" }));
assert.ok(!touchesSettings("Read", { file_path: "/home/demo/.claude/settings.json" }));
assert.ok(!touchesSettings("Bash", undefined));

// plan parsing keeps only the changes
const plan = "dry run: nothing will change; pass --apply to write\nok        a\nskip      b  not installed\nrun       claude plugin enable demo@demo --scope user\n\n== patch\n";
assert.deepEqual(driftLines(plan), ["run       claude plugin enable demo@demo --scope user"]);
assert.match(hint(driftLines(plan)), /install drift:.*\n  run +claude plugin enable demo@demo/);

// check() against fake installers in ~/tmp
const dir = mkdtempSync(join(homedir(), "tmp", "drift-"));
try {
	const fake = (status: number, out: string) => {
		writeFileSync(join(dir, "install.py"), `#!/bin/sh\nprintf '%s\\n' '${out}'\nexit ${status}\n`);
		chmodSync(join(dir, "install.py"), 0o755);
	};
	fake(1, "run       claude plugin enable demo@demo --scope user");
	assert.deepEqual(check(dir), ["run       claude plugin enable demo@demo --scope user"]);
	fake(0, "ok        a");
	assert.equal(check(dir), null);
	assert.equal(check(join(dir, "missing")), null);
} finally {
	rmSync(dir, { recursive: true, force: true });
}
console.log("install_drift: ok");
