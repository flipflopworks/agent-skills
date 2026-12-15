# agent-skills

Agent skills for common developer tools. Each skill is a directory under `skills/` holding a `SKILL.md` in the
[Agent Skills](https://agentskills.io) format, readable by Claude Code and other coding agents. Each one teaches
one tool and stays generic: values specific to a repository (accounts, project ids, hosts) belong in that
repository's own config and docs, not here.

| Skill | What it covers |
|---|---|
| [mise](skills/mise/SKILL.md) | Exact tool pins, lockfile, tasks, environments, coding-agent setup, `[skills]`, CI |
| [gcloud](skills/gcloud/SKILL.md) | Per-repo account and project, identity checks, CLI vs ADC, impersonation, headless limits |
| [gws](skills/gws/SKILL.md) | Google Workspace CLI: one config dir per account, identity checks, sign-in in the right Chrome profile |
| [posthog](skills/posthog/SKILL.md) | Pinning the project, read-only access, HogQL patterns, event and property definitions |
| [baseline](skills/baseline/SKILL.md) | What every repository should meet: guardrails, infra tests and drift, supply chain, headers, budgets |
| [release](skills/release/SKILL.md) | Push local main and release, each behind security checks; uses the shared tasks below |

## Using the skills with mise

[mise](https://mise.jdx.dev) can fetch skills from GitHub, lock them in `mise.lock` and link them where agents
look. No agent plugin is needed. In the repository's `mise.toml`:

```toml
[settings]
experimental = true

[settings.skills]
dir = ".claude/skills"
auto_sync = true
prune = true

[skills.mise]
source = "github:flipflopworks/agent-skills"
path = "skills/mise"
version = "1.0.0"

[skills.gcloud]
source = "github:flipflopworks/agent-skills"
path = "skills/gcloud"
version = "1.0.0"
```

- `mise install` fetches the skills, records their commit and digest in `mise.lock`, and links them into
  `.claude/skills` (`mise skills sync` links on demand; `mise skills ls` lists them).
- The links are symlinks into mise's data directory: git-ignore them by name (`.claude/skills/mise`,
  `.claude/skills/gcloud`, `.claude/skills/.mise-skills.json`) rather than committing them.
- Pin an exact `version`. It moves only when you change it: edit the pin, run `mise install`, commit
  `mise.toml` and `mise.lock`. `mise skills upgrade --dry-run` shows what a pin would resolve to.
- CI rarely needs skills: set `MISE_SKILLS_FETCH=false` there.

Without mise, copy or symlink a skill directory into the agent's skills directory (for Claude Code,
`.claude/skills/<name>/`).

## Shared release tasks

`tasks/release/` holds mise file tasks that any repository can include: `push` (local main to origin), `release` (main
to release) and `release-setup` (pre-push hook; moves an old queue branch into main). Each move runs security checks
first: gitleaks, osv-scanner, opengrep, zizmor, the repository's infra preview and rules tests, and a Claude Code
review on the subscription of whoever runs it. The [release skill](skills/release/SKILL.md) explains the flow and
setup.

`tasks/baseline/` holds `guard` (repository guardrails for `pre-submit`) and `security-headers` (a live site's
headers and mail records); the [baseline skill](skills/baseline/SKILL.md) explains them. Their thresholds are tool
defaults or published conventions, each with its source in the script; a repository records a deliberate
exception in its own `.config/guard.json` (`{"allow": {"<rule>": ["<path>"]}}`).

`lib/cloud/mise-cloud.sh` is a Claude Code SessionStart hook: mise skills and `hook-env` everywhere, and in cloud
sessions trust, `mise install`, `mise run release-setup` and `mise run setup`. Repositories copy it verbatim to
`.claude/hooks/mise-cloud.sh` from the ref they pin, and `guard` fails when the copy drifts.

```toml
[task_config]
includes = [
  "mise-tasks",
  "git::https://github.com/<org>/agent-skills.git//tasks/release?ref=<commit>",
]
```

`includes` replaces the default task directories, so list the repository's own (`mise-tasks`) too. Pin a commit:
the tasks run with your credentials. `lib/release/` holds the code, the review instructions and the
verdict schema; `mise run test` tests them. This repository uses the tasks itself (`.config/release.json`).

## Versioning

Releases are tagged `vMAJOR.MINOR.PATCH`. A minor release adds or extends skills; a major release removes or
renames one.

## Contributing

- One skill per tool, named after the tool. Keep `SKILL.md` short, about 150 lines and well under the 500 the
  [Agent Skills spec](https://agentskills.io/specification) allows, and move long material to `references/`.
- Generic content only: no personal or company names, accounts, project ids, domains or secrets. Use
  placeholders such as `<project-id>`.
- Check commands and flags against the tool's own `--help` before documenting them.

## License

[MIT](LICENSE)
