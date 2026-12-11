# gcloud auth tasks

Two small tasks make the expected identity explicit: one to log in, one to check. Shown as mise tasks; adapt to
the repository's task runner.

## Expected account in the repository

```toml
[env]
GCLOUD_ACCOUNT = "<account-email>"
CLOUDSDK_CORE_ACCOUNT = "{{env.GCLOUD_ACCOUNT}}"
CLOUDSDK_CORE_PROJECT = "<project-id>"
```

## Log in (human, with a browser)

```toml
[tasks."gcloud:auth"]
description = "Log in to gcloud and refresh ADC as the repository's account"
run = """
[ "${CLAUDE_CODE_REMOTE:-}" != true ] || { echo "gcloud:auth needs a browser; run it on your machine" >&2; exit 1; }
opener="${MISE_PROJECT_ROOT:-$PWD}/.claude/skills/gcloud/scripts/chrome-profile"
if [ -f "$opener" ] && [ -z "${BROWSER:-}" ]; then
  BROWSER="$(mktemp -d)/chrome-profile" && install -m 755 "$opener" "$BROWSER" && export BROWSER
fi
gcloud auth login "$GCLOUD_ACCOUNT" --update-adc
"""
```

The opener sends the login to the Chrome profile signed in as `$GCLOUD_ACCOUNT` when the skill is installed in
`.claude/skills/gcloud`; a `BROWSER` the user already set wins.

## Check (safe for agents)

`mise-tasks/gcloud/status`, executable:

```bash
#!/usr/bin/env bash
#MISE description="Show which account the gcloud CLI and ADC use, without printing tokens"
set -uo pipefail

echo "expected:   $GCLOUD_ACCOUNT"
echo "project:    $(gcloud config get core/project 2>/dev/null || echo none)"
active=$(gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null)
echo "cli active: ${active:-none}"
adc=$(gcloud auth application-default print-access-token 2>/dev/null |
  curl -fsS --data-urlencode access_token@- https://oauth2.googleapis.com/tokeninfo 2>/dev/null |
  jq -r '.email // empty')
echo "adc:        ${adc:-none}"

[[ "$active" == "$GCLOUD_ACCOUNT" && "$adc" == "$GCLOUD_ACCOUNT" ]] || {
  echo "not logged in as $GCLOUD_ACCOUNT for both CLI and ADC: run mise run gcloud:auth" >&2; exit 1; }
```

- The token goes from gcloud to Google's tokeninfo endpoint on stdin and is never printed.
- ADC user tokens carry the `email` field only when the login included the email scope, which
  `gcloud auth login --update-adc` and `gcloud auth application-default login` request by default.

## Guard for other tasks

A hidden task that IaC tasks depend on fails early with a clear message instead of a stack trace:

```toml
[tasks."gcloud:require"]
description = "Fail early unless gcloud has working credentials"
hide = true
run = """
gcloud auth print-access-token --account="$GCLOUD_ACCOUNT" >/dev/null 2>&1 || {
  echo "no gcloud credentials for $GCLOUD_ACCOUNT: run mise run gcloud:auth" >&2; exit 1; }
"""

[tasks."infra:preview"]
description = "Preview infrastructure changes"
depends = ["gcloud:require"]
run = "pulumi --cwd infra preview"
```
