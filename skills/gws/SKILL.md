---
name: gws
description: >-
  Work with the Google Workspace CLI (gws, googleworkspace/cli) safely: one config directory per account, identity
  checks before any write, read-only calls and dry runs first, and signing in through the Chrome profile of the
  right account. Use before running any gws command, when a gws call fails with an auth or permission error, or
  when its sign-in expired.
---

# gws per account

gws (Homebrew `googleworkspace-cli`) calls the Gmail, Calendar, Drive, Docs and Sheets REST APIs and prints JSON.
It keeps its OAuth client, encrypted tokens and settings in one config directory, `~/.config/gws` by default,
shared by every shell, agent session and repository on the machine. Keep one directory per Google account and
name it on every call, so one account's sign-in never serves another's work.

## Pin the account

`GOOGLE_WORKSPACE_CLI_CONFIG_DIR` selects the config directory. Set it, with the account it belongs to, in the
repository's environment, for example in `mise.toml`:

```toml
[env]
GOOGLE_WORKSPACE_CLI_CONFIG_DIR = "{{env.HOME}}/.config/gws-<name>"
GWS_ACCOUNT = "<account-email>"
```

- Each directory holds its own OAuth client file (`client_secret.json`, from a Desktop OAuth client in a Google
  Cloud project) and its own tokens. Mode 600, never in a repository.
- Two accounts may share one OAuth client, but a project of their own per account keeps a revoke or an expiry in
  one from signing out the other.
- Without the variable, agents fall back to `~/.config/gws`, which may hold another account or nothing. When it
  is unset, ask which account to use rather than running plain `gws`.

## Check identity before any write

```sh
gws auth status    # JSON: user, project_id, scopes, storage; no tokens
```

Compare `user` with `GWS_ACCOUNT` before sending mail, changing a calendar or touching files. If it differs or
the sign-in is missing, stop and say so. Never print `gws auth export`: it writes the decrypted credentials.

## Read first, write with consent

- Prefer read calls: `list`, `get`, Gmail search with `q`. Keep output small with `pageSize`, `maxResults` and
  `fields`, and pipe to `jq`.
- `gws schema <service.resource.method>` shows request and response shapes; `--dry-run` prints a call without
  sending it. Dry-run every write first.
- Sending mail, changing calendars, and creating, moving, sharing or deleting files need the user's agreement to
  that exact change.

```sh
gws gmail users messages list --params '{"userId":"me","q":"newer_than:7d","maxResults":10}'
gws calendar events list --params '{"calendarId":"primary","maxResults":10}'
gws drive files list --params '{"pageSize":10,"fields":"files(id,name,mimeType)"}'
```

## Sign in through the right Chrome profile

`gws auth login` prints the sign-in URL on stderr and waits on a local port; it neither opens a browser nor
honors `BROWSER`. Opened by hand, the URL lands in whichever Chrome window was used last, often signed in as
another account. [scripts/gws-login](scripts/gws-login) runs the login, opens the URL with
`login_hint=<account>` in the Chrome profile signed in as `GWS_ACCOUNT` (through
[scripts/chrome-profile](scripts/chrome-profile), the same opener as the gcloud skill), then checks that
`gws auth status` reports that account.

```sh
bash scripts/chrome-profile --list    # profile directory, signed-in account, name
GWS_ACCOUNT=<account-email> GOOGLE_WORKSPACE_CLI_CONFIG_DIR=~/.config/gws-<name> \
  bash scripts/gws-login -s gmail,calendar,drive,docs,sheets
```

- Run it with `bash`: mise installs skills read-only and without the executable bit.
- Pass `-s` or `--scopes`: the interactive scope picker needs a terminal, and the wrapper reads gws's output.
- A profile matches only if Chrome is signed in to it as that account. With no match the URL opens in the
  default browser. If macOS refuses the terminal access to Chrome's data, set `CHROME_PROFILE_DIR` (from
  `chrome://version`) in a git-ignored local config.
- `CHROME_PROFILE_DRY_RUN=1` prints the open command instead of opening Chrome.
- A shell alias or task can wrap it: `GWS_ACCOUNT=... GOOGLE_WORKSPACE_CLI_CONFIG_DIR=... bash .../gws-login`.

## Expiry and headless sessions

- An OAuth consent screen in Testing mode makes Google expire the sign-in after about 7 days. Calls then fail
  with `invalid_grant` or a 401; sign in again. Publishing the app removes the limit for non-sensitive use.
- Sign-in needs a browser on the same machine (the redirect goes to `127.0.0.1`). In a cloud agent session or
  over SSH, tell the user to sign in on their own machine.

## Common errors

| Error | Likely cause |
|---|---|
| `invalid_grant`, 401 | Expired sign-in (Testing mode, about 7 days): sign in again |
| 403 `insufficient authentication scopes` | Signed in without that service: sign in again with it in `-s` |
| 403 `has not been used in project` | API not enabled in the OAuth client's project |
| 403 `access_denied` at sign-in | Account not a test user of a Testing-mode consent screen |
| Data from the wrong mailbox or Drive | Wrong config directory: check `gws auth status` |
