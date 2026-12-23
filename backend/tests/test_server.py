import os
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
PROBE = (
    "from fastapi.testclient import TestClient;"
    "from app.server import app;"
    "r = TestClient(app).{method}('{path}');"
    "print(r.status_code, r.text)"
)
VALID = {
    "ENVIRONMENT": "production",
    "SECRET_KEY": "a" * 64,
    "CORS_ORIGINS": "https://app.example.com",
    "DATABASE_URL": "postgresql://user:hidden-value@db.example.test/app?sslmode=require",
}


def _probe(changes: dict, method: str, path: str) -> str:
    environment = {**os.environ, **VALID, "ENABLE_DEMO_SEEDING": "false", **changes}
    environment.pop("DEMO_PASSWORD", None)
    result = subprocess.run(
        [sys.executable, "-c", PROBE.format(method=method, path=path)],
        cwd=BACKEND,
        env=environment,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr
    assert "hidden-value" not in result.stdout + result.stderr
    return result.stdout


def test_valid_settings_serve_the_real_api():
    assert _probe({}, "get", "/health").startswith('200 {"status":"alive"}')


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("SECRET_KEY", "hidden-value"),
        ("DATABASE_URL", "mysql://user:hidden-value@db.example.test/app"),
        ("CORS_ORIGINS", ""),
        ("ENVIRONMENT", ""),
    ],
)
def test_a_bad_setting_is_named_and_the_api_stays_closed(name, value):
    output = _probe({name: value}, "post", "/api/v1/auth/login")

    assert output.startswith("503 ")
    assert name in output
