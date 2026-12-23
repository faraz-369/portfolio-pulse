# Production Readiness Report

**Last updated:** 2026-12-07
**Overall status:** Phase 1 remains partially diagnosed. Public registration has been disabled at the user's request; the production sign-in error remains unresolved. The full reporting journey remains unverified.

## Safety boundaries

- Two non-mutating production sign-in attempts used synthetic invalid credentials.
  No successful production sign-in or account creation was performed.
- No production database write, migration, seed, or role/policy change was performed.
- Supabase project metadata, table inventory, migration inventory, and aggregate log counts were read only.
- No credentials, connection strings, or secret values were accessed or recorded.

## Phase 1 — Diagnose the live application

### Repository and deployment configuration

- GitHub `main` was verified at commit `7434d5445caafedce5613a31a3594cbe67ec62bd` (`Configure Vercel multi-service deployment`).
- The committed [`vercel.json`](../vercel.json) routes public traffic to `frontend-next` and configures `backend` as an internal FastAPI service, with a `BACKEND_URL` binding from Next.js to FastAPI.
- The production frontend is reachable at `https://portfolio-pulse-main.vercel.app/login`. The sign-in page loads.
- The production deployment's deployed commit, Vercel project settings, service build status, runtime logs, and configured environment-variable presence are **not verified**. The Vercel dashboard requires authentication unavailable in this session.
- The frontend API helper resolves `BACKEND_URL` at request time and appends `/api/v1`. If the Vercel binding is missing, it raises a user-safe `ApiError`; Vercel logs are needed to establish whether this path occurred.

### Authentication implementation

- The public registration endpoint and registration UI were removed at the user's request. The login page remains available; this does not address the separate production sign-in server error.
- Organization provisioning remains an administrative/bootstrap operation. An administrator can create company-bound submitter accounts after signing in.
- Before registration was removed, its focused backend tests passed (3 passed) and a local browser registration journey passed (1 test). Those registration tests and UI are no longer part of the current code.
- After removing the registration endpoint and its three tests, the backend suite passes (91 passed, 5 skipped); the skipped tests require `PORTFOLIOPULSE_TEST_DATABASE_URL` and PostgreSQL. Ruff passes on changed backend files.
- Frontend ESLint, `npx tsc --noEmit`, and the Next.js production build pass. ESLint reports two pre-existing unused-parameter warnings in `src/app/(app)/companies/[id]/actions.ts`.
- The latest Next.js build no longer includes a `/register` route. Sign-in remains available in source.
- A Playwright test against the locally built frontend and an isolated temporary SQLite database passes for sign-up, session persistence after refresh, logout, and sign-in.
- An administrator can create a company-bound submitter, but that is not self-service registration or organization onboarding.
- Login uses a case-insensitive email lookup, Argon2 password verification, a signed short-lived JWT, and an `HttpOnly`, `SameSite=Lax` cookie with `Secure` enabled in production. The cookie/token lifetime is one hour. These are source-code findings, not verification of deployed settings or browser behavior.
- Two production UI sign-in attempts used synthetic, invalid addresses at `example.invalid` and a non-real password; no account was created. Both returned “The server couldn't complete that request.” Browser tooling did not capture the upstream HTTP status or FastAPI request, so the specific failing service remains unproven.
- The login client maps a 5xx response without a more specific detail to that message. This is evidence of a server-error path, but it does not distinguish a Next.js function, binding, FastAPI, or database failure.

### Supabase production database evidence

- The Supabase project named `PortfolioPulse` is `ACTIVE_HEALTHY`.
- Read-only inventory of its `public` schema returned **no tables**; its migration inventory returned **no migrations**.
- In the queried 2026-12-07 00:00–16:20 UTC window, Supabase logs contained 47 Auth, 80 PostgreSQL, and 9 PostgREST events. Eighteen PostgreSQL event messages matched “does not exist”; aggregate checks did not match those events to `users`, `organizations`, or `report_submissions`. These events cannot currently be attributed to the PortfolioPulse Vercel backend.
- The backend models use the default `public` schema and login queries the `users` table. **If** Vercel's `DATABASE_URL` points to this Supabase project, the absent schema is sufficient to prevent normal authentication and business operations. Whether Vercel points to this project is not verified.
- No database credentials were inspected. No production data was changed.

### Root-cause assessment

**Confirmed:** public self-service registration is absent from the current source by request. The selected Supabase project has no public application tables and no recorded migrations.

**Not yet proven:** whether the deployed frontend is the latest commit; whether its service binding resolves; whether the FastAPI service is receiving requests; whether its production environment variables are present and valid; whether its `DATABASE_URL` points to the inspected Supabase project; and which specific backend/database error caused the observed sign-in failure.

The Supabase schema state is a strong candidate cause only if the Vercel backend uses this project. A Vercel production URL and correlated Vercel runtime logs are required to establish causality and inspect browser/network behavior.

## Verification run so far

- Vercel configuration JSON and service-routing shape: passed locally.
- Next.js lint and production build: passed locally; lint reported two pre-existing unused-parameter warnings in the existing company actions file.
- API URL helper checks for local configuration, binding URL normalization, and missing Vercel binding: passed locally.
- Backend tests: 94 passed, 5 skipped; the skipped PostgreSQL integration tests were not run because no isolated PostgreSQL test URL was configured. Ruff passed on changed backend files.
- Registration browser journey against the locally built frontend and isolated temporary SQLite: previously passed (1 test), but that registration feature and its test have since been removed.
- Reporting workflow browser journey: **not passed**. Attempts exposed several stale selectors, which were corrected. In the latest serial run, template creation succeeded, but period creation did not finish: the browser received an HTTP 200 server-action response while the form remained in its “Creating…” state, and no period appeared in the page. An earlier attempt progressed through report correction and reviewer recording but did not expose the administrator approval control. Approval, analytics, activity, and final logout therefore remain unverified.
- Production page load and two non-mutating invalid-credential sign-in attempts: page loaded; both sign-ins returned a server-error message; upstream status not captured.
- Vercel runtime/build logs and deployment settings: unavailable because dashboard authentication is not present.

## Phase 2 — Authentication implementation

- Public self-service registration is disabled in the current source at the user's request; the login UI and API remain.
- The generic production sign-in error is still unresolved. Current evidence points to a server/API failure, but Vercel runtime logs and the deployed database target are unavailable for inspection.
- The Supabase inventory remains read-only. No production migration or database write has been run.

## Phases 3–6

Not yet completed. The browser test has not verified the full reporting workflow; period creation remains stuck in its pending UI state. Approval, analytics, activity history, and final logout are unverified. PostgreSQL integration tests, production reliability/security audit, production smoke testing, and product polish remain outstanding. Diagnose the period action before publication.

## Blockers and requested inputs

1. Share the Vercel deployment/project page or provide redacted build/runtime log excerpts around the sign-in attempt, including timestamps and request IDs if available. Do not include secret values or personal data.
2. Provide redacted Vercel runtime/build logs and confirm required environment-variable names/presence, especially the internal backend binding and database URL configuration. Never include secret values.
3. Review the proposed production migration and first-admin procedure. Explicit approval is required before any production schema/data write.

## Update 2026-12-23 (supersedes the browser-test status above)

- **Forms stuck in their pending state: fixed.** The server action succeeded but the page never updated. In a repeated check, 13 of 14 period creations froze on the original code and 0 of 14 after removing `src/app/(app)/loading.tsx`. Removing the `revalidatePath` calls instead also stopped it, so the fault is in how the route-level loading boundary and revalidation interact. Do not re-add that file without repeating the check.
- **Backend crash with Supabase's transaction pooler (port 6543): fixed.** `NullPool` was given pool-sizing options, so the engine raised `TypeError` at import. `tests/test_session.py` covers it. Whether this caused the live sign-in error is unproven, because the Vercel settings and logs were not available.
- Review and decision confirmations now appear as a toast, because the form that showed them is removed on success. The audit log names each outcome, for example "submission approved". The Inter font is now applied.
- **Browser workflow: passed** against the production build, from company setup to sign-out.
- **Still outstanding:** live sign-in returns a server error; production migrations and a first administrator need the owner's approval; the five PostgreSQL tests run only in CI.
