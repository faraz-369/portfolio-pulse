import os
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
REPORT = (
    "from app.db.session import engine;"
    "print(type(engine.pool).__name__)"
)


@pytest.mark.parametrize(
    ("host", "expected_pool"),
    [
        ("aws-0-eu-west-1.pooler.supabase.com:6543", "NullPool"),
        ("aws-0-eu-west-1.pooler.supabase.com:5432", "QueuePool"),
        ("ep-test-123-pooler.eu-central-1.aws.neon.tech", "NullPool"),
        ("ep-test-123.eu-central-1.aws.neon.tech", "QueuePool"),
        ("db.example.com:5432", "QueuePool"),
    ],
)
def test_production_engine_starts_for_each_postgres_endpoint(host, expected_pool):
    """The engine is built at import time, so each case needs a clean process."""
    environment = {
        **os.environ,
        "ENVIRONMENT": "production",
        "SECRET_KEY": "a" * 64,
        "CORS_ORIGINS": "https://app.example.com",
        "DATABASE_URL": f"postgresql+psycopg://user:secret@{host}/postgres?sslmode=require",
        "ENABLE_DEMO_SEEDING": "false",
    }
    environment.pop("DEMO_PASSWORD", None)
    result = subprocess.run(
        [sys.executable, "-c", REPORT],
        cwd=BACKEND,
        env=environment,
        capture_output=True,
        text=True,
    )

    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == expected_pool
