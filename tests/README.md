# Tests

- `npm test` runs every unit test (`scripts/*.test.mjs`, `tests/data/*.test.mjs`). CI runs it on every PR with lint and `tsc`.
- `npm run test:data` runs the data-quality checks (`tests/data/checks.mjs`) against `DATABASE_URL`. Read-only; use a SELECT-only role.
  Red checks fail only on offenders missing from `tests/data/baselines/`. `--update-baselines` records today's offenders;
  `--out DIR` writes report.md/json; `--email TO --state FILE` mails only when there is a new problem.
- Nightly on Minimalist: `deploy/data-checks/` (launchd, 03:30).
- `stale-listings`, `sweep-health`, `source-blocked`: the "Too Late" audit (live finds not re-checked in 3+ days, sweep stopped or backlog over 7 days at the daily cap, source blocked over a day).
- `category-depth` is info-only until the category-audit decision; then change its severity to `red`.
- Plan and later phases (Playwright, crawlers, visual, agentic): project file test-suite/TEST-SUITE-PLAN.md.
