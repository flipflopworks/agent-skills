---
name: release
description: >-
  Move work from local main to origin/main and from main to a release branch, each behind security checks
  (secrets, dependency advisories, code patterns, workflows, infra preview, a Claude review), with the mise tasks
  push, release and release-setup. Use whenever work is ready to leave the machine, to publish or release, when a
  push to main or release is refused, or when a check blocks.
---

# Release: main, release

Agents commit to local `main` and never push `main` or `release` by hand.

| Branch | Moves by | Check |
|---|---|---|
| local `main` | commits, or `wt merge main` from a worktree branch | `pre-submit` |
| `origin/main` | `mise run push`: fast-forward to local `main` | push check |
| `release` | `mise run release`: fast-forward to `origin/main` | release check |

A push to `release` deploys (or `mise run release` runs the deploy task, per `.config/release.json`). `release` is
always an ancestor of `origin/main`, and `origin/main` of local `main`. The pre-push hook refuses a plain `git push`
of `main` or `release` that has not passed its check.

## Tasks

- `mise run release-setup`: once per clone. Installs the pre-push hook; a clone that still has the old `queue`
  branch gets it moved into `main` (fast-forward) and deleted.
- `mise run push`: on local `main`, with a clean tree. Fast-forwards to `origin/main` first when only GitHub moved
  (a merged Dependabot PR), runs `pre-submit` and gitleaks over the new commits, then pushes `main`.
- `mise run release`: releases `origin/main`; the checkout must be at that commit. Runs the release check, then
  pushes `release`.
- `mise run release --from-local`: both checks on local `main`, then pushes `main` and `release` together. Repos
  with `"fromLocal": true` do this by default; `--from-origin` releases `origin/main` alone.
- `mise run release --dry-run`: every check, then stop; nothing is pushed or deployed.
- Repos that release by tag (`"tagPrefix": "v"`): `mise run release <version>` checks the range since the last
  such tag, then creates and pushes `<prefix><version>`; there is no `release` branch, and release tags never move.

## The checks

Push check, over `origin/main..main`: `pre-submit` and gitleaks. The Claude review runs once per release, in the
release check.

**Laptop or Claude cloud session**: both run the same tasks. The cloud SessionStart hook runs `mise run
release-setup`, so the pre-push hook guards `main` and `release` there too; there the session's own branch plays
the role of local `main`. A release check is the expensive step
(tests, scanners, Claude review on your own plan), so batch changes and release once. CI only deploys: its deploy
workflow runs `mise run scan` (gitleaks over the pushed range, osv-scanner, zizmor; about a minute, no repository
code) before building, so the cheap scanners do not rest on the session's word alone. `mise run gate` is a dry run
of the release check on HEAD.

Release check, over `origin/release..main`:

0. `pre-submit`, when the commit never passed a push check on this machine (merged on GitHub, or pushed from
   another machine).
1. gitleaks over the range (all history on the first release).
2. osv-scanner over every lockfile; high or critical advisories block.
3. opengrep over the changed files (all files on a full scan); findings go to the review for triage.
4. zizmor over `.github/workflows`; high findings block.
5. The infra drift task (`infraDrift`, laptop only), then the infra preview task, when `infra/`
   changed. A cloud session holds no infra credentials: it skips the
   preview when the repo has `.github/workflows/infra.yml` (the release then prints how to start that workflow,
   which previews and applies on GitHub) and blocks otherwise, so the batch goes from the laptop.
6. The rules test task, when a `*.rules` file changed; changed rules without a test task block.
7. Each task in `releaseTasks` (slow local suites such as e2e); a failure blocks.
8. A Claude review of the range with the outputs of 1-7; `high` findings block.

When no whole-repository review happened in 30 days (branch `release-full-review` marks the last one, shared by all
machines), the review covers the whole repository instead, as on the first release.

## When a check blocks

- Fix the cause on `main`, commit, and run the task again. Never skip a check, edit the hook, delete stamps or
  push with `--no-verify`.
- Secrets: remove them, and treat any that reached a remote as leaked (rotate first).
- Advisories: upgrade, or override the transitive version (pnpm `overrides`). For an accepted risk with no fix,
  add an `[[IgnoredVulns]]` entry with `id`, `ignoreUntil` and `reason` to `osv-scanner.toml`, and tell the owner.
- A review finding you believe is wrong: tell the owner with the finding and your reasoning; do not argue it away
  by rewording code. Add lasting context about the product to `.config/security-review.md`.
- `origin/main has commits that local main lacks`: `git rebase origin/main` on `main`, then run `pre-submit`.

Reports and pass stamps live in `.git/security-checks/` (never committed). A stamp names the exact commit, so any
new commit needs the check again.

## Setup in a repository

```toml
[task_config]
includes = [
  "mise-tasks",
  "git::https://github.com/<org>/agent-skills.git//tasks/release?ref=<commit>",
]

[tools]
gitleaks = "<version>"
osv-scanner = "<version>"
"github:opengrep/opengrep" = "<version>"
zizmor = "<version>"
```

`.config/release.json`, all fields optional:

```json
{
  "release": true,
  "deploy": "ci",
  "fromLocal": false,
  "tagPrefix": null,
  "infraPreview": "infra:preview",
  "infraDrift": "infra:drift",
  "rulesTest": "test:rules",
  "releaseTasks": ["test:e2e"],
  "actionsBudget": { "deploy.yml": 5, "ci.yml": 2, "monthly": 60 },
  "localBudget": { "pre-submit": 3, "test:e2e": 10 }
}
```

- Take opengrep from `github:opengrep/opengrep`: the aqua entry has no linux-x64 download to lock, so CI
  fails `mise install --locked`.
- `release: false` for repos that only use `push` (no deploy); they need only gitleaks.
- `deploy`: `ci` (a workflow deploys pushes to `release`), `task:<name>` (run that mise task after the push) or
  `none`.
- `includes` replaces mise's default task directories: keep `"mise-tasks"` (or whichever the repository uses)
  in the list, or its file tasks disappear.
- Pin `ref` to a commit: the tasks run with your credentials, and mise caches a branch without updating it.
- `infraDrift`: a task that fails when the cloud differs from the infra state (`infra:drift`, see the baseline
  skill). On the laptop it runs before the infra preview; a failure blocks.
- `releaseTasks`: slow local test tasks the release check runs and blocks on (e2e suites). Only suites that
  `pre-submit` does not already run: those ran at `mise run push` on the same commit. Tests run on the laptop,
  not on GitHub: `pre-submit` at every push, `releaseTasks` at every release.
- `actionsBudget`: billed GitHub Actions minutes, per workflow file (its last run) and `monthly` (this repository,
  this month; Windows minutes count 2, macOS 10 on private repositories). `push` and `release` print the usage and a
  warning when over; they never block. Run minutes are cached in `.git/security-checks/actions-minutes.json`.
- `localBudget`: minutes per mise task the checks run (`pre-submit`, release tasks...). Every run is logged to
  `.git/security-checks/task-times.jsonl`, and a task over its budget prints a warning.
- Give every workflow job a `timeout-minutes` of about twice its budget, so a hung job is killed early.
- GitHub only deploys. The deploy workflow triggers on `push: { branches: [release] }`, builds from scratch with no
  caches, deploys, and smoke-tests the live site; it runs no test suite. Its cloud identity trusts
  `refs/heads/release`. Nothing runs on pushes to `main` or on pull requests. After merging a Dependabot PR on
  GitHub, `mise run push` fast-forwards local `main` to it.
