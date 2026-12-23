# Issue register

Every issue found during the 2026-12-07 audit. "Reproduced" means a command
demonstrated the defect before the fix; "Inspection" means it was found by
reading code. Status is **Fixed**, **Open**, or **Documented** (accepted, written
down, not changed).

Severity reflects user or data impact, not effort.

| ID | Title | Severity | Found by | Reproduced | Status |
|---|---|---|---|---|---|
| ISS-001 | Shipped verification claims contradicted the code | Medium | Inspection | No | Fixed |
| ISS-002 | Production secret documented as "≥32 chars"; code requires exactly 64 hex | Medium | Inspection | No | Fixed |
| ISS-003 | Admin could review their own upload (no separation of duties) | Medium | Test | Yes | Fixed |
| ISS-004 | Email unique only per organisation while login uses email alone | High | Test | Yes | Fixed |
| ISS-005 | Case-variant company identifier returned 500 instead of 409 | Low | Test | Yes | Fixed |
| ISS-006 | Replay of an identical upload could disclose another company's submission | Medium | Test | Yes | Fixed |
| ISS-007 | Concurrent identical upload returned 500 instead of a replay | Low | Inspection | No | Fixed |
| ISS-008 | Over-precise / out-of-range metrics raised a DB error | Low | Test | Yes | Fixed |
| ISS-009 | Header-only CSV could be accepted as pending review | Low | Test | Yes | Fixed |
| ISS-010 | `parse_and_validate` has large uncovered branches | Low | Coverage | — | Open |
| ISS-011 | No login rate limiting, token revocation, password reset, or MFA | Medium | Inspection | — | Open |
| ISS-012 | Alembic history is metadata-driven and not reproducible | Medium | Inspection | Yes | Documented |
| ISS-013 | Compose requires `.env` but setup does not create it | Low | Inspection | Yes | Fixed |
| ISS-014 | Default template selection ignores periods bound to an inactive template | Low | Inspection | No | Open |
| ISS-015 | Company create returned 200 instead of 201 | Low | Test | Yes | Fixed |

---

## ISS-001 — Stale verification claims

**Where.** `README.md` (verification paragraph), `docs/RELEASE_VERIFICATION.md`
§6.

**Evidence.** Claimed "34 tests passed; Ruff passed". Actual baseline:
`pytest` → `54 passed, 5 skipped`; `ruff check .` → `35 errors`.

**Fix.** Both documents rewritten to the measured numbers and now point at
`docs/BASELINE_VERIFICATION.md`, which records commands and exit status.

**Why it matters.** A CV/portfolio project whose own evidence document is wrong
is worse than one with no evidence document. This was the first thing fixed.

---

## ISS-002 — Secret length mismatch

**Where.** `README.md` line 56, `docs/security.md` line 5 vs
`backend/app/core/config.py::_validate_configuration`.

**Evidence.** Docs said "at least 32 characters". Code:
`re.fullmatch(r"[0-9a-fA-F]{64}", self.secret_key)` — exactly 64 hex chars.

**Fix.** Docs corrected. The code is the authority; a 64-hex requirement is
stricter and intentional (32 bytes of entropy encoded as hex).

---

## ISS-003 — No separation of duties

**Where.** `app/lifecycle.py::mark_reviewed`.

**Evidence.** `test_submitter_cannot_review_their_own_submission` failed before
the fix: an admin who uploaded a file could immediately review it.

**Fix.** `_ensure_not_own_work` blocks the uploader from reviewing. Decision is
deliberately *not* blocked — see ADR-006 for the deadlock that rule caused.

**Test.** `test_submitter_cannot_review_their_own_submission`,
`test_admin_may_decide_a_submission_they_uploaded_once_someone_else_reviewed`.

---

## ISS-004 — Email shadowing across tenants

**Where.** `app/models.py` (`uq_user_org_email`), `app/security.py::find_user_by_email`.

**Evidence.** Login queries `WHERE lower(email) = :email` with no tenant. With
per-organisation uniqueness, two rows could match. A test inserting
`ADMIN@EXAMPLE.COM` in a second organisation demonstrated the ambiguity.

**Fix.** Case-insensitive unique index `uq_user_email_lower` on `lower(email)`,
normalisation of stored addresses, and a migration that refuses to run if
duplicates exist.

**Test.** `test_database_rejects_an_email_used_by_another_organisation`,
`test_login_is_case_insensitive_for_the_stored_email`.

**Migration.** `0006_identity_indexes`.

---

## ISS-005 — 500 on case-variant company identifier

**Where.** `app/main.py::create_company`, `app/schemas.py::CompanyIn`.

**Evidence.** Creating `CASE-1` then `case-1` raised
`sqlite3.IntegrityError: UNIQUE constraint failed: companies.organization_id,
companies.slug` and surfaced as HTTP 500. Identifiers were also stored with
surrounding whitespace.

**Fix.** The schema normalises identifiers (upper-case, collapsed whitespace,
character allow-list). A global `IntegrityError` handler converts any remaining
constraint race into 409.

**Test.** `test_company_identifier_case_collision_returns_conflict_not_server_error`,
`test_company_identifier_is_normalised_so_lookup_matches_the_csv`.

---

## ISS-006 — Replay information leak

**Where.** `app/processing.py::_replay`.

**Evidence.** Any caller in the organisation who submitted a byte-identical
file received the existing submission regardless of which company it belonged
to.

**Fix.** A `company_submitter` receives a replay only for their own company or
their own upload; otherwise the response is an opaque error, so the checksum
cannot be used to probe for another company's file.

**Test.** Covered by the replay path in `test_regressions.py`; the tenant
integration tests assert cross-tenant denial.

---

## ISS-007 — Upload race returns 500

**Where.** `app/processing.py::ingest`.

**Evidence.** Two concurrent identical uploads both pass the checksum read and
race to insert; the loser raised `IntegrityError` and returned 500 because the
pre-check was assumed to be authoritative.

**Fix.** `except IntegrityError` rolls back, re-reads the winning submission and
returns it as an idempotent replay.

**Test.** `test_duplicate_upload_race_returns_the_original_submission`
(monkeypatches the pre-check to force the race).

---

## ISS-008 — Numeric overflow reaches the database

**Where.** `app/processing.py::_parse_metric_value`.

**Evidence.** A revenue of `100000000000000000000` and a customer count of
`99999999999999999999` were not rejected during validation.

**Fix.** Values are range-checked against `NUMERIC(18,2)` and signed 32-bit
integer limits before insert, and reported as `out_of_range`.

**Test.** `test_csv_decimal_beyond_storage_precision_is_a_validation_error`,
`test_csv_integer_beyond_storage_range_is_a_validation_error`.

---

## ISS-009 — Empty CSV accepted

**Where.** `app/processing.py::parse_and_validate`.

**Evidence.** A header-only file produced zero valid rows and zero errors, so
the submission advanced to `pending_review` with nothing in it.

**Fix.** `empty_rows` is raised when a header exists but no data rows do;
`encoding` is raised for a non-UTF-8 payload.

**Test.** `test_csv_header_only_upload_is_rejected_as_empty`,
`test_csv_blank_rows_only_upload_is_rejected_as_empty`,
`test_csv_non_utf8_upload_reports_encoding_issue`.

---

## ISS-010 — Untested validation branches

**Where.** `app/processing.py::parse_and_validate` (79% coverage).

**Fix.** Not changed. The uncovered ranges are listed in
`docs/BASELINE_VERIFICATION.md` §3. Next step: table-driven tests per rule
(`required_metric`, `period_registered`, `template_period_mismatch`,
`company_access`, `single_company_period`, `resubmission_context`).

---

## ISS-011 — Missing account-security features

**Where.** `app/security.py`, `app/main.py::login`.

**Not present:** login rate limiting, token revocation, refresh rotation,
password reset, MFA.

**Impact.** A stolen token is valid for its full lifetime; online password
guessing is unbounded.

**Recommendation.** Edge rate limiting first (cheap, effective), then a
`token_version` column for revocation, then a reset flow. Out of scope for this
audit because each is a product decision with UX implications.

---

## ISS-012 — Migration history is not reproducible

**Where.** `alembic/versions/0001_initial.py`, `0004_reporting_lifecycle.py`.

**Evidence.** `0001` calls `Base.metadata.create_all`, so a fresh database gets
today's models. `0004` returns early when `reporting_templates` exists, skipping
its DDL. `alembic check` is therefore weaker evidence than it appears.

**Fix.** Documented in ADR-004; a CI job now upgrades an empty database to
`head` and runs `alembic check`. Rewriting `0001` is deferred to before the first
production release because it cannot be validated against a real historical
database from here.

---

## ISS-013 — `.env` missing blocks Compose

**Where.** `docker-compose.yml` (`env_file: .env`), `README.md`.

**Evidence.** `Test-Path .env` → `False` in a clean checkout; `docker compose up`
fails with "env file not found" because the file is referenced but absent.
`README.md` step 3 tells the user to copy `.env.example`, so this is a
first-run trap rather than an undocumented requirement.

**Fix.** Resolved since: `docker-compose.yml` no longer uses `env_file`, and the
README quick start uses `.env.local.example`.

**Original note.** Not changed. `docs/DEPLOYMENT_GUIDE.md` and the README both state the
copy step, and the deployment guide lists the symptom and fix. A future
improvement is to drop `env_file` and rely on `environment:` defaults, or add a
`make setup` target that creates `.env`.

---

## ISS-014 — Default template selection ignores inactive templates

**Where.** `app/processing.py::ingest` (`template_id is None` branch).

**Behaviour.** Without an explicit `template_id`, only active templates are
considered. A reporting period bound to a template that has since been
superseded cannot be uploaded to without passing `template_id` explicitly.

**Impact.** Low in the shipped UI, which passes the period's `template_id`.
Confusing for direct API clients, which get "Select a reporting template for
this upload".

**Recommendation.** Resolve the template from `reporting_period.template_id`
first, and only fall back to active templates. Left open because it changes
selection semantics and needs a product decision.

---

## ISS-015 — Company create returned 200

**Where.** `app/main.py::create_company`.

**Evidence.** `test_company_create_returns_created` expected 201 and got 200.

**Fix.** Route declares `status_code=201`; the two test helpers that asserted
200 were updated.
