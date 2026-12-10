# mise in CI (GitHub Actions)

## Principles

- One installer: `jdx/mise-action`. No `setup-node`, `setup-python`, `setup-go`, `setup-java`,
  `pnpm/action-setup` or similar: they would install a second set of versions that can drift from `mise.toml`.
- Steps call tasks (`mise run setup`, `mise run pre-submit`). No build logic in YAML, so a developer and an
  agent can run exactly what CI runs.
- Pin every action by commit SHA with the version in a comment, and let Dependabot or Renovate bump them.
- Pin mise itself: `version:` with the release and `sha256:` with the linux-x64 binary checksum of that
  release, so a compromised download fails.

## Reference workflow

```yaml
name: CI
on:
  push: { branches: [main] }
  pull_request:
permissions:
  contents: read
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}
env:
  MISE_SKILLS_FETCH: "false"
jobs:
  pre-submit:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@<sha> # vX.Y.Z
      - uses: jdx/mise-action@<sha> # vX.Y.Z
        with:
          version: <mise version, same as min_version>
          sha256: <sha256 of that release's linux-x64 binary>
          cache_save: ${{ github.ref == 'refs/heads/main' }}
      - run: mise run setup
      - run: mise run pre-submit
```

- With `mise.lock` present the action installs from the lock and exports `[env]` and PATH for later steps.
  Do not add `install: false` plus a manual install. A job needing only some tools may pass
  `install_args: "node python"`.
- Replace `main` with the repository's default branch.
- `MISE_SKILLS_FETCH: "false"` skips fetching agent skills, which CI does not use.

## Caches

GitHub caches are scoped by branch: a branch can read caches saved on the default branch, not the reverse. Save
on the default branch and restore everywhere, so pull requests neither fill the quota nor poison the cache.

| Cache | Path | Key |
|---|---|---|
| mise tools | handled by mise-action | the action's default; `cache_save` only on the default branch |
| pnpm store | output of `pnpm store path` | `pnpm-${{ runner.os }}-${{ hashFiles('**/pnpm-lock.yaml') }}` |
| npm | `~/.npm` | `npm-${{ runner.os }}-${{ hashFiles('**/package-lock.json') }}` |
| uv | `~/.cache/uv` | `uv-${{ runner.os }}-${{ hashFiles('**/uv.lock') }}` |
| Go | `~/go/pkg/mod`, `~/.cache/go-build` | `go-${{ runner.os }}-${{ hashFiles('**/go.sum') }}` |
| Playwright | `~/.cache/ms-playwright` | the Playwright version from the lockfile |

Split restore and save for package caches:

```yaml
      - id: pnpm
        run: echo "store=$(pnpm store path --silent)" >> "$GITHUB_OUTPUT"
      - uses: actions/cache/restore@<sha> # vX.Y.Z
        with:
          path: ${{ steps.pnpm.outputs.store }}
          key: pnpm-${{ runner.os }}-${{ hashFiles('**/pnpm-lock.yaml') }}
          restore-keys: pnpm-${{ runner.os }}-
      - run: mise run setup
      - if: github.ref == 'refs/heads/main'
        uses: actions/cache/save@<sha> # vX.Y.Z
        with:
          path: ${{ steps.pnpm.outputs.store }}
          key: pnpm-${{ runner.os }}-${{ hashFiles('**/pnpm-lock.yaml') }}
```

- Cache package stores, not `node_modules`.
- Never put `github.run_id` or a timestamp in a key: every run would save a new entry.

## Deploy jobs

- `permissions: id-token: write` plus the cloud's workload identity federation; never a long-lived key.
- Do not cancel deploys in progress (`cancel-in-progress: false` for that workflow).
- Release and deploy jobs that worry about cache poisoning can set `cache: false` on mise-action and rely on
  `mise install --locked`, which checks every download against the lock.
