---
name: posthog
description: >-
  Read PostHog analytics data safely: pin the PostHog project per repository, query with HogQL, check event and
  property definitions first, and avoid writes. Use for any question about PostHog events, persons, funnels,
  insights, dashboards, feature flags or error tracking, and when PostHog numbers look wrong or missing.
---

# PostHog: read the right project, read-only

PostHog accounts often hold several projects. The most common way to report wrong numbers is to query the
wrong project and not notice: another product's data looks perfectly plausible.

## Pin the project per repository

Many PostHog clients resolve the project from the account's *current team*: whichever project the key's
owner last opened or switched to. That is one piece of global state shared by every browser tab, shell and
agent using the account. Two sessions working on two projects move it under each other, and nothing errors.

- Keep the project id in the repository's configuration, for example `mise.toml`:

  ```toml
  [env]
  POSTHOG_HOST = "https://us.posthog.com"
  POSTHOG_PROJECT_ID = "<project-id>"
  ```

- REST API: put the id in the path of every request: `$POSTHOG_HOST/api/projects/$POSTHOG_PROJECT_ID/...`.
- MCP server: configure it per repository with the header `x-posthog-project-id: <project-id>` next to the
  `Authorization` header. A server without that header follows the current team.
- Never call `switch-project`, `switch-organization` or change the active project in the UI on the user's
  behalf: it moves the target for every other session.
- An MCP tool description that names an "active" project reflects the current team at connect time, not the
  pin. Ask the server which project it reads (a project-get call) instead of trusting labels.

## Before reporting any number

1. Confirm the project: `GET /api/projects/$POSTHOG_PROJECT_ID/` (or the MCP project-get tool) returns the
   expected name. If a response includes a UI link, check it contains `/project/<project-id>`.
2. Confirm data is arriving: `SELECT max(timestamp) FROM events`.
3. On any mismatch, stop and say so instead of reporting the number.

## Read-only by default

- Use a personal API key with read scopes only (for example `query:read`, `insight:read`). Keep it out of
  the repository: an environment variable or a git-ignored file, never a tracked file.
- Do not create, edit or delete insights, dashboards, feature flags, cohorts, surveys or experiments unless
  the user asked for that exact change. Feature flags and experiments change what users see at runtime.
- For an agreed write: `GET` the resource, show what will change, then `PATCH` only the changed fields.
  Never `DELETE` without being asked.

## Know the schema before querying

Event and property names are project-specific (`$pageview` is built in; `signup_completed` is not). Look them up
rather than guessing:

```sh
api() { curl -fsS -H "Authorization: Bearer $POSTHOG_API_KEY" "$POSTHOG_HOST/api/projects/$POSTHOG_PROJECT_ID$1"; }
api '/event_definitions/?search=signup&limit=20' | jq -r '.results[] | [.name, .last_seen_at] | @tsv'
api '/property_definitions/?search=plan&type=event&limit=20' | jq -r '.results[].name'
```

Or in HogQL: the top events of the last 30 days (see [references/hogql.md](references/hogql.md)).

## Querying with HogQL

HogQL is PostHog's SQL dialect (ClickHouse underneath). Run it through the query endpoint:

```sh
curl -fsS -X POST "$POSTHOG_HOST/api/projects/$POSTHOG_PROJECT_ID/query/" \
  -H "Authorization: Bearer $POSTHOG_API_KEY" -H 'Content-Type: application/json' \
  -d @query.json | jq -c '.results[]'
```

with `query.json`:

```json
{"query": {"kind": "HogQLQuery",
  "query": "SELECT event, count() FROM events WHERE timestamp > now() - INTERVAL 7 DAY GROUP BY event LIMIT 20"}}
```

- Always bound time (`timestamp > now() - INTERVAL 7 DAY`) and rows (`LIMIT`): the events table is large
  and unbounded queries are slow or time out.
- Results come back capped at a default row limit when no `LIMIT` is given; set it explicitly.
- On large projects, `SAMPLE 0.1` scans a tenth of the data; scale counts back up and say they are estimates.
- Shell quoting: HogQL is full of `$` and single quotes. In a double-quoted shell string escape each `$`
  (`properties.\$current_url`), or the shell expands it to nothing and the query silently matches no rows.
  For anything non-trivial, write the JSON body to a temporary file and pass `-d @file`.
- Other query kinds (`TrendsQuery`, `FunnelsQuery`, `RetentionQuery`) go through the same endpoint; HogQL is
  usually simpler to read and check.

Patterns for events, persons, funnels, retention and time series: [references/hogql.md](references/hogql.md).

## Hosts

| Cloud | App and API | Ingestion |
|---|---|---|
| US | `https://us.posthog.com` | `https://us.i.posthog.com` |
| EU | `https://eu.posthog.com` | `https://eu.i.posthog.com` |

A project lives in one region; a key from one region fails on the other. Self-hosted instances use their own
host. UI links look like `<host>/project/<project-id>/insights/<short-id>`.

## When data looks missing

- No recent events: check the SDK is initialised with the right project token and host (look at the network
  requests of the live site), and that ad blockers are not dropping the ingestion host (a reverse proxy helps).
- Local or preview builds sending to the production project inflate numbers: group by
  `properties.$host` to spot them.
- Settings in the PostHog project (autocapture, web vitals, session recording, batch exports) can override
  SDK options or be paused; check them before blaming the code.

## Other tools

- Prefer the REST API with the id in the path, or a pinned MCP server, over generic CLIs that rely on the
  current team.
- The PostHog CLI is still the right tool for source map and release uploads, which take an explicit project.
- API reference: https://posthog.com/docs/api. HogQL reference: https://posthog.com/docs/hogql.
