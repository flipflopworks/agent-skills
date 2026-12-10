---
name: mise
description: >-
  Use mise in a repository so humans, CI and coding agents get the same tools and commands. Use when adding or
  bumping a tool, adding or changing a mise task, editing mise.toml or mise.lock, setting up CI with mise,
  declaring agent skills in [skills], or when a command fails because a tool is missing or untrusted.
---

# mise in a repository

mise installs pinned tools, sets environment variables and runs tasks from one `mise.toml` at the repository
root. Done right, a fresh clone, a CI runner and a coding-agent session all run the same versions.

If the project's own docs (README, CLAUDE.md, AGENTS.md, CONTRIBUTING) define a version policy or task names,
follow them over the defaults below.

## When a tool is missing

1. Run `mise install` (or `mise install --locked` when `mise.lock` exists) and retry.
2. If the tool is not in `mise.toml`, add it with an exact version, then lock (below).
3. Do not install tools globally (brew, apt, `npm -g`, `pip install --user`) and do not use `npx pkg@latest`.

## Pin exactly and lock

```toml
min_version = "2026.12.6"

[settings]
lockfile = true

[tools]
node = "24.11.0"
pnpm = "10.20.0"
python = "3.13.9"
```

- Exact versions only: never `latest`, a bare major (`node = "24"`) or a prefix. The pin is the contract.
- `min_version` makes older mise binaries fail with a clear message instead of misreading the file.
- `lockfile = true` makes mise write `mise.lock` with resolved versions, download URLs and checksums.
  Commit it.
- Lock every platform the repository runs on, for example a Mac and Linux CI:

```sh
mise install
mise lock --platform linux-x64,macos-arm64
git add mise.toml mise.lock
```

- `mise install --locked` (or `MISE_LOCKED=1`) takes URLs from the lock and fails rather than calling the
  GitHub or registry APIs. Use it in CI and setup tasks.
- `mise lock` also locks tools that tasks declare. `mise lock --dry-run` previews; `--bump` re-resolves.
- `mise outdated` lists what could move; `mise upgrade --bump` moves pins and updates the lock.

## Tasks

Use mise as the task runner so every environment calls the same entry points. Common names: `setup` (after
clone), `dev`, `build`, `test`, `lint`, `format`, `check`, `pre-submit` (the gate CI runs), `deploy`. Use `:`
for namespaces (`db:migrate`) and give every task a `description`.

```toml
[tasks.setup]
description = "Install tools and dependencies as the lockfiles pin them"
run = ["mise install --locked", "pnpm install --frozen-lockfile"]

[tasks.check]
description = "Run lint and tests"
depends = ["lint", "test"]

[tasks.pre-submit]
description = "Everything that must pass before a commit; CI runs exactly this"
depends = ["check"]
```

- `depends` runs tasks first (in parallel when independent). `mise tasks deps` shows the tree.
- File tasks live in `mise-tasks/`; the path is the name (`mise-tasks/db/seed` is `db:seed`). Make the file
  executable and describe it in comments:

```bash
#!/usr/bin/env bash
#MISE description="Seed a database"
#USAGE arg "<env>" help="Target environment"
#USAGE flag "--dry-run" help="Only print what would change"
echo "seeding $usage_env (dry run: ${usage_dry_run:-false})"
```

- Run with `mise run db:seed dev --dry-run`. Arguments arrive as `$usage_<name>`.
- `mise tasks` lists tasks; `mise tasks validate` checks definitions.

### Task-scoped tools

A tool only one task needs belongs to that task, not to `[tools]`. Example: a local emulator that needs a JRE:

```toml
[tasks."emulators:start"]
description = "Start local emulators"
tools = { java = "temurin-jre-25.0.5.1+2.0.LTS" }
run = "firebase emulators:start --only firestore"
```

`mise install --include-task-tools` installs these up front; otherwise the task installs them on first run.

## Environment

```toml
[env]
_.path = ["{{config_root}}/node_modules/.bin"]
```

- `_.path` puts locally installed package binaries on PATH, so tasks call `eslint` rather than `npx eslint`.
- Profiles: `mise.<env>.toml` loads only with `MISE_ENV=<env>` (or `mise -E <env>`). Use one for tools that
  only some machines need (mobile SDKs, a JDK for Android builds) or for per-environment variables.
- Never put secrets in `mise.toml`. Point to where they live (a secret manager, a git-ignored file).

## Coding agents

Agents run commands in non-interactive shells, where `mise activate` never ran. See
[references/agents.md](references/agents.md) for the Claude Code SessionStart hook, trust and worktrees, and
https://mise.jdx.dev/agents.html.

- Prefer `mise run <task>` and `mise x -- <cmd>`: they resolve tools without an activated shell.
- `mise trust` accepts a config with templates, `[env]` or settings. Agents in sandboxes set `MISE_YES=1`.

## Agent skills in [skills]

mise can fetch agent skills from GitHub, lock them in `mise.lock` and link them where agents look (experimental:
needs `experimental = true`). Pin `version` exactly, git-ignore the links by name, and set
`MISE_SKILLS_FETCH=false` in CI. Details: [references/skills.md](references/skills.md).

## CI

Use `jdx/mise-action` as the only installer and call tasks from the workflow. Details, a reference workflow
and cache keys: [references/ci.md](references/ci.md).

## Common errors

| Error | Fix |
|---|---|
| `Config files in ... are not trusted` | `mise trust` in the repo; in automation `mise trust --yes` |
| `No version is set for shim: <tool>` | The tool is not in this directory's config: add it or run via `mise x` |
| `<tool>: command not found` in a task or agent | `mise install`; in an agent shell see the hook above |
| `[skills] is experimental, so mise ignores it` | Add `experimental = true` under `[settings]` |
| Lock missing a platform | `mise lock --platform <platforms>` and commit `mise.lock` |
