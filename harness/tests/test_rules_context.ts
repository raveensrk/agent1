/**
 * check for rules_context.ts. Run:
 *   node --experimental-strip-types harness/tests/test_rules_context.ts
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import rulesContext, { outputSection, rulesSection, soulSection, trialRules } from "../extensions/rules_context.ts";

const section = rulesSection("# Common\n\n## Working style\n\n- be precise\n");
assert.match(section, /^## Rules \(loaded from ~\/repos\/agent1\/docs\/rules\/README\.md\)/);
assert.match(section, /## Working style/);
assert.match(section, /- be precise/);
assert.match(section, /Read the topic file when the task touches it:/);
assert.match(section, /- agent1\/docs\/rules\/jobs\.md - ETA rules for long-running jobs/);
assert.ok(!section.endsWith("\n\n"), "the section must not end on a blank line");

// nothing to say, nothing appended
assert.equal(rulesSection(""), "");
assert.equal(rulesSection("   \n"), "");

// a trial rule reaches the prompt, and reads after the rules it can override
const trial = "# Experimental rules\n\n## Name\n\nYour name is Optimus Prime.\n";
const both = rulesSection("# Common\n\n- be precise\n", undefined, trial);
const EXP_HEADER = "## Experimental rules (loaded from ~/repos/agent1/docs/rules/experimental.md)";
assert.match(both, new RegExp(EXP_HEADER.replace(/[.()/]/g, "\\$&")), "the trial rules must be injected");
assert.ok(both.includes("Your name is Optimus Prime."), "the trial rule body must arrive verbatim");
assert.ok(both.includes("- be precise"), "docs/rules/README.md must survive alongside it");
assert.ok(
	both.indexOf("## Rules (loaded from") < both.indexOf(EXP_HEADER),
	"docs/rules/README.md reads first so the trial rules can override it above",
);
assert.ok(!both.endsWith("\n\n"), "the section must not end on a blank line");

// an empty or absent experimental.md adds nothing
assert.ok(!rulesSection("# Common\n", undefined, "").includes("Experimental rules"));
assert.ok(!rulesSection("# Common\n", undefined, "  \n").includes("Experimental rules"));

// each new trial rule is its own file, read after experimental.md in the order it imports them
const room = mkdtempSync(join(tmpdir(), "trial-"));
writeFileSync(join(room, "experimental.md"), "old rules\n");
assert.equal(trialRules(join(room, "experimental.md")), "old rules", "no folder is no error");
mkdirSync(join(room, "experimental"));
const imports = "old rules\n\n@experimental/say_hello.md\n@experimental/1.md\n@experimental/gone.md";
writeFileSync(join(room, "experimental.md"), `${imports}\n`);
for (const name of ["1.md", "say_hello.md", "draft.md"]) writeFileSync(join(room, "experimental", name), `rule ${name}\n`);
assert.equal(trialRules(join(room, "experimental.md")), `${imports}\n\nrule say_hello.md\n\nrule 1.md`);
rmSync(room, { recursive: true });

// the file this reads in a real session is the canonical rules file
const common = readFileSync(join(homedir(), "repos/agent1/docs/rules/README.md"), "utf8");
const real = rulesSection(common);
assert.match(real, /## Confirmation/, "docs/rules/README.md's sections must survive verbatim");
assert.match(real, /## Rule files/, "docs/rules/README.md must carry the rules index");
assert.ok(real.includes(common.trim()), "the rules body must be the file itself");
const commonLines = common.trim().split("\n").length;
assert.ok(
	real.split("\n").length > commonLines,
	`expected the whole file (${commonLines} lines) plus the topic list, got ${real.split("\n").length} lines`,
);

// pi gets the reply style whole, after the rules; a missing file adds nothing
assert.equal(outputSection(""), "");
const style = readFileSync(join(homedir(), "repos/agent1/docs/rules/output.md"), "utf8").trim();
let start: ((event: { systemPrompt: string }) => { systemPrompt: string }) | undefined;
rulesContext({ on: (_: string, handler: typeof start) => (start = handler) } as never);
const prompt = start!({ systemPrompt: "BASE" }).systemPrompt;
assert.ok(prompt.startsWith("BASE\n\n## Rules (loaded from"), "the rules append to the prompt");
assert.ok(prompt.endsWith(style), "the reply style arrives whole, last");

// docs/rules/README.md imports SOUL.md, which pi does not expand, so pi gets it whole and once
assert.equal(soulSection(""), "");
const soul = readFileSync(join(homedir(), "repos/agent1/SOUL.md"), "utf8").trim();
assert.equal(prompt.split(soul).length, 2, "the voice arrives whole, once");

// the naming rules are switched off, so nothing offers them
assert.doesNotMatch(real, /naming\.md/);

// and the live trial rules file is the one a real session gets
const experimental = readFileSync(join(homedir(), "repos/agent1/docs/rules/experimental.md"), "utf8");
const live = rulesSection(common, undefined, experimental);
assert.ok(
	live.endsWith(experimental.trim()),
	"the experimental file must arrive whole, as the last thing in the section",
);
assert.ok(
	live.indexOf("## Rules (loaded from") < live.indexOf(EXP_HEADER),
	"ordering holds for the real files too",
);

console.log(
	`rules_context: all checks passed (${real.split("\n").length} lines of rules, ` +
		`${experimental.trim().split("\n").length} of trial rules)`,
);
