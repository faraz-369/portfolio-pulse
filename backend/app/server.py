"""Deployment entry point that explains a failed start.

A hosting platform reports an import-time crash as an anonymous 500. This keeps
the API closed but answers with the reason, so the operator can see which
setting to fix. Settings errors name the setting and never contain its value;
for anything else only the exception type is exposed.
"""

import logging

from fastapi import FastAPI
from fastapi.responses import JSONResponse

logger = logging.getLogger(__name__)
METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"]


def _closed_app(reason: str) -> FastAPI:
    closed = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @closed.api_route("/{path:path}", methods=METHODS)
    def unavailable(path: str) -> JSONResponse:
        return JSONResponse(status_code=503, content={"detail": reason})

    return closed


def load_app() -> FastAPI:
    try:
        from app.core import config  # noqa: F401 - validates the settings
    except ValueError as error:
        logger.error("Startup stopped by configuration: %s", error)
        return _closed_app(f"Setup is incomplete. {error}")
    try:
        from app.main import app as application
    except Exception as error:  # noqa: BLE001 - report the type, log nothing secret
        logger.error("Startup failed: %s", type(error).__name__)
        return _closed_app(f"The API could not start ({type(error).__name__}).")
    return application


app = load_app()
