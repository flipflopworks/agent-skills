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
