# PortfolioPulse

**Live demo:** [portfolio-pulse-sand.vercel.app](https://portfolio-pulse-sand.vercel.app) (choose **Try the demo**; no account needed)

**GitHub repository:** [`faraz-369/portfolio-pulse`](https://github.com/faraz-369/portfolio-pulse)

A standalone business-portfolio reporting platform demonstrating application engineering with FastAPI, PostgreSQL, SQLAlchemy 2, Alembic, CSV ingestion, deterministic KPIs, JWT authentication and role-based access control. **Next.js is the primary application interface**; the existing Streamlit client remains available as an optional legacy/demo frontend.

> **Project provenance:** PortfolioPulse is an independently built demonstration project. It is not NIC Faisalabad software, does not reproduce a proprietary system, and uses synthetic data only.

## Features
- Organisation-scoped users, companies, reporting periods, submissions and metrics.
- JWT login and Argon2 password hashing.
- Admin, analyst, viewer and company-bound submitter permissions.
- Organisation-scoped, versioned reporting templates bound to reporting periods.
- CSV validation with actionable row/column errors and retained invalid submissions.
- Submission review and approval lifecycle with analyst review, admin decisions and resubmission history.
- SHA-256 idempotent retry handling and PostgreSQL tenant-consistency constraints.
- Approval-gated Decimal analytics; unapproved, rejected and superseded submissions are excluded.
- Submission transition history, processing logs and audit records.
- Alembic migration, repeatable demo seed, sample CSVs.
- Responsive Next.js workspace with company administration, reporting setup, context-checked CSV upload/correction, review and decision controls, period-aware analytics, paginated activity and reports, and account settings.
- Optional Streamlit workspace preserved for existing demos and workflows.
- Pytest suite, Ruff configuration, Docker Compose and GitHub Actions.

## Going live

Vercel hosts the website and API, and Neon hosts PostgreSQL. See [docs/LIVE_SETUP.md](docs/LIVE_SETUP.md). An optional "Try the demo" button gives visitors view-only access to synthetic data.

## Quick start (Windows + VS Code)

PortfolioPulse's root `.env` is not used by the local Compose stack. Compose is pinned to a local-only PostgreSQL URL and does not inject the root `.env`; migrations are a separate, explicit command. This avoids accidentally using a developer's remote database URL.

1. Install Docker Desktop and start it.
2. Before starting a local stack, inspect your running containers and volumes. Use a new Compose project name; do not reuse or remove a project volume that may contain data.
3. Use a project name that is not already present (the example below is separate from the existing `portfoliopulse-main` project).
4. Start only the local database:

```powershell
docker compose --env-file .env.local.example -p portfoliopulse-next-local up -d db
```

5. Apply migrations to that new local database explicitly:

```powershell
docker compose --env-file .env.local.example -p portfoliopulse-next-local --profile tools run --rm migrate
```

6. Start the API and primary Next.js frontend:

```powershell
docker compose --env-file .env.local.example -p portfoliopulse-next-local up --build -d backend frontend-next
```

The backend does **not** run migrations at application startup and does **not** seed demo data automatically. If the example project name already exists, choose a different unused name rather than deleting its volume. These commands do not connect to Supabase.

- API: http://localhost:8000
- Swagger: http://localhost:8000/docs
- Health: http://localhost:8000/health
- Readiness: http://localhost:8000/ready
- Next.js: http://localhost:3000

The root `.env` is never copied, read into a container, or overwritten by these instructions. `.env.local.example` contains local development placeholders only.

### Local demo accounts
These are local development/demo credentials only. Do not use them in production.

| Role | Email | Password |
|---|---|---|
| Admin | `admin@portfoliopulse.example.com` | `ChangeMe123!` |
| Analyst | `analyst@portfoliopulse.example.com` | `ChangeMe123!` |
| Viewer | `viewer@portfoliopulse.example.com` | `ChangeMe123!` |

Demo data is created only by an explicit development command against the local Compose database. With the stack running, opt in for that one command:

```powershell
docker compose --env-file .env.local.example -p portfoliopulse-next-local exec -e ENABLE_DEMO_SEEDING=true backend python -m scripts.seed_demo_data
```

The seed is idempotent and preserves existing passwords. It also safely updates legacy `.local` demo email addresses in place, preserving IDs, organization associations, roles, activation states and password hashes. The local demo password defaults to `ChangeMe123!`; set `DEMO_PASSWORD` in the development `.env` before seeding to choose another. Demo seeding is rejected outside development and production settings reject both demo-seeding opt-in and `DEMO_PASSWORD`.

The checked-in Compose file and `.env.local.example` are for isolated local development, not production deployment. Production must explicitly configure `ENVIRONMENT=production`, `SECRET_KEY` (exactly 64 hexadecimal characters, i.e. 32 bytes, and not a development default), `DATABASE_URL` (PostgreSQL), and `CORS_ORIGINS` (comma-separated HTTPS origins). Production also rejects the local database password, SQLite URLs, demo credentials, and demo-seeding opt-in. The application validates these settings before creating the FastAPI app or database engine. Use a managed secret source and a production deployment configuration; none is provided in this project.

## Complete the reporting workflow
1. Sign in to Next.js as the local demo admin.
2. In **Reporting setup**, define a reporting template and register a period against its immutable version.
3. Add a company and provision a company-bound submitter account.
4. Sign in as the submitter and upload a CSV for the selected company and period. The server verifies that the CSV context matches the selected values.
5. Correct a validation-failed or rejected submission using **Upload correction** to preserve its resubmission link.
6. An analyst records a review; an administrator separately approves or rejects the submission with a reason.
7. Confirm that only approved submissions appear in period-aware analytics and inspect the submission timeline and activity history.
8. Use the existing Streamlit frontend only when specifically needed for legacy demos.

Template CSVs begin with `company_identifier,reporting_year,reporting_month`, followed by the selected template's metric keys in template order. The initial migrated/demo template includes:
`revenue,expenses,customer_count,new_customers,employee_count,cash_balance`

Invalid submissions are saved with status `validation_failed` and HTTP 422 plus structured errors. Corrected submissions create new history entries and do not overwrite earlier submissions. Portfolio analytics use only approved data, selecting each company's latest approved report; missing metric values remain `null`. Revenue/expenses/profit and new customers are flows; customer, employee, and cash balance are snapshots.

## Useful commands
```powershell
docker compose --env-file .env.local.example -p portfoliopulse-next-local exec backend pytest -q
docker compose --env-file .env.local.example -p portfoliopulse-next-local exec backend ruff check .
docker compose --env-file .env.local.example -p portfoliopulse-next-local --profile tools run --rm migrate
docker compose --env-file .env.local.example -p portfoliopulse-next-local exec -e ENABLE_DEMO_SEEDING=true backend python -m scripts.seed_demo_data
```

Run the Next.js frontend outside Compose against the local API:

```powershell
Set-Location frontend-next
npm ci
$env:API_BASE_URL = "http://localhost:8000/api/v1"
npm run dev
```

The Streamlit frontend remains opt-in:

```powershell
docker compose --env-file .env.local.example -p portfoliopulse-next-local --profile streamlit up --build -d frontend
```

### PostgreSQL integration tests
The normal suite uses in-memory SQLite. PostgreSQL integration tests require a **new disposable PostgreSQL container with no named volume**, bound only to loopback. Never point the fixture at the app's local database, an existing container/volume, or Supabase: the fixture drops and recreates tables in the `_test` database.

Example PowerShell setup for an isolated PostgreSQL 17 test container:

```powershell
$testContainer = "pp-phase4-test-" + [guid]::NewGuid().ToString("N")
docker run -d --rm --name $testContainer --tmpfs /var/lib/postgresql/data:rw,size=1g -p 127.0.0.1::5432 -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_USER=portfolio -e POSTGRES_DB=portfoliopulse_test postgres:17
$testPort = [int]((docker port $testContainer 5432/tcp).Split(":")[-1])
do { Start-Sleep -Seconds 1; docker exec $testContainer pg_isready -U portfolio -d portfoliopulse_test } while ($LASTEXITCODE -ne 0)
$env:PORTFOLIOPULSE_TEST_DATABASE_URL = "postgresql+psycopg://portfolio@127.0.0.1:$testPort/portfoliopulse_test"
Set-Location backend
& ..\.venv\Scripts\python.exe -m pytest -q tests\test_postgres_integration.py
Remove-Item Env:\PORTFOLIOPULSE_TEST_DATABASE_URL
docker stop $testContainer
```

The container uses a generated unique name, a tmpfs database directory, a random loopback port and trust authentication inside this isolated test instance; it creates no Docker volume. Stop only the exact container created in this test after completion. For local manual backend settings, use a separate `backend\.env` based on `.env.local.example`; do not copy, display or overwrite the root `.env`.

### Browser end-to-end test

The Playwright workflow starts FastAPI against a temporary SQLite file, creates synthetic admin/analyst users, and starts the Next.js dev server on dedicated local ports. It does not read the root `.env`, use Docker, or contact Supabase:

```powershell
npm --prefix frontend-next ci
npm --prefix frontend-next run test:e2e
```

CI tests the production build instead. To do the same locally, run `npm --prefix frontend-next run build` and set `$env:PORTFOLIOPULSE_E2E_PRODUCTION_FRONTEND = "true"` first. The dev server compiles pages on demand and can be too slow for the test's time limits.

## API overview
All endpoints are under `/api/v1`. See Swagger for schemas and interactive requests.
- Auth: `/auth/login`, `/auth/me`, `/auth/change-password`
- Companies: `/companies`
- Templates: `/reporting-templates`, `/reporting-templates/{id}/versions`
- Reporting periods: `/reporting-periods`
- Reports: `/reports/upload`, `/reports`, `/reports/{id}`, `/reports/{id}/errors`, `/reports/{id}/logs`, `/reports/{id}/events`, `/reports/{id}/review`, `/reports/{id}/decision`
- Analytics: `/analytics/companies/{id}/overview`, `/analytics/companies/{id}/trends`, `/analytics/portfolio/overview`
- Logs: `/audit-logs`, `/processing-logs`

## Tests
Backend tests use in-memory SQLite for isolated API/business tests; the optional PostgreSQL tests use a newly created disposable `_test` container. Playwright covers the browser workflow end to end using a temporary SQLite database. None of these test targets use the local demo database or Supabase. The suite covers authentication, template setup/versioning, context-checked upload and correction, review/approval, analytics, pagination, activity, tenant isolation and database-enforced relationships.

## Limitations
- Imports are synchronous and bounded by `MAX_UPLOAD_BYTES`.
- Refresh-token rotation, password reset email, MFA, advanced tenant provisioning, background queues and cloud deployment are not included.
- Next.js is the primary frontend; Streamlit remains available behind the Compose `streamlit` profile.
- The app is a portfolio demonstration and has not undergone a professional security audit.
- The project does not claim real users, adoption, commercial outcomes or production deployment.

## Architecture
Start with `docs/REPOSITORY_MAP.md` for where everything lives, then
`docs/architecture.md`, `docs/database_design.md`, `docs/data_processing.md`,
`docs/api_reference.md`, `docs/security.md`, `docs/testing_strategy.md`,
`docs/deployment.md` and `docs/engineering_decisions.md`.

Decisions taken during the 2026-12-07 audit (including the migration-history and
separation-of-duties trade-offs) are recorded as ADRs in
`docs/DECISION_RECORDS.md`.

## Verification and known issues

- `docs/BASELINE_VERIFICATION.md` — every command run, with its actual result.
- `docs/ISSUE_REGISTER.md` — 15 issues with severity, evidence and status.
- `docs/SECURITY_REVIEW.md` — threat model, controls and residual risk.
- `docs/PRODUCT_SCOPE_AND_LIMITATIONS.md` — what exists and what does not.
- `docs/EVIDENCE_REPORT.md` — what is proven versus asserted.


## Product and engineering evidence pack

This repository also includes a product and evidence pack:
- `docs/PRODUCT_STRATEGY.md` — problem hypothesis, target users, workflow and scope.
- `docs/8_MONTH_ENGINEERING_ROADMAP.md` — an eight-month roadmap with evidence gates. This is a proposed plan, **not a claim that eight months have already been spent**.
- `docs/CLAIMS_AND_EVIDENCE.md` — maps professional claims to proof and explicitly identifies unsupported claims.
- `docs/ENGINEERING_DEFENSE.md` — technical questions and defensible answer frameworks.
- `docs/DEMO_AND_REVIEW_SCRIPT.md` — reproducible reviewer walkthrough.
- `docs/ENGINEERING_BACKLOG.md` — prioritised verification and product backlog.
- `docs/PERSONAL_CLAIM_LANGUAGE.md` — accurate portfolio and interview wording.

**Evidence standard:** a feature is not “verified” because code or a test file exists. Record the command, environment, commit and actual result. The eight-month roadmap is a future execution framework; do not represent it as completed history.

Project origin and professional-context boundaries are documented in [`docs/evidence/PROFESSIONAL_CONTEXT.md`](docs/evidence/PROFESSIONAL_CONTEXT.md). PortfolioPulse is an independent project with synthetic data; historical internship details and impact metrics remain unverified unless supported by approved evidence.

## Engineering correctness update

The implementation includes the following correctness changes:

- Reporting periods now use the actual last calendar day (including leap years).
- Password changes accept a validated JSON request body instead of URL query parameters.
- Successful login updates the user's `last_login_at` timestamp.
- CSV ingestion counts data records independently from validation-error count, normalises duplicate-row keys, ignores fully blank records, and flags short/malformed rows.
- All-invalid CSV submissions and validation errors are persisted and retrievable.
- Portfolio rollups use each company's latest report; company summaries distinguish cumulative flows from latest-period snapshots.
- Company trend output is ordered chronologically by reporting year and month.
- Regression tests cover leap-year month boundaries and the password-change flow.

Latest local verification (2026-12-24, Windows, Python 3.13): 107 backend tests passed and the 6 PostgreSQL tests were skipped because no local PostgreSQL was running. Ruff, ESLint, TypeScript and the production build pass, and the Playwright workflow passes against that build. The deployed site was checked on the same date: the demo opens the dashboard, companies, reports and analytics pages, wrong credentials are refused, and the demo account is kept out of reporting administration. Admin sign-in and uploads on the deployed site were not part of that check.

Earlier local verification (2026-12-07, Windows, Python 3.12 virtual environment, PostgreSQL 16 container): 78 tests passed and 5 were skipped; the 5 skipped tests are the PostgreSQL integration tests, which pass 5/5 when `PORTFOLIOPULSE_TEST_DATABASE_URL` points at an isolated database whose name ends in `_test`. Ruff passes with no findings. Alembic upgrades an empty PostgreSQL database to `0006_identity_indexes` and `alembic check` reports no schema drift. These results are specific to this workspace and do not establish a clean CI run or production readiness; see `docs/RELEASE_VERIFICATION.md` and `docs/BASELINE_VERIFICATION.md` for the full command log.


## What makes this project worth reviewing

PortfolioPulse is not presented as a generic CRUD dashboard or as a production-proven product. Its engineering thesis is a traceable portfolio-reporting workflow: tenant-scoped company records, periodic reporting, explainable CSV validation, financial metrics, and submission/audit history.

The signature review scenario is an end-to-end mixed-quality CSV submission followed by duplicate prevention, analytics verification, source traceability, and a cross-tenant access challenge. See [`docs/PRODUCT_DIFFERENTIATION.md`](docs/PRODUCT_DIFFERENTIATION.md) and [`docs/REVIEWER_CHALLENGE_PACK.md`](docs/REVIEWER_CHALLENGE_PACK.md).

### Proof, not adjectives

This repository separates implemented behaviour from tested behaviour, CI verification, external review, deployment, and adoption. See:
- [`docs/COMPETENCE_PROOF_STANDARD.md`](docs/COMPETENCE_PROOF_STANDARD.md)
- [`docs/AUTHORSHIP_AND_PROVENANCE.md`](docs/AUTHORSHIP_AND_PROVENANCE.md)
- [`docs/RELEASE_EVIDENCE_TEMPLATE.md`](docs/RELEASE_EVIDENCE_TEMPLATE.md)
- [`docs/EVIDENCE_LEDGER_TEMPLATE.csv`](docs/EVIDENCE_LEDGER_TEMPLATE.csv)
- [`docs/EXTERNAL_REVIEW_REQUEST.md`](docs/EXTERNAL_REVIEW_REQUEST.md)

**Important:** this project does not prove historical employment or eight months of NIC work. It is an independent project. Do not claim real customers, production use, external review, or eight months of elapsed development unless separate dated evidence supports those claims.
