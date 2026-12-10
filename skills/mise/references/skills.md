# Agent skills in mise [skills]

mise can fetch agent skills from GitHub, lock them and link them where agents look. Experimental: it needs
`experimental = true`.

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
```

- `version` pins a release; `ref` follows a branch or tag, and the lock records the commit either way.
- `mise install` fetches and locks skills; `auto_sync` links them after install; `mise skills sync` links on
  demand; `mise skills ls` lists them; `mise skills upgrade --dry-run` shows what would move.
- Links are symlinks into mise's data directory and break in other checkouts and worktrees: git-ignore them by
  name (`.claude/skills/<name>` and `.claude/skills/.mise-skills.json`) and run `mise skills sync` per checkout.
- CI does not need skills: set `MISE_SKILLS_FETCH=false`.
- `mise skills add github:<owner>/<repo> <dir>` writes an entry from a GitHub repository and locks it;
  `--ref` sets a branch, tag or commit, `--dry-run` previews.
- A `ref` that is a full commit SHA never moves; `minimum_release_age` holds back new releases and commits.
- Without `skills.dir`, `mise skills sync` links into `.agents/skills` if it exists, else `.claude/skills`;
  when neither exists it creates `.agents/skills` and a `.claude/skills` symlink to it.
- mise replaces only links it made (recorded in `.mise-skills.json`); a real directory with the same name is left
  alone and reported. `prune = true` removes links for skills no longer declared.
