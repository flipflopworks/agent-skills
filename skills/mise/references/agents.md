# mise for coding agents

Coding agents (Claude Code, Codex, Cursor and others) run each command in a fresh, non-interactive shell. The
`mise activate` line in `~/.zshrc` or `~/.bashrc` does not run there, so tools pinned in `mise.toml` are not on
PATH unless something puts them there. Upstream guidance: https://mise.jdx.dev/agents.html

## Options, from simplest

1. Run everything through mise: `mise run <task>` or `mise x -- <cmd>`. Works in any shell.
2. Load the environment once per session with a hook (Claude Code below).
3. Shims (`~/.local/share/mise/shims` on PATH). They resolve per directory, but fail with
   `No version is set for shim` outside a configured directory and can pick up a global version where the
   project pins none. Prefer 1 or 2.

## Claude Code: SessionStart hook

Claude Code sources `$CLAUDE_ENV_FILE` before every Bash command. A SessionStart hook that appends
`mise hook-env` to it gives each command the project's tools and `[env]`, as an activated shell would.

`.claude/settings.json`:

```json
{
  "hooks": {
    "SessionStart": [
      { "hooks": [{ "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/mise.sh" }] }
    ]
  }
}
```

`.claude/hooks/mise.sh` (executable):

```bash
#!/usr/bin/env bash
set -uo pipefail
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
command -v mise >/dev/null 2>&1 || exit 0

if [[ "${CLAUDE_CODE_REMOTE:-}" == "true" ]]; then
  export MISE_YES=1
  mise trust --yes >/dev/null
  if [[ -f mise.lock ]]; then mise install --locked >&2; else mise install >&2; fi
fi

mise skills sync -q >&2 || true

if [[ -n "${CLAUDE_ENV_FILE:-}" ]]; then
  [[ "${CLAUDE_CODE_REMOTE:-}" == "true" ]] && echo 'export MISE_YES=1' >> "$CLAUDE_ENV_FILE"
  echo 'eval "$(mise hook-env -s bash)"' >> "$CLAUDE_ENV_FILE"
fi
```

- `CLAUDE_CODE_REMOTE=true` marks a cloud session: a fresh machine that needs trust and installs. On a
  developer machine the hook only links skills and loads the environment.
- Cloud machines need mise itself installed by the environment's setup script before the hook runs.
- Drop the `mise skills sync` line if the repository declares no `[skills]`.
- A fuller version that also installs mise when missing and runs `mise run release-setup` and `mise run setup` is
  `lib/cloud/mise-cloud.sh` in this repository; copy it verbatim and the baseline `guard` keeps the copy current.

## Trust

mise refuses to load a config that can run code or change the environment (templates, `[env]`, settings,
hooks) until it is trusted. A config with only `min_version`, plain `[tools]` versions and simple `[tasks]`
needs no trust. Commands that run project code (`mise run`, `mise install`, `mise x`) trust the active config
automatically; others fail in a non-interactive shell with `Config files in ... are not trusted`.

- Trust once per checkout: `mise trust` (add `--yes` in scripts). `mise trust --show` shows the status.
- Trust in a main checkout also covers the same path in its git worktrees; `mise trust --worktrees` grants it
  for every checkout of the repository.
- `MISE_YES=1` answers prompts (trust, installs) in sessions where nobody can.

## Worktrees and parallel sessions

- Each worktree has its own `mise.toml` path. Run `mise install` and `mise skills sync` in each one.
- Skill links (`.claude/skills/<name>`) are symlinks into mise's data directory. Commit them and they break in
  other checkouts: git-ignore them by name.
- Tool installs are shared across checkouts under `~/.local/share/mise/installs`, so a second worktree
  installs nothing new when the pins match.

## Rules for agents

- Do not change a pin, `min_version` or the lockfile as a side effect of another task; say so and ask.
- After editing `[tools]`, run `mise install` and `mise lock --platform <the repo's platforms>`, and commit
  `mise.toml` with `mise.lock`.
- Tasks that need a browser login or production credentials should fail early with a one-line reason when no
  human is present (for example when `CLAUDE_CODE_REMOTE=true`).
