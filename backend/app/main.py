"""PortfolioPulse HTTP API.

This module is deliberately thin: it authenticates the request, authorises it,
scopes it to the caller's organisation, and delegates to a service module.
Business rules live in ``app.processing`` (ingestion), ``app.lifecycle``
(state machine) and ``app.analytics`` (read-only KPIs).
"""

import calendar
from datetime import UTC, date, datetime

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from app import analytics
from app.core.config import settings
from app.db.session import get_db
from app.demo_accounts import DEMO_ORGANIZATION_SLUG, DEMO_VIEWER_EMAIL
from app.lifecycle import approve_submission, mark_reviewed
from app.models import (
    AuditLog,
    Company,
    CompanyMetric,
    Organization,
    ProcessingLog,
    ReportingPeriod,
    ReportingTemplate,
    ReportSubmission,
    SubmissionEvent,
    User,
)
from app.processing import ingest, validation_errors_for
from app.reporting_templates import create_template, get_template, list_templates
from app.schemas import (
    ChangePasswordIn,
    CompanyIn,
    CompanyOut,
    CompanySubmitterIn,
    DecisionIn,
    LoginIn,
    PeriodIn,
    PeriodOut,
    ReportingTemplateIn,
    ReviewIn,
    TemplateVersionIn,
    TokenOut,
    UserOut,
)
from app.security import (
    create_access_token,
    find_user_by_email,
    get_current_user,
    hash_password,
    require_roles,
    verify_password,
)

app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Business Portfolio Reporting & Intelligence Platform",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.trusted_cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Verified against when the email does not exist, so a failed login takes the
# same time whether or not the account is real. This limits user enumeration
# through response timing.
_TIMING_DECOY_HASH = hash_password("timing-decoy-password-not-used-for-login")


# ---------------------------------------------------------------------------
# Error handling
# ---------------------------------------------------------------------------


@app.exception_handler(IntegrityError)
def _integrity_error_handler(request, exc: IntegrityError):
    """Turn an unforeseen constraint violation into a 409, never a 500."""
    return JSONResponse(
        status_code=409,
        content={"detail": "The request conflicts with existing data."},
    )


@app.exception_handler(OperationalError)
def _operational_error_handler(request, exc: OperationalError):
    return JSONResponse(
        status_code=503,
        content={"detail": "The database is temporarily unavailable."},
    )


# ---------------------------------------------------------------------------
# Serialisers and scoping helpers
# ---------------------------------------------------------------------------


def _template_payload(template: ReportingTemplate) -> dict:
    return {
        "id": template.id,
        "name": template.name,
        "description": template.description,
        "version": template.version,
        "is_active": template.is_active,
        "metrics": [
            {
                "metric_key": metric.metric_key,
                "label": metric.label,
                "data_type": metric.data_type,
                "unit": metric.unit,
                "is_required": metric.is_required,
                "minimum_value": metric.minimum_value,
                "maximum_value": metric.maximum_value,
                "sort_order": metric.sort_order,
            }
            for metric in sorted(template.metrics, key=lambda item: item.sort_order)
        ],
    }


def _audit(
    db: Session,
    org_id: str,
    user_id: str | None,
    action: str,
    entity_type: str,
    entity_id: str | None,
    details: dict | None = None,
) -> None:
    db.add(
        AuditLog(
            organization_id=org_id,
            user_id=user_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details_json=details or {},
        )
    )


def _visible_submission_clause(user: User):
    """The SQL predicate that limits a user to submissions they may read."""
    if user.role == "company_submitter":
        return or_(
            ReportSubmission.company_id == user.company_id,
            and_(
                ReportSubmission.company_id.is_(None),
                ReportSubmission.submitted_by == user.id,
            ),
        )
    return None


def _submission_for_user(submission_id: str, user: User, db: Session) -> ReportSubmission:
    statement = select(ReportSubmission).where(
        ReportSubmission.id == submission_id,
        ReportSubmission.organization_id == user.organization_id,
    )
    clause = _visible_submission_clause(user)
    if clause is not None:
        statement = statement.where(clause)
    submission = db.scalar(statement)
    if not submission:
        raise HTTPException(status_code=404, detail="Submission not found")
    return submission


def _company_for_user(company_id: str, user: User, db: Session) -> Company:
    company = db.scalar(
        select(Company).where(
            Company.id == company_id,
            Company.organization_id == user.organization_id,
        )
    )
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")
    if user.role == "company_submitter" and company.id != user.company_id:
        raise HTTPException(status_code=404, detail="Company not found")
    return company


def _submission_payload(submission: ReportSubmission, db: Session | None = None) -> dict:
    reviewed_by_name = None
    decided_by_name = None
    submitted_by_name = None
    if db is not None:
        actor_ids = {
            submission.submitted_by,
            submission.reviewed_by,
            submission.decided_by,
        }
        actor_ids.discard(None)
        actors = db.scalars(
            select(User).where(
                User.organization_id == submission.organization_id,
                User.id.in_(actor_ids),
            )
        ).all()
        names = {actor.id: actor.full_name for actor in actors}
        submitted_by_name = names.get(submission.submitted_by)
        reviewed_by_name = names.get(submission.reviewed_by)
        decided_by_name = names.get(submission.decided_by)
    return {
        "id": submission.id,
        "filename": submission.original_filename,
        "status": submission.submission_status,
        "company_id": submission.company_id,
        "reporting_period_id": submission.reporting_period_id,
        "template_id": submission.template_id,
        "submitted_by": submission.submitted_by,
        "submitted_by_name": submitted_by_name,
        "reviewed_by": submission.reviewed_by,
        "reviewed_by_name": reviewed_by_name,
        "reviewed_at": submission.reviewed_at,
        "decided_by": submission.decided_by,
        "decided_by_name": decided_by_name,
        "decided_at": submission.decided_at,
        "decision_reason": submission.decision_reason,
        "resubmission_of_id": submission.resubmission_of_id,
        "submitted_at": submission.submitted_at,
        "total_rows": submission.total_rows,
        "valid_rows": submission.valid_rows,
        "invalid_rows": submission.invalid_rows,
        "duplicate_rows": submission.duplicate_rows,
        "error_summary": submission.error_summary,
    }


def _log_payload(log: ProcessingLog, include_submission: bool = False) -> dict:
    payload = {
        "id": log.id,
        "event_type": log.event_type,
        "severity": log.severity,
        "message": log.message,
        "details_json": log.details_json,
        "created_at": log.created_at,
    }
    if include_submission:
        payload["submission_id"] = log.submission_id
    return payload


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------


@app.get("/health")
def health():
    """Liveness: the process is running. Never touches the database."""
    return {"status": "alive"}


@app.get("/ready")
def ready(db: Session = Depends(get_db)):
    """Readiness: the process can serve queries."""
    try:
        db.execute(select(1))
        return {"status": "ready", "database": "connected"}
    except Exception:
        raise HTTPException(status_code=503, detail="Database unavailable") from None


# ---------------------------------------------------------------------------
# Authentication
# ---------------------------------------------------------------------------


@app.post("/api/v1/auth/login", response_model=TokenOut)
def login(payload: LoginIn, db: Session = Depends(get_db)):
    user = find_user_by_email(db, payload.email)
    if user is None:
        verify_password(payload.password, _TIMING_DECOY_HASH)
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    if not user.is_active or not user.organization.is_active:
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    if not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    user.last_login_at = datetime.now(UTC)
    db.commit()
    return {"access_token": create_access_token(user)}


def _public_demo_viewer(db: Session) -> User | None:
    """The shared demo account, only while it is safe to hand out."""
    if not settings.enable_public_demo:
        return None
    user = find_user_by_email(db, DEMO_VIEWER_EMAIL)
    if (
        user is None
        or user.role != "viewer"
        or not user.is_active
        or not user.organization.is_active
        or user.organization.slug != DEMO_ORGANIZATION_SLUG
    ):
        return None
    return user


@app.get("/api/v1/auth/demo")
def demo_status(db: Session = Depends(get_db)):
    return {"enabled": _public_demo_viewer(db) is not None}


@app.post("/api/v1/auth/demo", response_model=TokenOut)
def demo_login(db: Session = Depends(get_db)):
    """Sign a visitor in to the synthetic tenant with read-only access."""
    user = _public_demo_viewer(db)
    if user is None:
        raise HTTPException(status_code=404, detail="The demo is not available")
    return {"access_token": create_access_token(user)}


@app.get("/api/v1/auth/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user


@app.get("/api/v1/users", response_model=list[UserOut])
def list_users(
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    return db.scalars(
        select(User)
        .where(User.organization_id == user.organization_id)
        .order_by(User.full_name, User.id)
    ).all()


@app.post("/api/v1/auth/change-password")
def change_password(
    payload: ChangePasswordIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    user.password_hash = hash_password(payload.new_password)
    _audit(
        db,
        user.organization_id,
        user.id,
        "password_changed",
        "user",
        user.id,
    )
    db.commit()
    return {"status": "password_changed"}


@app.get("/api/v1/organizations/me")
def organization_me(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    org = db.get(Organization, user.organization_id)
    return {"id": org.id, "name": org.name, "slug": org.slug}


# ---------------------------------------------------------------------------
# Companies
# ---------------------------------------------------------------------------


@app.get("/api/v1/companies", response_model=list[CompanyOut])
def list_companies(
    search: str | None = None,
    industry: str | None = None,
    status: str | None = "active",
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    response: Response = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Company).where(Company.organization_id == user.organization_id)
    if user.role == "company_submitter":
        stmt = stmt.where(Company.id == user.company_id)
    if search:
        stmt = stmt.where(Company.name.ilike(f"%{search}%"))
    if industry:
        stmt = stmt.where(Company.industry == industry)
    if status:
        stmt = stmt.where(Company.status == status)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
    return db.scalars(stmt.order_by(Company.name).limit(limit).offset(offset)).all()


@app.post("/api/v1/companies", response_model=CompanyOut, status_code=201)
def create_company(
    payload: CompanyIn,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    slug = payload.identifier.lower()
    if db.scalar(
        select(Company).where(
            Company.organization_id == user.organization_id,
            Company.slug == slug,
        )
    ):
        raise HTTPException(status_code=409, detail="Company identifier already exists")
    company = Company(
        organization_id=user.organization_id,
        identifier=payload.identifier,
        slug=slug,
        name=payload.name,
        industry=payload.industry,
        description=payload.description,
        website=payload.website,
    )
    db.add(company)
    db.flush()
    _audit(
        db,
        user.organization_id,
        user.id,
        "company_created",
        "company",
        company.id,
        {"identifier": company.identifier},
    )
    db.commit()
    db.refresh(company)
    return company


@app.get("/api/v1/companies/{company_id}", response_model=CompanyOut)
def get_company(
    company_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _company_for_user(company_id, user, db)


@app.patch("/api/v1/companies/{company_id}", response_model=CompanyOut)
def update_company(
    company_id: str,
    payload: CompanyIn,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    company = _company_for_user(company_id, user, db)
    slug = payload.identifier.lower()
    duplicate = db.scalar(
        select(Company).where(
            Company.organization_id == user.organization_id,
            Company.slug == slug,
            Company.id != company.id,
        )
    )
    if duplicate:
        raise HTTPException(status_code=409, detail="Company identifier already exists")
    for key, value in payload.model_dump().items():
        setattr(company, key, value)
    company.slug = slug
    _audit(
        db,
        user.organization_id,
        user.id,
        "company_updated",
        "company",
        company.id,
        {"identifier": company.identifier},
    )
    db.commit()
    db.refresh(company)
    return company


@app.post("/api/v1/companies/{company_id}/submitters", status_code=201)
def create_company_submitter(
    company_id: str,
    payload: CompanySubmitterIn,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    company = _company_for_user(company_id, user, db)
    if find_user_by_email(db, payload.email):
        raise HTTPException(status_code=409, detail="User email already exists")
    company_user = User(
        organization_id=user.organization_id,
        company_id=company.id,
        full_name=payload.full_name,
        email=payload.email.lower(),
        password_hash=hash_password(payload.password),
        role="company_submitter",
    )
    db.add(company_user)
    db.flush()
    _audit(
        db,
        user.organization_id,
        user.id,
        "company_submitter_created",
        "user",
        company_user.id,
        {"company_id": company.id},
    )
    db.commit()
    return {
        "id": company_user.id,
        "email": company_user.email,
        "role": company_user.role,
        "company_id": company_user.company_id,
    }


@app.delete("/api/v1/companies/{company_id}")
def deactivate_company(
    company_id: str,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    company = _company_for_user(company_id, user, db)
    company.status = "inactive"
    _audit(
        db,
        user.organization_id,
        user.id,
        "company_deactivated",
        "company",
        company.id,
        {"identifier": company.identifier},
    )
    db.commit()
    return {"status": "deactivated"}


# ---------------------------------------------------------------------------
# Reporting configuration
# ---------------------------------------------------------------------------


@app.post("/api/v1/reporting-templates", status_code=201)
def create_reporting_template(
    payload: ReportingTemplateIn,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    existing = db.scalar(
        select(ReportingTemplate).where(
            ReportingTemplate.organization_id == user.organization_id,
            ReportingTemplate.name == payload.name,
            ReportingTemplate.version == 1,
        )
    )
    if existing:
        raise HTTPException(status_code=409, detail="Template name already exists")
    template = create_template(
        db,
        user.organization_id,
        user,
        payload.name,
        payload.description,
        [metric.model_dump() for metric in payload.metrics],
    )
    _audit(
        db,
        user.organization_id,
        user.id,
        "reporting_template_created",
        "reporting_template",
        template.id,
        {"name": template.name, "version": template.version},
    )
    db.commit()
    return _template_payload(template)


@app.get("/api/v1/reporting-templates")
def list_reporting_templates(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    return [
        _template_payload(template)
        for template in list_templates(db, user.organization_id)
    ]


@app.post("/api/v1/reporting-templates/{template_id}/versions", status_code=201)
def create_reporting_template_version(
    template_id: str,
    payload: TemplateVersionIn,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    source = get_template(db, user.organization_id, template_id)
    if not source:
        raise HTTPException(status_code=404, detail="Reporting template not found")
    latest_version = db.scalar(
        select(func.max(ReportingTemplate.version)).where(
            ReportingTemplate.organization_id == user.organization_id,
            ReportingTemplate.name == source.name,
        )
    )
    db.query(ReportingTemplate).filter(
        ReportingTemplate.organization_id == user.organization_id,
        ReportingTemplate.name == source.name,
    ).update({"is_active": False}, synchronize_session=False)
    template = create_template(
        db,
        user.organization_id,
        user,
        source.name,
        payload.description if payload.description is not None else source.description,
        [metric.model_dump() for metric in payload.metrics],
        version=(latest_version or source.version) + 1,
    )
    _audit(
        db,
        user.organization_id,
        user.id,
        "reporting_template_version_created",
        "reporting_template",
        template.id,
        {"source_template_id": source.id, "version": template.version},
    )
    db.commit()
    return _template_payload(template)


@app.post("/api/v1/reporting-periods", response_model=PeriodOut)
def create_period(
    payload: PeriodIn,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    template_id = payload.template_id
    if template_id:
        template = get_template(db, user.organization_id, template_id)
        if not template or not template.is_active:
            raise HTTPException(
                status_code=404, detail="Active reporting template not found"
            )
    else:
        active_templates = [
            item for item in list_templates(db, user.organization_id) if item.is_active
        ]
        if len(active_templates) != 1:
            raise HTTPException(
                status_code=422,
                detail="Select a reporting template when zero or multiple templates are active",
            )
        template_id = active_templates[0].id
    existing = db.scalar(
        select(ReportingPeriod).where(
            ReportingPeriod.organization_id == user.organization_id,
            ReportingPeriod.year == payload.year,
            ReportingPeriod.month == payload.month,
        )
    )
    if existing:
        raise HTTPException(status_code=409, detail="Reporting period already exists")
    period = ReportingPeriod(
        organization_id=user.organization_id,
        template_id=template_id,
        year=payload.year,
        month=payload.month,
        start_date=date(payload.year, payload.month, 1),
        end_date=date(
            payload.year,
            payload.month,
            calendar.monthrange(payload.year, payload.month)[1],
        ),
    )
    db.add(period)
    db.flush()
    _audit(
        db,
        user.organization_id,
        user.id,
        "reporting_period_created",
        "reporting_period",
        period.id,
        {"year": period.year, "month": period.month, "template_id": template_id},
    )
    db.commit()
    db.refresh(period)
    return period


@app.get("/api/v1/reporting-periods", response_model=list[PeriodOut])
def list_periods(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.scalars(
        select(ReportingPeriod)
        .where(ReportingPeriod.organization_id == user.organization_id)
        .order_by(ReportingPeriod.year.desc(), ReportingPeriod.month.desc())
    ).all()


# ---------------------------------------------------------------------------
# Submissions and the review lifecycle
# ---------------------------------------------------------------------------


@app.post("/api/v1/reports/upload")
async def upload_report(
    file: UploadFile = File(...),
    template_id: str | None = Form(default=None),
    company_id: str | None = Form(default=None),
    reporting_period_id: str | None = Form(default=None),
    resubmission_of_id: str | None = Form(default=None),
    user: User = Depends(require_roles("admin", "analyst", "company_submitter")),
    db: Session = Depends(get_db),
):
    # Read at most one byte past the limit: enough to detect an oversized file
    # without buffering an unbounded upload in memory.
    data = await file.read(settings.max_upload_bytes + 1)
    try:
        submission, errors, idempotent_replay = ingest(
            data,
            file.filename or "upload.csv",
            user,
            db,
            settings.max_upload_bytes,
            template_id=template_id,
            selected_company_id=company_id,
            selected_period_id=reporting_period_id,
            resubmission_of_id=resubmission_of_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    result = {
        "submission_id": submission.id,
        "status": submission.submission_status,
        "idempotent_replay": idempotent_replay,
        "total_rows": submission.total_rows,
        "valid_rows": submission.valid_rows,
        "invalid_rows": submission.invalid_rows,
        "duplicate_rows": submission.duplicate_rows,
        "errors": errors,
    }
    if submission.submission_status == "validation_failed":
        return JSONResponse(status_code=422, content=result)
    return result


@app.get("/api/v1/reports")
def list_reports(
    status: str | None = Query(default=None),
    company_id: str | None = Query(default=None),
    reporting_period_id: str | None = Query(default=None),
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    response: Response = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    statement = select(ReportSubmission).where(
        ReportSubmission.organization_id == user.organization_id
    )
    if status:
        statement = statement.where(ReportSubmission.submission_status == status)
    if company_id:
        statement = statement.where(ReportSubmission.company_id == company_id)
    if reporting_period_id:
        statement = statement.where(
            ReportSubmission.reporting_period_id == reporting_period_id
        )
    clause = _visible_submission_clause(user)
    if clause is not None:
        statement = statement.where(clause)
    total = db.scalar(select(func.count()).select_from(statement.subquery())) or 0
    rows = db.scalars(
        statement.order_by(ReportSubmission.submitted_at.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
    submitted_ids = {row.submitted_by for row in rows}
    submitters = db.scalars(
        select(User).where(
            User.organization_id == user.organization_id,
            User.id.in_(submitted_ids),
        )
    ).all()
    submitter_names = {submitter.id: submitter.full_name for submitter in submitters}
    return [
        {
            "id": r.id,
            "filename": r.original_filename,
            "status": r.submission_status,
            "company_id": r.company_id,
            "reporting_period_id": r.reporting_period_id,
            "template_id": r.template_id,
            "valid_rows": r.valid_rows,
            "invalid_rows": r.invalid_rows,
            "total_rows": r.total_rows,
            "duplicate_rows": r.duplicate_rows,
            "error_summary": r.error_summary,
            "submitted_by": r.submitted_by,
            "submitted_by_name": submitter_names.get(r.submitted_by),
            "submitted_at": r.submitted_at,
        }
        for r in rows
    ]


@app.get("/api/v1/reports/{submission_id}")
def get_report(
    submission_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _submission_payload(_submission_for_user(submission_id, user, db), db)


@app.get("/api/v1/reports/{submission_id}/metrics")
def report_metrics(
    submission_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    submission = _submission_for_user(submission_id, user, db)
    rows = db.scalars(
        select(CompanyMetric)
        .where(
            CompanyMetric.organization_id == user.organization_id,
            CompanyMetric.report_submission_id == submission.id,
        )
        .order_by(CompanyMetric.id)
    ).all()
    return [
        {
            "company_id": row.company_id,
            "reporting_period_id": row.reporting_period_id,
            "revenue": str(row.revenue) if row.revenue is not None else None,
            "expenses": str(row.expenses) if row.expenses is not None else None,
            "customer_count": row.customer_count,
            "new_customers": row.new_customers,
            "employee_count": row.employee_count,
            "cash_balance": str(row.cash_balance) if row.cash_balance is not None else None,
        }
        for row in rows
    ]


@app.get("/api/v1/reports/{submission_id}/errors")
def report_errors(
    submission_id: str,
    response: Response,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    submission = _submission_for_user(submission_id, user, db)
    errors = validation_errors_for(db, user.organization_id, submission.id)
    response.headers["X-Total-Count"] = str(len(errors))
    return errors[offset : offset + limit]


@app.get("/api/v1/reports/{submission_id}/logs")
def report_logs(
    submission_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    submission = _submission_for_user(submission_id, user, db)
    logs = db.scalars(
        select(ProcessingLog)
        .where(
            ProcessingLog.submission_id == submission.id,
            ProcessingLog.organization_id == user.organization_id,
        )
        .order_by(ProcessingLog.created_at, ProcessingLog.id)
    ).all()
    return [_log_payload(log) for log in logs]


@app.get("/api/v1/reports/{submission_id}/events")
def report_events(
    submission_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    submission = _submission_for_user(submission_id, user, db)
    events = db.scalars(
        select(SubmissionEvent)
        .where(
            SubmissionEvent.organization_id == user.organization_id,
            SubmissionEvent.submission_id == submission.id,
        )
        .order_by(SubmissionEvent.created_at, SubmissionEvent.id)
    ).all()
    return [
        {
            "id": event.id,
            "previous_state": event.previous_state,
            "new_state": event.new_state,
            "reason": event.reason,
            "actor_id": event.actor_id,
            "actor_name": db.scalar(
                select(User.full_name).where(
                    User.organization_id == user.organization_id,
                    User.id == event.actor_id,
                )
            ),
            "created_at": event.created_at,
        }
        for event in events
    ]


@app.post("/api/v1/reports/{submission_id}/review")
def review_report(
    submission_id: str,
    payload: ReviewIn,
    user: User = Depends(require_roles("admin", "analyst")),
    db: Session = Depends(get_db),
):
    submission = _submission_for_user(submission_id, user, db)
    mark_reviewed(db, submission, user, payload.comment)
    db.commit()
    return {"id": submission.id, "status": submission.submission_status, "reviewed": True}


@app.post("/api/v1/reports/{submission_id}/decision")
def decide_report(
    submission_id: str,
    payload: DecisionIn,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    submission = _submission_for_user(submission_id, user, db)
    approve_submission(db, submission, user, payload.decision, payload.reason)
    db.commit()
    return {"id": submission.id, "status": submission.submission_status}


# ---------------------------------------------------------------------------
# Analytics (approved data only)
# ---------------------------------------------------------------------------


@app.get("/api/v1/analytics/portfolio/overview")
def portfolio_overview(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    if user.role == "company_submitter":
        raise HTTPException(
            status_code=403,
            detail="Portfolio analytics are not available to company submitters",
        )
    return analytics.portfolio_summary(
        db,
        user.organization_id,
        analytics.count_active_companies(db, user.organization_id),
        analytics.count_submitted_reports(db, user.organization_id),
    )


@app.get("/api/v1/analytics/companies/{company_id}/overview")
def company_overview(
    company_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    company = _company_for_user(company_id, user, db)
    return analytics.company_summary(db, user.organization_id, company)


@app.get("/api/v1/analytics/companies/{company_id}/trends")
def company_trends(
    company_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    company = _company_for_user(company_id, user, db)
    return analytics.company_trend_series(db, user.organization_id, company.id)


@app.get("/api/v1/analytics/portfolio/trends")
def portfolio_trends(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    if user.role == "company_submitter":
        raise HTTPException(
            status_code=403,
            detail="Portfolio analytics are not available to company submitters",
        )
    return analytics.portfolio_trend_series(db, user.organization_id)


# ---------------------------------------------------------------------------
# Operational history
# ---------------------------------------------------------------------------


@app.get("/api/v1/audit-logs")
def audit_logs(
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    response: Response = None,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    statement = select(AuditLog).where(AuditLog.organization_id == user.organization_id)
    total = db.scalar(select(func.count()).select_from(statement.subquery())) or 0
    rows = db.scalars(
        statement
        .order_by(AuditLog.created_at.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
    user_ids = {row.user_id for row in rows if row.user_id is not None}
    actors = db.scalars(
        select(User).where(
            User.organization_id == user.organization_id,
            User.id.in_(user_ids),
        )
    ).all()
    names = {actor.id: actor.full_name for actor in actors}
    return [
        {
            "id": row.id,
            "action": row.action,
            "entity_type": row.entity_type,
            "entity_id": row.entity_id,
            "user_id": row.user_id,
            "actor_name": names.get(row.user_id),
            "details_json": row.details_json,
            "created_at": row.created_at,
        }
        for row in rows
    ]


@app.get("/api/v1/processing-logs")
def processing_logs(
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    response: Response = None,
    user: User = Depends(require_roles("admin", "analyst")),
    db: Session = Depends(get_db),
):
    statement = select(ProcessingLog).where(
        ProcessingLog.organization_id == user.organization_id
    )
    total = db.scalar(select(func.count()).select_from(statement.subquery())) or 0
    rows = db.scalars(
        statement
        .order_by(ProcessingLog.created_at.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
    return [_log_payload(row, include_submission=True) for row in rows]
