"""Build the synthetic tenant behind the public "Try the demo" button.

Figures go through the real ingest, review and approval functions, so the demo
shows genuine submission history. Every demo account gets a random password
that is never shown; visitors enter only through ``POST /auth/demo``.
"""

import calendar
import secrets
from datetime import date

from app.demo_accounts import DEMO_ORGANIZATION_SLUG, DEMO_VIEWER_EMAIL
from app.lifecycle import approve_submission, mark_reviewed
from app.models import (
    Company,
    Organization,
    ReportingPeriod,
    ReportSubmission,
    User,
)
from app.processing import ingest
from app.reporting_templates import ensure_default_template
from app.security import hash_password
from sqlalchemy import select
from sqlalchemy.orm import Session

YEAR = 2026
MONTHS = range(7, 13)
HEADER = (
    "company_identifier,reporting_year,reporting_month,revenue,expenses,customer_count,"
    "new_customers,employee_count,cash_balance"
)
# identifier, name, industry, revenue, expenses, customers, staff, cash, growth
COMPANIES = [
    ("ACME-001", "Acme Cloud", "SaaS", 84000, 71000, 420, 18, 610000, 1.06),
    ("FIN-002", "Northstar Finance", "Fintech", 132000, 118000, 960, 27, 890000, 1.04),
    ("LOG-003", "SwiftRoute Logistics", "Logistics", 210000, 204000, 145, 41, 380000, 1.01),
    ("HLT-004", "WellSpring Digital", "Healthcare technology", 56000, 69000, 88, 14, 720000, 1.09),
]


def _get_or_create(db: Session, model, keys: dict, values: dict):
    found = db.scalar(select(model).filter_by(**keys))
    if found is None:
        found = model(**keys, **values)
        db.add(found)
        db.flush()
    return found


def _user(db: Session, org: Organization, email: str, name: str, role: str) -> User:
    return _get_or_create(
        db,
        User,
        {"organization_id": org.id, "email": email},
        {
            "full_name": name,
            "password_hash": hash_password(secrets.token_urlsafe(32)),
            "role": role,
        },
    )


def _csv(company: tuple, step: int, month: int, *, broken: bool = False) -> bytes:
    identifier, _, _, revenue, expenses, customers, staff, cash, growth = company
    factor = growth**step
    income = round(revenue * factor)
    cost = round(expenses * (1 + (growth - 1) / 2) ** step)
    clients = round(customers * factor)
    joined = max(1, round(clients * (growth - 1)))
    row = (
        f"{identifier},{YEAR},{month},{'n/a' if broken else income},{cost},"
        f"{clients},{joined},{staff + step // 2},{cash + (income - cost) * step}"
    )
    return f"{HEADER}\n{row}\n".encode()


def build_demo_portfolio(db: Session) -> bool:
    """Create the demo tenant. Returns False when it is already complete.

    Uploads commit as they go, so an interrupted run leaves a partial tenant.
    The visitor account is created last: until it exists the demo stays off,
    and running this again picks up where it stopped.
    """
    org = _get_or_create(
        db,
        Organization,
        {"slug": DEMO_ORGANIZATION_SLUG},
        {
            "name": "Demo Portfolio (synthetic data)",
            "description": "Synthetic demonstration tenant",
        },
    )
    if db.scalar(
        select(User.id).where(
            User.organization_id == org.id, User.email == DEMO_VIEWER_EMAIL
        )
    ):
        return False

    admin = _user(
        db, org, "admin@portfoliopulse.example.com", "Demo Administrator", "admin"
    )
    analyst = _user(
        db, org, "analyst@portfoliopulse.example.com", "Demo Analyst", "analyst"
    )
    template = ensure_default_template(db, org)
    companies = {
        identifier: _get_or_create(
            db,
            Company,
            {"organization_id": org.id, "identifier": identifier},
            {"slug": identifier.lower(), "name": name, "industry": industry},
        )
        for identifier, name, industry, *_ in COMPANIES
    }
    periods = {
        month: _get_or_create(
            db,
            ReportingPeriod,
            {"organization_id": org.id, "year": YEAR, "month": month},
            {
                "template_id": template.id,
                "start_date": date(YEAR, month, 1),
                "end_date": date(YEAR, month, calendar.monthrange(YEAR, month)[1]),
            },
        )
        for month in MONTHS
    }
    db.commit()

    def upload(company: tuple, step: int, month: int, broken: bool) -> ReportSubmission:
        submission, _, _ = ingest(
            _csv(company, step, month, broken=broken),
            f"{company[0].lower()}-{YEAR}-{month:02d}{'-draft' if broken else ''}.csv",
            admin,
            db,
            1_000_000,
            template_id=template.id,
            selected_company_id=companies[company[0]].id,
            selected_period_id=periods[month].id,
        )
        return submission

    for company in COMPANIES:
        for step, month in enumerate(MONTHS):
            latest = company is COMPANIES[-1] and month == MONTHS[-1]
            if latest:
                # Show one file that failed validation and one awaiting review.
                upload(company, step, month, broken=True)
            submission = upload(company, step, month, broken=False)
            if not latest and submission.submission_status == "pending_review":
                if submission.reviewed_at is None:
                    mark_reviewed(
                        db, submission, analyst, "Checked against source figures"
                    )
                approve_submission(db, submission, admin, "approved", None)
                db.commit()

    _user(db, org, DEMO_VIEWER_EMAIL, "Demo Visitor", "viewer")
    db.commit()
    return True
