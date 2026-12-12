import fs from "node:fs";
import path from "node:path";
import { run, stampDir } from "./core.mjs";

const MULTIPLIER = { windows: 2, macos: 10 };

function gh(args) {
  const r = run("gh", args);
  return r.status === 0 ? r.stdout.trim() : null;
}

function jobMinutes(repo, id, isPrivate) {
  const out = gh(["api", "--paginate", `repos/${repo}/actions/runs/${id}/jobs?per_page=100`,
    "-q", '.jobs[] | [.started_at, .completed_at, (.labels | join(","))] | @tsv']);
  if (out === null) return null;
  let total = 0;
  for (const line of out ? out.split("\n") : []) {
    const [start, end, labels] = line.split("\t");
    const seconds = (Date.parse(end) - Date.parse(start)) / 1000;
    if (!(seconds > 0)) continue;
    const os = Object.keys(MULTIPLIER).find((k) => labels.toLowerCase().includes(k));
    total += Math.ceil(seconds / 60) * (isPrivate && os ? MULTIPLIER[os] : 1);
  }
  return total;
}

export function actionsUsage(repo, isPrivate, since) {
  const out = gh(["api", "--paginate", `repos/${repo}/actions/runs?per_page=100&created=>=${since}`,
    "-q", '.workflow_runs[] | [.id, .path, .status, .created_at] | @tsv']);
  if (out === null) return null;
  const cacheFile = path.join(stampDir(), "actions-minutes.json");
  const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, "utf8")) : {};
  const runs = [];
  for (const line of out ? out.split("\n") : []) {
    const [id, file, status, created] = line.split("\t");
    if (status !== "completed") continue;
    if (!(id in cache)) {
      const minutes = jobMinutes(repo, id, isPrivate);
      if (minutes === null) continue;
      cache[id] = minutes;
    }
    runs.push({ workflow: path.basename(file), created, minutes: cache[id] });
  }
  fs.writeFileSync(cacheFile, `${JSON.stringify(cache)}\n`);
  runs.sort((a, b) => b.created.localeCompare(a.created));
  return runs;
}

export function checkActionsBudget(cfg, now = new Date()) {
  const budget = cfg.actionsBudget;
  if (!budget) return [];
  const info = gh(["repo", "view", "--json", "nameWithOwner,visibility", "-q", '.nameWithOwner + " " + .visibility']);
  if (!info) {
    console.log("Actions budget: skipped (gh could not read the repository)");
    return [];
  }
  const [repo, visibility] = info.split(" ");
  const since = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const runs = actionsUsage(repo, visibility !== "PUBLIC", since);
  if (!runs) {
    console.log("Actions budget: skipped (gh could not list the workflow runs)");
    return [];
  }
  return budgetWarnings(budget, runs);
}

export function budgetWarnings(budget, runs) {
  const warnings = [];
  const total = runs.reduce((sum, r) => sum + r.minutes, 0);
  const lines = [`this month ${total} billed min${budget.monthly ? ` (budget ${budget.monthly})` : ""}`];
  if (budget.monthly && total > budget.monthly) {
    warnings.push(`GitHub Actions used ${total} billed minutes this month, over the budget of ${budget.monthly}`);
  }
  for (const [workflow, limit] of Object.entries(budget)) {
    if (workflow === "monthly") continue;
    const last = runs.find((r) => r.workflow === workflow);
    if (!last) continue;
    lines.push(`${workflow} last run ${last.minutes} (budget ${limit})`);
    if (last.minutes > limit) {
      warnings.push(`${workflow} took ${last.minutes} billed minutes on its last run, over its budget of ${limit}`);
    }
  }
  console.log(`\nActions budget: ${lines.join("; ")}`);
  for (const w of warnings) console.log(`WARNING: ${w}`);
  return warnings;
}
