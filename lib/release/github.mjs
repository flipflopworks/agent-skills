import { Blocked, fetchOrigin, git, gitOk, pushCheck, pushRef, remoteSha, run, step } from "./core.mjs";
import { checkActionsBudget } from "./budget.mjs";

const WORKFLOW = "release.yml";

function gh(args) {
  const r = run("gh", args);
  if (r.status !== 0) throw new Blocked(`gh ${args.slice(0, 3).join(" ")} failed: ${r.stderr.trim().slice(0, 300)}`);
  return r.stdout.trim();
}

function sleep(seconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, seconds * 1000);
}

export function landQueueFirst() {
  const branch = git("branch", "--show-current");
  const mainSha = remoteSha("main");
  if (branch !== "queue" || git("status", "--porcelain")) return;
  const head = git("rev-parse", "HEAD");
  if (head === mainSha || !gitOk("merge-base", "--is-ancestor", mainSha, head)) return;
  pushCheck(head, mainSha);
  pushRef(head, "main");
  git("fetch", "--quiet", "origin");
}

export function releaseFromGitHub(cfg, { fromQueue, wait }) {
  fetchOrigin();
  if (fromQueue) landQueueFirst();
  const sha = remoteSha("main");
  const released = remoteSha("release");
  if (sha === released) {
    console.log("origin/release is already at origin/main; nothing to release");
    return;
  }
  const repo = gh(["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]);
  step(`Start the release workflow for ${sha.slice(0, 7)} (${repo})`);
  const since = new Date(Date.now() - 5000).toISOString();
  gh(["api", "-X", "POST", `repos/${repo}/actions/workflows/${WORKFLOW}/dispatches`, "-f", "ref=main", "-f",
    `inputs[sha]=${sha}`]);
  let runInfo = null;
  for (let i = 0; i < 30 && !runInfo; i++) {
    sleep(4);
    const out = gh(["api", `repos/${repo}/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&per_page=5`,
      "-q", `[.workflow_runs[] | select(.created_at >= "${since.slice(0, 19)}Z")][0] | [.id, .html_url] | @tsv`]);
    if (out) runInfo = out.split("\t");
  }
  if (!runInfo) throw new Blocked("the release workflow did not start; check the Actions tab");
  const [id, url] = runInfo;
  console.log(`Release run: ${url}`);
  if (!wait) return;
  let status = "";
  let conclusion = "";
  while (status !== "completed") {
    sleep(20);
    [status, conclusion] = gh(["api", `repos/${repo}/actions/runs/${id}`, "-q", "[.status, .conclusion] | @tsv"])
      .split("\t");
  }
  if (conclusion !== "success") throw new Blocked(`the release run ended ${conclusion}: ${url}`);
  console.log(`\nReleased ${sha.slice(0, 7)}: the gate passed and production is deployed.`);
  checkActionsBudget(cfg);
}
