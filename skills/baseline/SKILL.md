---
name: baseline
description: >-
  The baseline every repository should meet: shared guardrail and site checks, infra tests against mocks, drift
  checks, supply-chain settings, review notes, test and page weight budgets and agent rules. Use when creating a
  repository, when asked to audit or harden one, when adding infra, a deploy, a publishing script, a CI workflow
  or a web page, or when a `guard` or `security-headers` check fails.
---

# Repository baseline

Practices proven in one repository and worth having in all of them. Each item says how to check it and how to
apply it. An item that does not fit a repository is skipped with a one-line reason in its agent notes
(`CLAUDE.md` or `AGENTS.md`), not silently.

## Shared tasks

Include them from this repository, pinned to a commit, next to the release tasks:

```toml
[task_config]
includes = [
  "git::https://github.com/<owner>/agent-skills.git//tasks/release?ref=<sha>",
  "git::https://github.com/<owner>/agent-skills.git//tasks/baseline?ref=<sha>",
]
```

- `mise run guard`: fails on focused or skipped tests left in (`.only`, `.skip`, `.fixme`, `fit`, `xit`, `xtest`)
  in JavaScript and TypeScript test files, Go `t.Skip` with no environment condition just above it, `"test"`
  scripts that test nothing (`true`, `exit 0`, npm's `echo` default), test files, runner configs or `pre-submit`
  that read `CI`, a `pre-submit` that does not set `GATE=1` or lists its steps in `depends`, a rules file
  (`*.rules`) without a `rulesTest` in `.config/release.json` that `pre-submit` runs, tracked files that look like credentials (`.env`, `*.pem`, `*.key`,
  `*-adminsdk-*.json`, `gha-creds-*.json`...), a pnpm project whose `minimumReleaseAge` is under 1440 minutes,
  a releasing repository without `.config/security-review.md`, workflow jobs without `timeout-minutes`, and, when
  `infra/Pulumi.yaml` exists, infra without tests, a `pre-submit` that runs no `infra` task, and a releasing
  repository without `infraDrift`. It also fails on a `[skills.*]` entry of `mise.toml` (or `mise.<env>.toml`)
  that its lockfile does not hold at the same source, path and ref (`mise install --locked` refuses the whole
  install then; run `mise lock`), and on a `.claude/hooks/mise-cloud.sh` that is not a verbatim copy of
  `lib/cloud/mise-cloud.sh` at the pinned ref. Run it in `pre-submit`.
- The guard reads the repository's shape instead of assuming one: every `pnpm-lock.yaml` or
  `pnpm-workspace.yaml` directory is checked, and a missing `minimumReleaseAge` counts as pnpm's own default (1440
  from pnpm 11, 0 before); test files are the union of the runners' default patterns; jobs are found at any
  indentation; `pre-submit` may be a `mise.toml` table or a file task; infra tests may be TypeScript, Go or
  Python. Its fixed names (`pre-submit`, `infra/`, `.config/release.json`) are the ones the release tasks use.
  Each constant names its source in the script.
- One mechanism for exceptions: a path the repository deliberately keeps goes in `.config/guard.json` as
  `{"allow": {"<rule>": ["<path or prefix>"]}}` (rules: `secret-file`, `focused-test`, `ci-env`,
  `test-placeholder`, `gate-env`, `rules-test`, `release-age`, `review-notes`, `infra-tests`, `infra-drift`,
  `mise-lock`, `cloud-hook`, `job-timeout`), with the reason in the
  agent notes. The repository's own values (budgets, URLs, task names) stay in its own config and tasks.
- `mise run security-headers -- <url>`: fetches the live site and checks HSTS (a year or more, the preload
  list's minimum), a Content-Security-Policy, framing refused (`frame-ancestors *` does not count), `nosniff`, a
  Referrer-Policy, and the domain's SPF and DMARC records (DMARC may come from the parent domain, as RFC 7489
  allows; skipped on shared hosting domains such as `web.app` or `github.io`). Run it after a deploy that
  touches headers or DNS, and wrap it in a repo task with the site's URL (`site:headers`). It reads public data,
  so a cloud session can run it.

## Checklist

1. **Supply chain.** pnpm waits a day before installing a new version: `minimumReleaseAge: 1440` in
   `pnpm-workspace.yaml`, pnpm's default from version 11 (most poisoned releases are pulled within hours;
   [pnpm](https://pnpm.io/supply-chain-security)). Write it out anyway, so an older pnpm keeps it too. CI installs with
   `--frozen-lockfile --ignore-scripts` where install scripts are not needed. Tools pinned in `mise.toml` with
   `mise.lock` checksums; GitHub Actions pinned by commit SHA.
2. **Review notes.** `.config/security-review.md` tells the release review what the product handles (personal
   data, payments, logs with legal retention), who may do what, and which decisions are deliberate, so the review
   neither misses a real risk nor flags a decision again. Owner decisions go there with a date.
3. **Infra tests against mocks.** The infra program runs against mocked providers in `pre-submit` (no cloud, no
   credentials) and asserts security facts: no service account keys, grants as single members (no binding that
   replaces a whole member list), workload identity limited to the release branch and the right workflow, roles
   no wider than the project, nothing public that should not be. Coarse tests, one per fact, plus a happy path.
4. **Drift check.** A task that fails when the cloud no longer matches the infra state, for example
   `pulumi refresh --preview-only --expect-no-changes --stack <stack>`, named `infra:drift`. Set
   `"infraDrift": "infra:drift"` in `.config/release.json`: the release check runs it on the laptop before the
   infra preview (cloud sessions hold no infra credentials and skip it).
5. **Security headers and mail records.** The hosting config sets the headers `security-headers` checks; a domain
   that sends no mail publishes `v=spf1 -all` and `v=DMARC1; p=reject`.
6. **Budgets in tests.** Where speed or memory matters, the test states the limit and fails past it
   ("longest gap 277 ms, want < 1261"), so a slowdown fails like a bug instead of being noticed later. Measure
   what users feel: time to first result, longest blocking gap, peak memory, bundle size.
7. **Page weight budget.** A web app has a check, in `pre-submit` or the release check, that fails when a page's
   first-load JavaScript passes its budget: the gzip size of the scripts the browser fetches before the first
   interaction, for every public page and every signed-in screen. Trim before setting it: load analytics after
   the page starts, or use the SDK's slim build with only the extensions in use; mark internal packages
   `"sideEffects": false` so a barrel import does not drag schema libraries into the browser; split routes; prefer
   native HTML (`<details>`) to heavy widgets. Then set the budget a little above the trimmed weight and raise it
   only on purpose, in the commit that needs it. The ceiling is 365 KB per page: the compressed JavaScript that fits a
   3 s load on a budget Android phone
   ([The Performance Inequality Gap, 2024](https://infrequently.org/2024/01/performance-inequality-gap-2024/)); a
   heavier screen is skipped with its reason and a plan to trim in the agent notes.
8. **Publishing scripts tested against a stand-in.** A script that uploads, tags or publishes runs in a test
   against a local stand-in for the service (a fake storage API, a temporary bare git remote) before it is
   trusted with the real one.
9. **Deploy only reviewed code.** Anything the infra program bundles or uploads (function code, job code) is
   built from a clean checkout of a reviewed ref (`origin/main` or `origin/release`), checked in code, so a dirty
   laptop tree cannot reach production.
10. **Minimal GitHub Actions.** GitHub only deploys: no workflow on pushes to `main` or on pull requests, tests
    run on the laptop or a cloud session (`release` skill). Every job has `timeout-minutes` of about twice its
    usual time; without it a hung job runs until GitHub's 360-minute default. Every product's workflows share one
    shape, so a reader of one can read them all:
    - `deploy.yml`, named `deploy`: on push to `release` plus `workflow_dispatch` (redeploys the tip), jobs gated
      on `refs/heads/release`, one `concurrency` group `deploy` without cancelling, no caches. A build job with no
      Google token scans (`mise run scan "$BEFORE"`), installs and builds, and uploads an artifact; the deploy job,
      in the `production` environment with `id-token: write`, downloads it, installs only the deploy CLI (from
      `mise.lock`, no install scripts), authenticates, deploys and smoke-tests with retries. Anything the deploy
      CLI would otherwise learn by loading dependency code (a Firebase functions manifest, `functions.yaml`) is
      written in the build job. Top comment: what triggers it, that it runs no tests, and which job holds the token.
    - `infra.yml`, named `infra`: the escape hatch for when the laptop is away. `workflow_dispatch` only, run by the
      owner on `release`, one job in the `infra` environment: plugins installed before any credential, preview,
      then up of that plan; a plan that deletes or replaces stops unless started with `allow-replace`.
    - A workflow started by a pushed tag first checks that the tag's commit is on `release` (`git merge-base
      --is-ancestor "$GITHUB_SHA" origin/release`), before any credential: anyone who can push a tag could
      otherwise publish unreviewed code.
    - GitHub holds no secrets, only `vars` with the same names everywhere: `GCP_PROJECT_ID`,
      `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_DEPLOY_SERVICE_ACCOUNT`, `POSTHOG_KEY`, `POSTHOG_HOST`.
11. **Short agent notes in AGENTS.md.** `AGENTS.md` at the root is the one set of agent notes, read by any coding
    tool; `CLAUDE.md` holds only `@AGENTS.md` (Claude Code reads `AGENTS.md` by itself only when no `CLAUDE.md`
    sits in the folder or a parent; [memory docs](https://code.claude.com/docs/en/memory)). `AGENTS.md` is an
    index of about 100 lines, at most 150: what the repo is, the everyday commands, the rules every session must
    follow, and links into `docs/` for the rest. Plain links load nothing until read; `@` imports load at once.
    State no values that go stale; point to the file that holds them. Nested folders follow the same shape.
12. **The gate.** `pre-submit` runs every test tier the repository has and sets `GATE=1` (`env = { GATE = "1" }`,
    steps in `run`: `mise run a ::: b` keeps them parallel; a task's env does not reach its `depends`). Tests read
    `GATE`, never `CI`, which nothing sets on a laptop or in a cloud session. Under `GATE=1`: Playwright retries once
    with `failOnFlakyTests`, keeps traces on failure and sets `forbidOnly`; a test that needs a missing capability
    (browser, Java, emulator) fails instead of skipping. Outside it, a skip prints its reason. `setup` installs
    everything the gate needs, Playwright's browser included. Every rules file has an emulator test with an allow
    and a deny case per path ([rules unit tests](https://firebase.google.com/docs/rules/unit-tests)). E2E is
    hermetic: third parties stubbed, unmatched requests aborted. Full standard: metarepo `docs/testing.md`.
13. **Secrets in Secret Manager only.** Every secret value (API key, token, password, signing or webhook secret)
    lives in GCP Secret Manager in the product's project: none in the repo (not even encrypted), in GitHub Actions
    `secrets`, in Pulumi config (`secure:`) or in an agent environment. Pulumi declares the secret, and either a
    placeholder version whose later changes it ignores, or no version at all, with values added by hand
    (`gcloud secrets versions add`) so they never enter Pulumi state; code and functions read it at runtime. A
    secret or token never goes in a command's arguments, which any local process can read: pass it on stdin or in a
    file (`curl -H @<(printf 'Authorization: Bearer %s' "$TOKEN")`). CI
    reaches Google with Workload Identity Federation, never a key file. Public identifiers (PostHog project key,
    Firebase web config) go in GitHub `vars`. Pulumi state sits in the product's own GCS bucket with a Cloud KMS
    secrets provider (`backend.url: gs://...`, `secretsprovider: gcpkms://...`), not Pulumi Cloud: no Pulumi token
    anywhere.
    Runbook: metarepo `docs/infra-state.md`.
14. **A folder and a protected project per product.** The product's infra program declares its own Google Cloud
    folder (`deletionProtection: true`) and creates or imports its projects in it (`folderId`, `deletionPolicy:
    PREVENT`, `protect`), so moving or deleting a product is a reviewed change in its own repository. Org-wide
    policies (no service account keys, uniform and non-public buckets, no default network) live in the shared
    infra; a product that needs an exception asks for a folder-level one there, with the reason. Every project
    that a workflow names as its quota project enables the APIs the run calls (Cloud KMS for the state key).
15. **Quiet Dependabot.** Version updates `monthly`, grouped (minor and patch together, or by family), with a
    `cooldown` of a day; a `security` group with `applies-to: security-updates` and `patterns: ["*"]` in every
    ecosystem, so security fixes arrive as one pull request. Each run costs Actions minutes.
16. **Health checked from outside.** Every public endpoint of a product (site, API health route) has an uptime
    check from several regions with an alert to the owner, declared in infra (the shared infra may hold them for
    all products). Tests prove a release works; only an outside check notices when it stops working later.
17. **Known cost.** The billing account exports detailed usage cost to BigQuery and has a budget alert, so cost
    per project and service can be reviewed monthly and a runaway job is noticed in days, not at the invoice.
    The export is turned on in the console (no API); its dataset lives in the shared infra.

## Auditing a repository

1. Run `mise run guard` and fix or record each finding.
2. Walk the checklist; for each item note present, missing or not applicable, with the file that shows it.
3. Apply the missing items in small commits, each with its test or check, then `mise run pre-submit`.
4. Record what was skipped and why in the agent notes.
