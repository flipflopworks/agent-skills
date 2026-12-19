import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const GUARD = path.join(ROOT, "tasks", "baseline", "guard");
const SHARED_HOOK = path.join(ROOT, "lib", "cloud", "mise-cloud.sh");

const SKILL = (ref) => `source = "github:owner/agent-skills"\npath = "skills/release"\nref = "${ref}"\n`;
const A = "a".repeat(40);
const B = "b".repeat(40);

function repo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guard-"));
  spawnSync("git", ["init", "--quiet", dir]);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  spawnSync("git", ["add", "-A"], { cwd: dir });
  return dir;
}

function guard(dir) {
  const r = spawnSync("node", [GUARD], { cwd: dir, encoding: "utf8" });
  return { ok: r.status === 0, out: `${r.stdout}${r.stderr}` };
}

test("mise-lock passes when every skill is locked at its ref", () => {
  const dir = repo({
    "mise.toml": `[tools]\nnode = "26.15.0"\n\n[skills.release]\n${SKILL(A)}`,
    "mise.lock": `lockfile_version = 6\n\n[[skills.release]]\n${SKILL(A)}commit = "${A}"\n\n[tools]\n`,
  });
  assert.equal(guard(dir).ok, true);
});

test("mise-lock fails on a skill locked at another ref", () => {
  const dir = repo({
    "mise.toml": `[skills.release]\n${SKILL(B)}`,
    "mise.lock": `[[skills.release]]\n${SKILL(A)}`,
  });
  const r = guard(dir);
  assert.equal(r.ok, false);
  assert.match(r.out, /mise-lock: mise\.lock: skill release is locked at another source, path or ref/);
});

test("mise-lock fails on a skill missing from the lockfile", () => {
  const dir = repo({
    "mise.toml": `[skills.release]\n${SKILL(A)}\n[skills.baseline]\n${SKILL(A)}`,
    "mise.lock": `[[skills.release]]\n${SKILL(A)}`,
  });
  const r = guard(dir);
  assert.equal(r.ok, false);
  assert.match(r.out, /skill baseline is not locked/);
  assert.doesNotMatch(r.out, /skill release/);
});

test("mise-lock is skipped without a lockfile", () => {
  assert.equal(guard(repo({ "mise.toml": `[skills.release]\n${SKILL(A)}` })).ok, true);
});

test("cloud-hook passes on a verbatim copy and fails on a changed one", () => {
  const hook = fs.readFileSync(SHARED_HOOK, "utf8");
  assert.equal(guard(repo({ ".claude/hooks/mise-cloud.sh": hook })).ok, true);
  const r = guard(repo({ ".claude/hooks/mise-cloud.sh": `${hook}# local edit\n` }));
  assert.equal(r.ok, false);
  assert.match(r.out, /cloud-hook: \.claude\/hooks\/mise-cloud\.sh: differs/);
});

test("cloud-hook is skipped in a repo without the hook", () => {
  assert.equal(guard(repo({ "README.md": "x\n" })).ok, true);
});

test("mise-lock pairs mise.<env>.toml with mise.<env>.lock", () => {
  const dir = repo({
    "mise.mobile.toml": `[skills.release]\n${SKILL(B)}`,
    "mise.mobile.lock": `[[skills.release]]\n${SKILL(A)}`,
  });
  const r = guard(dir);
  assert.equal(r.ok, false);
  assert.match(r.out, /mise-lock: mise\.mobile\.lock: skill release is locked at another source/);
});

const PNPM = (version, workspace) => ({
  "mise.toml": `[tools]\npnpm = "${version}"\n`,
  "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
  ...(workspace === undefined ? {} : { "pnpm-workspace.yaml": workspace }),
});

test("release-age takes pnpm's own default of a day from pnpm 11 on", () => {
  assert.equal(guard(repo(PNPM("12.28.0"))).ok, true);
  assert.equal(guard(repo(PNPM("11.0.0", "packages:\n  - web\n"))).ok, true);
  const r = guard(repo(PNPM("10.16.0")));
  assert.equal(r.ok, false);
  assert.match(r.out, /release-age: pnpm-workspace\.yaml: no minimumReleaseAge and pnpm older than 11/);
});

test("release-age fails on a lower setting, in nested pnpm projects too", () => {
  const nested = { "infra/pnpm-lock.yaml": "", "infra/pnpm-workspace.yaml": "minimumReleaseAge: 60\n" };
  const r = guard(repo({ ...PNPM("12.28.0"), ...nested }));
  assert.equal(r.ok, false);
  assert.match(r.out, /release-age: infra\/pnpm-workspace\.yaml: minimumReleaseAge is 60/);
  assert.doesNotMatch(r.out, /release-age: pnpm-workspace\.yaml/);
});

test("release-age honours an allow entry in .config/guard.json", () => {
  const allow = JSON.stringify({ allow: { "release-age": ["pnpm-workspace.yaml"] } });
  assert.equal(guard(repo({ ...PNPM("10.16.0"), ".config/guard.json": allow })).ok, true);
});

// Built from parts so that guard does not flag this file.
const ONLY = `describe${".only"}('x', () => {});\n`;

test("focused-test reads JavaScript and TypeScript test files only", () => {
  assert.equal(guard(repo({ "tests/fixture.md": ONLY, "tool.go": "t.Skip()\n" })).ok, true);
  const names = ["tests/a.mjs", "src/a.test.ts", "web/a.spec.tsx", "src/__tests__/a.js", "a_test.mjs", "test-a.js"];
  for (const name of names) {
    const r = guard(repo({ [name]: ONLY }));
    assert.equal(r.ok, false, name);
    assert.match(r.out, /focused-test/);
  }
  assert.equal(guard(repo({ "src/a.test.ts": `${"x"}test('x', () => {});\n` })).ok, false);
});

const WORKFLOW = (indent, timeout) => {
  const i = " ".repeat(indent);
  const lines = [
    "on: workflow_dispatch",
    "jobs:",
    `${i}build:`,
    `${i}${i}runs-on: ubuntu-latest`,
    ...(timeout ? [`${i}${i}timeout-minutes: 10`] : []),
    `${i}${i}steps:`,
    `${i}${i}${i}- run: echo`,
    `${i}${i}${i}  timeout-minutes: 1`,
    `${i}call:`,
    `${i}${i}uses: ./.github/workflows/other.yml`,
  ];
  return `${lines.join("\n")}\n`;
};

test("job-timeout finds jobs at any indentation and skips reusable-workflow calls", () => {
  for (const indent of [2, 4]) {
    assert.equal(guard(repo({ ".github/workflows/build.yml": WORKFLOW(indent, true) })).ok, true, `indent ${indent}`);
    const r = guard(repo({ ".github/workflows/build.yml": WORKFLOW(indent, false) }));
    assert.equal(r.ok, false, `indent ${indent}`);
    assert.match(r.out, /job-timeout: \.github\/workflows\/build\.yml: job\(s\) without timeout-minutes: build$/m);
  }
});

const DEPLOY = (name, key) =>
  `name: ${name}\non:\n  push:\n    branches: [release]\n  workflow_dispatch:\n` +
  `concurrency:\n  group: deploy\n  cancel-in-progress: false\njobs:\n  deploy:\n    runs-on: ubuntu-latest\n` +
  `    timeout-minutes: 10\n    steps:\n      - run: deploy\n        env:\n          KEY: \${{ ${key} }}\n`;

test("workflow shape: deploy.yml shared shape, no GitHub secrets", () => {
  assert.equal(guard(repo({ ".github/workflows/deploy.yml": DEPLOY("deploy", "vars.POSTHOG_KEY") })).ok, true);
  const r = guard(repo({ ".github/workflows/deploy.yml": DEPLOY("Deploy to Hosting", "secrets.POSTHOG_KEY") }));
  assert.match(r.out, /workflow-secrets: .*reads GitHub secrets \(POSTHOG_KEY\)/);
  assert.match(r.out, /deploy-shape: .*missing the shared deploy shape: name: deploy$/m);
  assert.equal(guard(repo({ ".github/workflows/deploy.yml": DEPLOY("deploy", "secrets.GITHUB_TOKEN") })).ok, true);
});

const DEPENDABOT = (interval, security) =>
  "version: 2\nupdates:\n" +
  ["npm", "github-actions"].map((e) => `  - package-ecosystem: ${e}\n    directory: /\n    schedule:\n` +
    `      interval: ${interval}\n    groups:\n` +
    (security ? "      security:\n        applies-to: security-updates\n        patterns: [\"*\"]\n" : "") +
    "      all:\n        patterns: [\"*\"]\n").join("");

test("dependabot: monthly, with a security group per ecosystem", () => {
  assert.equal(guard(repo({ ".github/dependabot.yml": DEPENDABOT("monthly", true) })).ok, true);
  const r = guard(repo({ ".github/dependabot.yml": DEPENDABOT("weekly", false) }));
  assert.match(r.out, /dependabot: .*interval weekly: use monthly/);
  assert.match(r.out, /dependabot: .*2 ecosystem\(s\) without a security group/);
  const inline = DEPENDABOT("monthly", true).replace("schedule:\n      interval: monthly", "schedule: { interval: weekly }");
  assert.match(guard(repo({ ".github/dependabot.yml": inline })).out, /interval weekly: use monthly/);
});

test("agent-notes: AGENTS.md is a short index and CLAUDE.md only imports it", () => {
  const base = { ".config/release.json": "{}", ".config/security-review.md": "x\n" };
  const good = { ...base, "AGENTS.md": "# x\n", "CLAUDE.md": "@AGENTS.md\n" };
  assert.equal(guard(repo(good)).ok, true);
  assert.match(guard(repo(base)).out, /agent-notes: AGENTS\.md: missing/);
  const long = guard(repo({ ...good, "AGENTS.md": "x\n".repeat(151), "CLAUDE.md": "# notes\n" })).out;
  assert.match(long, /agent-notes: AGENTS\.md: 151 lines, over 150/);
  assert.match(long, /agent-notes: CLAUDE\.md: should hold only @AGENTS\.md/);
});

const INFRA = { "infra/Pulumi.yaml": "name: x\nruntime: nodejs\n", "infra/stack.test.ts": "" };

test("infra-tests finds the infra task in a pre-submit file task", () => {
  const gate = "#!/usr/bin/env bash\nexport GATE=1\nmise run infra:check\n";
  assert.equal(guard(repo({ ...INFRA, "mise-tasks/pre-submit": gate })).ok, true);
  const included = { ...INFRA, "mise.toml": '[task_config]\nincludes = ["tasks"]\n', "tasks/pre-submit": gate };
  assert.equal(guard(repo(included)).ok, true);
  const r = guard(repo({ ...INFRA, "mise-tasks/pre-submit": "#!/usr/bin/env bash\nexport GATE=1\nmise run test\n" }));
  assert.equal(r.ok, false);
  assert.match(r.out, /infra-tests: mise\.toml: pre-submit does not run an infra task/);
});

test("infra-tests accepts Go and Python Pulumi tests", () => {
  const gate = { "mise.toml": '[tasks.pre-submit]\nenv = { GATE = "1" }\nrun = "mise run infra:test"\n' };
  assert.equal(guard(repo({ ...gate, "infra/Pulumi.yaml": "", "infra/main_test.go": "" })).ok, true);
  assert.equal(guard(repo({ ...gate, "infra/Pulumi.yaml": "", "infra/test_stack.py": "" })).ok, true);
  assert.match(guard(repo({ ...gate, "infra/Pulumi.yaml": "" })).out, /infra-tests: infra\/: no tests/);
});

test("security-headers does not count frame-ancestors * as refusing framing", async () => {
  const http = await import("node:http");
  const headers = {
    "strict-transport-security": "max-age=31536000",
    "content-security-policy": "default-src 'self'; frame-ancestors *",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  };
  const server = http.createServer((_, res) => res.writeHead(200, headers).end("ok"));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const script = path.join(ROOT, "tasks", "baseline", "security-headers");
  const env = { ...process.env, usage_url: `http://localhost:${server.address().port}/` };
  const { spawn } = await import("node:child_process");
  const out = await new Promise((resolve) => {
    const p = spawn(process.execPath, [script], { env });
    let text = "";
    p.stdout.on("data", (d) => (text += d));
    p.stderr.on("data", (d) => (text += d));
    p.on("close", (code) => resolve({ code, text }));
  });
  server.close();
  assert.equal(out.code, 1);
  assert.match(out.text, /^MISS framing refused/m);
  assert.match(out.text, /^ok +Strict-Transport-Security/m);
  assert.match(out.text, /^(ok|MISS) SPF record/m);
});

test("an allow entry for a file covers its file:line findings", () => {
  const allow = JSON.stringify({ allow: { "focused-test": ["src/a.test.ts"] } });
  assert.equal(guard(repo({ "src/a.test.ts": ONLY, ".config/guard.json": allow })).ok, true);
  assert.equal(guard(repo({ "src/a.test.ts": ONLY, "src/b.test.ts": ONLY, ".config/guard.json": allow })).ok, false);
});

const GATE_TOML = (body) => `[tasks.pre-submit]\n${body}\n`;

test("gate-env wants GATE=1 on pre-submit, with its steps in run", () => {
  assert.equal(guard(repo({ "mise.toml": GATE_TOML('env = { GATE = "1" }\nrun = "mise run a ::: b"') })).ok, true);
  const unset = guard(repo({ "mise.toml": GATE_TOML('run = [{ task = "a" }]') }));
  assert.match(unset.out, /gate-env: pre-submit: does not set GATE=1/);
  const depends = guard(repo({ "mise.toml": GATE_TOML('env = { GATE = "1" }\ndepends = ["a"]') }));
  assert.match(depends.out, /gate-env: pre-submit: lists its steps in depends/);
  assert.equal(guard(repo({ "README.md": "no mise\n" })).ok, true);
});

test("ci-env flags CI in test files, runner configs and pre-submit, not elsewhere", () => {
  // Built from parts, so the guard does not flag this file.
  const NAME = "C" + "I";
  const ok = GATE_TOML('env = { GATE = "1" }\nrun = "true"');
  for (const [name, text] of [
    ["playwright.config.ts", `export default { retries: process.env.${NAME} ? 1 : 0 };\n`],
    ["e2e/a.spec.ts", `if (process.env['${NAME}']) {}\n`],
  ]) {
    const r = guard(repo({ "mise.toml": ok, [name]: text }));
    assert.match(r.out, new RegExp(`ci-env: ${name.replace(".", "\\.")}:1`));
  }
  const inGate = guard(repo({ "mise.toml": GATE_TOML(`env = { GATE = "1" }\nrun = '[ -n "\${${NAME}:-}" ] && x'`) }));
  assert.match(inGate.out, /ci-env: pre-submit/);
  const setup = `${ok}\n[tasks.setup]\nrun = 'if [ -z "\${${NAME}:-}" ]; then x; fi'\n`;
  const elsewhere = { "mise.toml": setup, "scripts/a.mjs": `process.env.${NAME};\n` };
  assert.equal(guard(repo(elsewhere)).ok, true);
  assert.equal(guard(repo({ "mise.toml": ok, "e2e/a.spec.ts": `process.env.${NAME}_TOKEN; process.env.GATE;\n` })).ok, true);
});

test("focused-test catches fixme, and Go skips with no environment condition", () => {
  const fixme = guard(repo({ "e2e/a.spec.ts": `test.${"fixme"}('x', () => {});\n` }));
  assert.match(fixme.out, /focused-test: e2e\/a\.spec\.ts:1/);
  const bare = guard(repo({ "a_test.go": "func TestA(t *testing.T) {\n\tt.Skip(\"later\")\n}\n" }));
  assert.match(bare.out, /focused-test: a_test\.go:2: a skip with no environment condition/);
  const gated = 'func TestA(t *testing.T) {\n\tif os.Getenv("DATA") == "" {\n\t\tt.Skip("DATA not set")\n\t}\n}\n';
  assert.equal(guard(repo({ "a_test.go": gated })).ok, true);
  const short = "func TestA(t *testing.T) {\n\tif testing.Short() {\n\t\tt.SkipNow()\n\t}\n}\n";
  assert.equal(guard(repo({ "a_test.go": short })).ok, true);
});

test("test-placeholder flags test scripts that test nothing", () => {
  for (const script of ["true", "exit 0", 'echo "Error: no test specified" && exit 1']) {
    const r = guard(repo({ "cli/package.json": JSON.stringify({ scripts: { test: script } }) }));
    assert.match(r.out, /test-placeholder: cli\/package\.json/, script);
  }
  assert.equal(guard(repo({ "package.json": JSON.stringify({ scripts: { test: "vitest run" } }) })).ok, true);
  assert.equal(guard(repo({ "package.json": JSON.stringify({ name: "x" }) })).ok, true);
});

test("rules-test wants a rulesTest that pre-submit runs, for any rules file", () => {
  const rules = "rules_version = '2';\n";
  const none = guard(repo({ "infra/firestore.rules": rules }));
  assert.match(none.out, /rules-test: infra\/firestore\.rules: no emulator test/);
  const release = JSON.stringify({ rulesTest: "test:rules" });
  const outside = guard(repo({
    "firestore.rules": rules,
    ".config/release.json": release,
    ".config/security-review.md": "x\n",
    "mise.toml": GATE_TOML('env = { GATE = "1" }\nrun = "mise run check"'),
  }));
  assert.match(outside.out, /rules-test: firestore\.rules: test:rules is not run by pre-submit/);
  const wired = guard(repo({
    "firestore.rules": rules,
    ".config/release.json": release,
    ".config/security-review.md": "x\n",
    "AGENTS.md": "# x\n",
    "mise.toml": GATE_TOML('env = { GATE = "1" }\nrun = "mise run check ::: test:rules"'),
  }));
  assert.equal(wired.ok, true, wired.out);
});

test("secret-argv flags credentials in command arguments, not on stdin or by name", () => {
  const ok = {
    "scripts/api.sh": "#!/bin/bash\n" +
      "curl -H @<(printf 'Authorization: Bearer %s' \"$TOKEN\") \"$URL\"\n" +
      "printf 'Authorization: Bearer %s\\n' \"$TOKEN\" | curl -H @- \"$URL\"\n" +
      "echo \"Authorization: token $TOKEN\" | curl -H @- \"$URL\"\n" +
      "# curl -H \"Authorization: Bearer $TOKEN\"\n" +
      "gcloud run deploy app --secret=$name\n",
    "mise.toml": '[tasks.up]\nrun = "deploy --region=$REGION"\n',
  };
  assert.equal(guard(repo(ok)).ok, true);
  const r = guard(repo({
    "scripts/api.sh": "#!/bin/bash\ncurl -H \"Authorization: Bearer $TOKEN\" \"$URL\"\n" +
      "curl --header \"Authorization:Bearer $(key)\" \"$URL\"\n",
    "mise-tasks/publish": "#!/usr/bin/env bash\nnpm publish --token=\"$NPM_TOKEN\"\n",
    "tasks/notes": "#!/usr/bin/env python3\nprint('--password $X')\n",
    "mise.toml": '[tasks.login]\nrun = "tool login --api-key ${API_KEY}"\n',
    ".github/workflows/build.yml": "jobs:\n  b:\n    steps:\n" +
      "      - run: curl -H 'Authorization: Basic ${{ vars.AUTH }}' https://example.com\n",
  }));
  assert.equal(r.ok, false);
  for (const at of ["scripts/api.sh:2", "scripts/api.sh:3", "mise-tasks/publish:2", "mise.toml:2",
    ".github/workflows/build.yml:4"]) {
    assert.match(r.out, new RegExp(`secret-argv: ${at.replace(/\./g, "\\.")}: a credential .*-H @<\\(printf`));
  }
  assert.doesNotMatch(r.out, /tasks\/notes/);
});

const TAGGED = (check) =>
  "name: tiles\non:\n  workflow_dispatch:\n  push:\n    tags: [\"v*\"]\njobs:\n  release:\n" +
  "    runs-on: ubuntu-latest\n    timeout-minutes: 10\n    steps:\n" +
  (check ? "      - run: git merge-base --is-ancestor \"$GITHUB_SHA\" origin/release\n" : "") +
  "      - uses: google-github-actions/auth@v3\n";

test("tag-release wants a tag workflow to check its commit is on release", () => {
  assert.equal(guard(repo({ ".github/workflows/tiles.yml": TAGGED(true) })).ok, true);
  const r = guard(repo({ ".github/workflows/tiles.yml": TAGGED(false) }));
  assert.equal(r.ok, false);
  assert.match(r.out, /tag-release: \.github\/workflows\/tiles\.yml: .*a tag can point at unreviewed code/);
  const inline = TAGGED(false).replace("  push:\n    tags: [\"v*\"]\n", "  push: { tags: [\"v*\"] }\n");
  assert.match(guard(repo({ ".github/workflows/tiles.yml": inline })).out, /tag-release:/);
  const branches = TAGGED(false).replace("tags:", "branches:").replace("  workflow_dispatch:\n", "  pull_request:\n" +
    "    tags: x\n");
  assert.equal(guard(repo({ ".github/workflows/tiles.yml": branches })).ok, true);
});
