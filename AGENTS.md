# agent-skills

Public agent skills and shared mise tasks (baseline guard, release checks, cloud hook) that other repositories pin
by commit in their `mise.toml` and `mise.lock`. Keep it generic: no company, product or personal details.

## Commands

- `mise run test` runs the tests; `mise run pre-submit` runs the tests and the baseline guard on this repository.
- `mise run push` runs the gate and pushes to main. `mise tasks` lists the rest.

## Rules

- Every change to a task or a library has a test in `tests/` (coarse, with a happy path).
- Repositories pick up a change only when their pin moves; say in the commit what a pinning repository must do.
- Lines under 120 columns, no emojis, no code comments unless they explain a choice the code cannot show.

## Where to find things

- Skills: `skills/<name>/SKILL.md` (the baseline checklist is `skills/baseline/SKILL.md`).
- Shared tasks: `tasks/` (guard, security headers, release); their libraries: `lib/`.
- Tests: `tests/`.
