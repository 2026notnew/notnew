# Tests

- `npm test` runs every unit test (`scripts/*.test.mjs`, `tests/data/*.test.mjs`). CI runs it on every PR with lint and `tsc`.
- `npm run test:data` runs the data-quality checks (`tests/data/checks.mjs`) against `DATABASE_URL`. Read-only; use a SELECT-only role.
  Red checks fail only on offenders missing from `tests/data/baselines/`. `--update-baselines` records today's offenders;
  `--out DIR` writes report.md/json; `--email TO --state FILE` mails only when there is a new problem.
- Nightly on Minimalist: `deploy/data-checks/` (launchd, 03:30).
- `category-depth` is info-only until the category-audit decision; then change its severity to `red`.
- Plan and later phases (Playwright, crawlers, visual, agentic): project file test-suite/TEST-SUITE-PLAN.md.
