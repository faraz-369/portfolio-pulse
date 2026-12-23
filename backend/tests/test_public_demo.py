import pytest
from app.core.config import settings
from app.db.base import Base
from app.db.session import get_db
from app.demo_accounts import DEMO_VIEWER_EMAIL
from app.main import app
from app.models import Organization, ReportSubmission, User
from app.processing import ingest
from fastapi.testclient import TestClient
from scripts import demo_portfolio
from scripts.demo_portfolio import build_demo_portfolio
from scripts.setup_production import (
    check_connection,
    create_admin,
    direct_url,
    url_problem,
)
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


@pytest.fixture()
def factory():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    yield sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    engine.dispose()


@pytest.fixture()
def demo_client(factory, monkeypatch):
    with factory() as db:
        assert build_demo_portfolio(db) is True

    def override_db():
        with factory() as db:
            yield db

    monkeypatch.setattr(settings, "enable_public_demo", True)
    app.dependency_overrides[get_db] = override_db
    with TestClient(app) as client:
        yield client
    app.dependency_overrides.clear()


def _headers(client):
    response = client.post("/api/v1/auth/demo")
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_demo_is_off_unless_enabled(demo_client, monkeypatch):
    monkeypatch.setattr(settings, "enable_public_demo", False)

    assert demo_client.get("/api/v1/auth/demo").json() == {"enabled": False}
    assert demo_client.post("/api/v1/auth/demo").status_code == 404


def test_demo_visitor_reads_real_workflow_data(demo_client):
    headers = _headers(demo_client)
    overview = demo_client.get("/api/v1/analytics/portfolio/overview", headers=headers)

    assert demo_client.get("/api/v1/auth/demo").json() == {"enabled": True}
    assert demo_client.get("/api/v1/auth/me", headers=headers).json()["role"] == "viewer"
    assert overview.status_code == 200
    assert len(demo_client.get("/api/v1/companies", headers=headers).json()) == 4


def test_demo_visitor_cannot_change_anything(demo_client):
    """Checks every write route, so a new one cannot silently open up."""
    headers = _headers(demo_client)
    checked = 0
    for route in app.routes:
        for method in getattr(route, "methods", None) or ():
            if method in {"GET", "HEAD", "OPTIONS"} or "/auth/" in route.path:
                continue
            path = route.path.replace("{", "").replace("}", "")
            response = demo_client.request(method, path, headers=headers)
            assert response.status_code == 403, (method, route.path, response.text)
            checked += 1
    assert checked >= 10


def test_demo_password_cannot_be_changed_with_known_values(demo_client):
    response = demo_client.post(
        "/api/v1/auth/change-password",
        headers=_headers(demo_client),
        json={"current_password": "ChangeMe123!", "new_password": "AnotherPassword123!"},
    )

    assert response.status_code == 400


def test_a_demo_viewer_given_more_access_is_not_shared(demo_client, factory):
    with factory() as db:
        db.scalar(select(User).where(User.email == DEMO_VIEWER_EMAIL)).role = "admin"
        db.commit()

    assert demo_client.post("/api/v1/auth/demo").status_code == 404


def test_demo_data_is_created_once(factory):
    with factory() as db:
        build_demo_portfolio(db)
        statuses = dict(
            db.execute(
                select(ReportSubmission.submission_status, func.count()).group_by(
                    ReportSubmission.submission_status
                )
            ).all()
        )
        assert statuses == {"approved": 23, "validation_failed": 1, "pending_review": 1}
        assert build_demo_portfolio(db) is False


def test_an_interrupted_build_can_be_resumed(factory, monkeypatch):
    calls = 0

    def failing_ingest(*args, **kwargs):
        nonlocal calls
        calls += 1
        if calls == 5:
            raise ConnectionError("lost connection")
        return ingest(*args, **kwargs)

    monkeypatch.setattr(demo_portfolio, "ingest", failing_ingest)
    with factory() as db, pytest.raises(ConnectionError):
        build_demo_portfolio(db)
    with factory() as db:
        assert db.scalar(select(User).where(User.email == DEMO_VIEWER_EMAIL)) is None
        assert build_demo_portfolio(db) is True
        assert db.scalar(select(func.count()).select_from(ReportSubmission)) == 25


def test_first_admin_belongs_to_a_separate_organisation(factory):
    with factory() as db:
        create_admin(db, "My Team", "Owner", "Owner@Example.com", "a-long-password")
        build_demo_portfolio(db)
        owner = db.scalar(select(User).where(User.email == "owner@example.com"))

        assert owner.role == "admin"
        assert db.get(Organization, owner.organization_id).slug == "my-team"


def test_setup_rejects_bad_pastes_without_repeating_them():
    good = "postgresql://owner:hidden-value@ep-a.aws.neon.tech/db?sslmode=require&channel_binding=require"

    assert url_problem(good) is None
    for bad in ("", good + good, good[:30], good[12:], good.split("?")[0]):
        assert url_problem(bad)
        assert "hidden-value" not in url_problem(bad)


def test_setup_connection_errors_never_show_the_password():
    class BrokenEngine:
        def connect(self):
            raise RuntimeError("bad value: postgresql://owner:hidden-value@host/db")

    with pytest.raises(SystemExit) as stopped:
        check_connection(BrokenEngine())

    assert "hidden-value" not in str(stopped.value)


def test_migrations_use_neons_direct_endpoint():
    assert direct_url(
        "postgresql://u:p@ep-a-1-pooler.eu-central-1.aws.neon.tech/db?sslmode=require"
    ) == "postgresql://u:p@ep-a-1.eu-central-1.aws.neon.tech/db?sslmode=require"
