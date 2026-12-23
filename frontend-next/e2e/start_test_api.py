from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path


def main() -> None:
    backend = Path(__file__).resolve().parents[2] / "backend"
    sys.path.insert(0, str(backend))

    temporary_directory = tempfile.TemporaryDirectory(
        prefix="portfoliopulse-phase4-e2e-"
    )
    os.chdir(temporary_directory.name)
    database_path = Path(temporary_directory.name) / "application.db"
    os.environ.update(
        {
            "DATABASE_URL": f"sqlite:///{database_path.as_posix()}",
            "ENVIRONMENT": "development",
            "SECRET_KEY": "phase4-e2e-only-secret-key-not-for-reuse",
            "ENABLE_DEMO_SEEDING": "false",
            "ENABLE_PUBLIC_DEMO": "true",
            "CORS_ORIGINS": "http://127.0.0.1:3100",
        }
    )

    from app.db.base import Base
    from app.db.session import SessionLocal, engine
    from app.models import Organization, User
    from app.security import hash_password
    from scripts.demo_portfolio import build_demo_portfolio

    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        organization = Organization(name="Phase 4 E2E", slug="phase-4-e2e")
        db.add(organization)
        db.flush()
        db.add_all(
            [
                User(
                    organization_id=organization.id,
                    full_name="Phase 4 Admin",
                    email="admin@phase4.example.com",
                    password_hash=hash_password("Phase4TestPassword123!"),
                    role="admin",
                ),
                User(
                    organization_id=organization.id,
                    full_name="Phase 4 Analyst",
                    email="analyst@phase4.example.com",
                    password_hash=hash_password("Phase4TestPassword123!"),
                    role="analyst",
                ),
            ]
        )
        db.commit()
        build_demo_portfolio(db)

    try:
        import uvicorn

        uvicorn.run(
            "app.main:app",
            host="127.0.0.1",
            port=int(os.environ.get("PP_E2E_API_PORT", "8101")),
            log_level=os.environ.get("PP_E2E_API_LOG_LEVEL", "error"),
        )
    finally:
        engine.dispose()
        temporary_directory.cleanup()


if __name__ == "__main__":
    main()
