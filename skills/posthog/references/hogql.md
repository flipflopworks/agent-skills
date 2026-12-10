# HogQL patterns

All examples bound time and rows. Replace event and property names with ones from the project's definitions.

## Tables and fields

| Table | Useful fields |
|---|---|
| `events` | `event`, `timestamp`, `distinct_id`, `person_id`, `properties.<name>`, `person.properties.<name>` |
| `persons` | `id`, `created_at`, `properties.<name>` |
| `sessions` | `session_id`, `$start_timestamp`, `$end_timestamp`, `$entry_current_url`, `$pageview_count` |

Properties starting with `$` are PostHog's own (`$current_url`, `$host`, `$browser`, `$os`, `$lib`).

## What is being collected

```sql
SELECT event, count() AS c, max(timestamp) AS last_seen
FROM events
WHERE timestamp > now() - INTERVAL 30 DAY
GROUP BY event ORDER BY c DESC LIMIT 50
```

```sql
SELECT max(timestamp) FROM events
```

## Daily series

```sql
SELECT toStartOfDay(timestamp) AS day, count() AS pageviews, count(DISTINCT person_id) AS visitors
FROM events
WHERE event = '$pageview' AND timestamp > now() - INTERVAL 14 DAY
GROUP BY day ORDER BY day
```

Time zones: `toStartOfDay(timestamp, 'America/New_York')` buckets in a given zone; say which one you used.

## Breakdown by property

```sql
SELECT properties.$host AS host, count() AS c
FROM events
WHERE timestamp > now() - INTERVAL 7 DAY
GROUP BY host ORDER BY c DESC LIMIT 20
```

## Persons

```sql
SELECT id, created_at, properties.email
FROM persons
WHERE created_at > now() - INTERVAL 7 DAY
ORDER BY created_at DESC LIMIT 20
```

Person properties hold personal data. Return counts or ids unless the user needs the values.

## Funnel (ordered steps per person)

```sql
SELECT
  countIf(step1 IS NOT NULL) AS viewed,
  countIf(step2 > step1) AS started,
  countIf(step3 > step2 AND step2 > step1) AS completed
FROM (
  SELECT person_id,
    minIf(timestamp, event = '$pageview') AS step1,
    minIf(timestamp, event = 'checkout_started') AS step2,
    minIf(timestamp, event = 'checkout_completed') AS step3
  FROM events
  WHERE timestamp > now() - INTERVAL 30 DAY
    AND event IN ('$pageview', 'checkout_started', 'checkout_completed')
  GROUP BY person_id
)
```

This uses first occurrences only; for conversion windows prefer a `FunnelsQuery` or the insight UI and say so.

## Weekly retention (first seen cohort)

```sql
SELECT toStartOfWeek(first_seen) AS cohort,
  count() AS persons,
  countIf(active_next_week) AS retained
FROM (
  SELECT person_id, min(timestamp) AS first_seen,
    max(timestamp) >= min(timestamp) + INTERVAL 7 DAY AS active_next_week
  FROM events
  WHERE timestamp > now() - INTERVAL 90 DAY
  GROUP BY person_id
)
GROUP BY cohort ORDER BY cohort
```

## Sampling

```sql
SELECT count() * 10 AS approx_events
FROM events SAMPLE 0.1
WHERE timestamp > now() - INTERVAL 90 DAY
```

Report sampled numbers as estimates.

## Checks before trusting a result

- The project is the expected one (see SKILL.md).
- The time range and time zone are stated.
- Internal or test traffic is excluded (filter by `$host`, an internal-user property or a test cohort).
- `person_id` versus `distinct_id`: count people with `person_id`; one person can have several distinct ids.
