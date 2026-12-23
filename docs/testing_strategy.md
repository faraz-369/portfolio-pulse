# Testing strategy

## Layers

| Layer | Files | Runs on | Purpose |
|---|---|---|---|
| API/behaviour | `test_api.py`, `test_processing.py`, `test_reporting_lifecycle.py`, `test_tenant_isolation.py`, `test_regressions.py` | in-memory SQLite, FastAPI `TestClient` | Exercise routes end to end with realistic sessions |
| Configuration | `test_config.py` | pure Python | Production/development settings rules |
| Seed/migration helpers | `test_demo_accounts.py` | SQLite | Demo email migration idempotency |
| Database constraints | `test_postgres_integration.py` | real PostgreSQL | Composite tenant FKs, partial unique index, rollback, real ingestion |
| Browser workflow | `frontend-next/e2e/phase4-workflow.spec.ts` | Playwright + temporary SQLite API | Company setup, submitter provisioning, CSV correction, review/approval, analytics, activity and logout |
| Arithmetic | `test_kpis.py` | pure Python | Decimal behaviour |

## Fixtures

`tests/conftest.py` builds an in-memory SQLite engine and `Base.metadata.create_all`,
then creates:

- one organisation,
- one admin (`admin@example.com`), one analyst, one viewer (password `TestPassword123!`),
- the default reporting template.

Each test gets a fresh database, so tests are order-independent. `token()` and
`client` are the shared helpers.

## Why SQLite for the default suite

Speed and isolation. The trade-off is that SQLite does not enforce composite
foreign keys or partial indexes the same way PostgreSQL does. Those invariants
are therefore covered by a separate suite that only runs against PostgreSQL.

## PostgreSQL integration tests

Use a newly created PostgreSQL container with no named volume, a unique
container name, and a loopback-only random port. The README provides a
PowerShell example. Do not reuse the existing application/baseline containers
or point this fixture at Supabase.

Safety rails:

- The fixture `pytest.skip`s when the variable is unset, so the default run does
  not pretend to cover PostgreSQL.
- It `pytest.fail`s unless the database name ends in `_test`.
- It drops and recreates tables only in that database.

Without the variable, those five tests are **skipped**, not passed. CI runs
them against its own isolated PostgreSQL service.

## Browser tests

`npm run test:e2e` starts the API with a temporary SQLite database under the
system temp directory and seeds synthetic admin/analyst users. It starts the
Next.js development server on ports 3100/8101 (or the production build when
`PORTFOLIOPULSE_E2E_PRODUCTION_FRONTEND=true`, as CI does), runs the complete browser
workflow, then shuts down both servers and removes the temporary database.
The test runner has `reuseExistingServer: false`; it never attaches to an
already running app. It does not read `.env` or use Docker/Supabase.

## Regression suite

`test_regressions.py` exists because every defect in `docs/ISSUE_REGISTER.md`
needed a test that would have caught it. Naming is
`test_<area>_<defect>_<expected_behaviour>` so a failure points at the defect.

## Coverage

Current: **89%** overall (1071 statements, 117 missed), measured with the
PostgreSQL variable set so all tests execute.

Weakest module: `processing.py` at 79%. The missing lines are concentrated in
the large `parse_and_validate` function — individual validation rules that the
happy-path tests never reach. Next step is table-driven tests, one case per
rule.

## CI

`.github/workflows/ci.yml` runs two jobs:

1. **test** — lint (`ruff check .`) and `pytest -q` with a PostgreSQL 16 service
   and `PORTFOLIOPULSE_TEST_DATABASE_URL` set, so the integration tests run
   rather than skip.
2. **migrations** — `alembic upgrade head` on an empty database followed by
   `alembic check`. This is the only check that catches a revision which cannot
   be applied from scratch (see ADR-004).

## What is not tested

- Concurrency beyond one mocked race.
- Load, latency, and memory.
- Recovery from a failed migration mid-chain.
- Authorisation for every role × endpoint combination; the matrix is sampled,
  not exhaustive.
