---
name: gcloud
description: >-
  Work with the Google Cloud CLI (gcloud) safely from a repository: the right account and project per repo,
  identity checks before any write, read-only commands first, ADC versus user credentials, impersonation, and
  what fails in headless or cloud agent sessions, and how to log in through the Chrome profile of the right
  account. Use before running any gcloud, gsutil or bq command. Use it ALWAYS before any `gcloud auth login` or
  `gcloud auth application-default login`, and whenever a Google login is needed: the user says "auth", "log in"
  or "sign in" about gcloud, Google Cloud or a Google account, or output from gcloud, Pulumi, Terraform,
  Firebase or a Google client library shows `invalid_grant`, `invalid_rapt`, "reauth related error",
  "Reauthentication failed", "credentials are no longer valid", "Could not find default credentials" or
  "You do not currently have an active account selected". Also when a call fails with a permission or
  wrong-project error.
---

# gcloud per repository

gcloud keeps one global active configuration (account, project, region) under `~/.config/gcloud`, shared by
every shell, every agent session and every repository on the machine. Changing it for one repository silently
retargets all the others. Pin the account and project per repository instead, and check who you are before
changing anything.

## When a login is needed

Run the login yourself; do not ask the user to type it. It opens a browser page where the user signs in and
approves, which only the user can do. Open it in the Chrome profile of the right account, CLI and ADC together:

```sh
account=<account-email>                    # the repository's pinned account, never a guess
BROWSER="$(mktemp -d)/chrome-profile" && install -m 755 <this skill>/scripts/chrome-profile "$BROWSER"
BROWSER="$BROWSER" CLOUDSDK_CORE_ACCOUNT="$account" gcloud auth login "$account" --update-adc --brief
```

- In a cloud or headless session (no browser) it cannot complete: do not try. Stop and tell the user that this
  step needs a login on their own machine, or a session there.
- Run it in the background and tell the user which Chrome profile to approve it in; it ends when they do.
- Check first with `gcloud auth print-access-token --account="$account" >/dev/null`; log in only if it fails.
- `invalid_rapt` means a Workspace session-length policy expired the login, typically after a day: same fix.
- A subagent that hits one of these errors stops and reports it; the parent session runs the login.
- Details and failure modes: [Open the login in the right Chrome profile](#open-the-login-in-the-right-chrome-profile).

## Pin account and project per repository

gcloud reads any property from a `CLOUDSDK_<SECTION>_<PROPERTY>` environment variable, which wins over the
active configuration. Set them in the repository's environment, for example in `mise.toml`:

```toml
[env]
CLOUDSDK_CORE_ACCOUNT = "<account-email>"
CLOUDSDK_CORE_PROJECT = "<project-id>"
```

- Other useful ones: `CLOUDSDK_COMPUTE_REGION`, `CLOUDSDK_CORE_DISABLE_PROMPTS=1` for scripts.
- Alternative: keep a repository variable (for example `GCLOUD_ACCOUNT`) and pass `--account` and `--project`
  on every command. More verbose, but explicit in logs.
- Named configurations (`gcloud config configurations create <name>`) selected per shell with
  `CLOUDSDK_ACTIVE_CONFIG_NAME=<name>` or per command with `--configuration=<name>` also work.
- Never run `gcloud config set account|project ...` or `gcloud config configurations activate ...` to work on
  one repository: that changes the global default for everyone else.
- Do not set `GOOGLE_CLOUD_PROJECT` globally where local emulators expect a `demo-*` project.

## Check identity before any write

```sh
gcloud auth list                       # credentialed accounts; * marks the active one
gcloud config list                     # effective account, project and region (env vars included)
gcloud config get core/project
gcloud projects describe "$CLOUDSDK_CORE_PROJECT" --format='value(projectId,name)'
```

If the account or project is not the one the repository expects, stop and say so. A good pattern is a
`gcloud:status` task that compares the expected account with the CLI and ADC identities and exits non-zero on a
mismatch, without printing tokens. See [references/auth.md](references/auth.md).

## Read first, change through code

- Prefer read-only commands: `list`, `describe`, `get-iam-policy`, `logging read`, `--format=json` piped to
  `jq`. Add `--limit` and `--filter` to keep output small.
- Changes to infrastructure belong in the repository's IaC (Pulumi, Terraform, deployment configs) so they are
  reviewed and reproducible. Use `gcloud` writes only for one-off operations the IaC does not cover, and only
  after the user agrees to that exact change.
- Never create service account keys (`gcloud iam service-accounts keys create`) unless asked: prefer
  impersonation or workload identity federation.
- Destructive commands (`delete`, `remove-iam-policy-binding`, `set-iam-policy`) need explicit confirmation of
  the exact resource and project.

## Credentials: CLI versus ADC

gcloud has two separate credential stores:

| | Used by | Log in with |
|---|---|---|
| CLI credentials | `gcloud`, `gsutil`, `bq` | `gcloud auth login <account>` |
| Application Default Credentials (ADC) | client libraries, Terraform, Pulumi, local servers | `gcloud auth application-default login` |

Log in to both as the same account in one step:

```sh
gcloud auth login <account> --update-adc
```

Code using ADC does not see `CLOUDSDK_CORE_ACCOUNT`; it reads the ADC file (or `GOOGLE_APPLICATION_CREDENTIALS`).
After switching accounts, check both. ADC also needs a quota project for some APIs:
`gcloud auth application-default set-quota-project <project-id>`.

## Impersonation

Act as a service account without a key, given `roles/iam.serviceAccountTokenCreator` on it:

```sh
gcloud storage ls --impersonate-service-account=<sa>@<project-id>.iam.gserviceaccount.com
export CLOUDSDK_AUTH_IMPERSONATE_SERVICE_ACCOUNT=<sa>@<project-id>.iam.gserviceaccount.com
gcloud auth application-default login --impersonate-service-account=<sa>@<project-id>.iam.gserviceaccount.com
```

## Python

gcloud is a Python program. Version 595 accepts Python 3.10 to 3.15 (`gcloud topic startup`); `gsutil` 3.10 to
3.14. Installed through a version manager it uses whatever `python3` is on PATH, so pin a compatible Python next
to it, or point `CLOUDSDK_PYTHON` at one. A failure at startup or install that mentions Python versions means
the Python on PATH is outside the supported range.

## Open the login in the right Chrome profile

`gcloud auth login` opens the URL in whichever Chrome window was used last, often a profile signed in as
another account. gcloud opens URLs through Python's `webbrowser`, which honors `BROWSER` (a single executable,
no arguments). [scripts/chrome-profile](scripts/chrome-profile) finds the Chrome profile signed in as
`CLOUDSDK_CORE_ACCOUNT` (or `GCLOUD_ACCOUNT`, or `CHROME_PROFILE_ACCOUNT`) and opens the URL there, bringing
that profile's window to the front; with no match it falls back to the default browser.

```sh
bash scripts/chrome-profile --list     # profile directory, signed-in account, name
BROWSER="$(mktemp -d)/chrome-profile" && install -m 755 scripts/chrome-profile "$BROWSER" && export BROWSER
gcloud auth login "$CLOUDSDK_CORE_ACCOUNT" --update-adc
```

- `BROWSER` must be an absolute path to an executable. mise installs skills read-only and without the
  executable bit, so copy the script out with `install -m 755` as above, rather than pointing at it.
- `BROWSER` also works for `gh` and other Python CLIs; tools that call `open` directly ignore it.
- A profile matches only if Chrome is signed in to it as that account (`user_name` in Chrome's `Local State`).
- macOS may refuse the terminal access to Chrome's data ("Operation not permitted"). Then grant the terminal
  Full Disk Access, or set `CHROME_PROFILE_DIR` (for example `Profile 2`, from `chrome://version`) in a
  git-ignored local config such as `mise.local.toml`: profile directories differ per machine.
- `CHROME_PROFILE_DRY_RUN=1` prints the command instead of opening anything.

## Headless and cloud agent sessions

- `gcloud auth login` and `application-default login` open a browser. In a cloud agent session or over SSH
  without a browser they cannot complete; `--no-browser` needs a second machine with a browser and gcloud.
  Tell the user to log in on their own machine instead.
- Tasks that need a login should check first and exit with a one-line reason when no credentials exist.
- CI uses workload identity federation (for example `google-github-actions/auth` with `id-token: write`),
  never a JSON key stored as a secret.

## Common errors

| Error | Likely cause |
|---|---|
| `You do not currently have an active account selected` | No CLI login for this account: `gcloud auth login <account>` |
| `Reauthentication failed`, `invalid_grant`, `invalid_rapt` | Expired session: [log in](#when-a-login-is-needed) |
| `PERMISSION_DENIED` on a project you expect to own | Wrong account or project: check `gcloud config list` |
| Client library uses another account than gcloud | ADC differs: `gcloud auth application-default login` |
| `API ... has not been used in project` | Enable it through the IaC, or `gcloud services enable` with consent |
