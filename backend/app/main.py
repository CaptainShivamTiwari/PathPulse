"""FastAPI application entrypoint for PathPulse."""

import logging
from collections.abc import Awaitable, Callable
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.api.v1 import router as v1_router
from app.core.config import Settings, get_settings
from app.core.db import DbHealthStatus, get_db_health

SECURITY_HEADERS: tuple[tuple[str, str], ...] = (
    ("X-Content-Type-Options", "nosniff"),
    ("X-Frame-Options", "DENY"),
    ("Referrer-Policy", "strict-origin-when-cross-origin"),
    ("Permissions-Policy", "camera=(), microphone=(), geolocation=()"),
)


def configure_logging() -> None:
    """Configure INFO-level application logging when running under uvicorn."""
    root_logger = logging.getLogger()
    if not root_logger.handlers:
        logging.basicConfig(
            level=logging.INFO,
            format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        )
    elif root_logger.level == logging.NOTSET or root_logger.level > logging.INFO:
        root_logger.setLevel(logging.INFO)
    for logger_name in ("app", "backend.app"):
        logging.getLogger(logger_name).setLevel(logging.INFO)


class HealthResponse(BaseModel):
    """Structured health check response contract."""

    status: Literal["ok", "degraded"]
    database: Literal["connected", "disconnected"]
    environment: str
    last_etl_update: str | None = None


def create_app() -> FastAPI:
    """Build and configure the FastAPI application instance."""
    configure_logging()
    settings = get_settings()
    application = FastAPI(
        title="PathPulse Intelligence API",
        version="0.1.0",
        description="Data-First Career Intelligence Platform API",
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Accept", "Content-Type"],
        expose_headers=["Retry-After"],
    )

    @application.middleware("http")
    async def add_security_and_cache_headers(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        response = await call_next(request)
        for header_name, header_value in SECURITY_HEADERS:
            response.headers.setdefault(header_name, header_value)
        response.headers.setdefault("Cache-Control", "no-store")
        return response

    @application.get("/health", response_model=HealthResponse, tags=["health"])
    @application.get("/api/v1/health", response_model=HealthResponse, tags=["health"])
    def health_check(
        db_health: Annotated[DbHealthStatus, Depends(get_db_health)],
        app_settings: Annotated[Settings, Depends(get_settings)],
    ) -> HealthResponse:
        """Report service liveness, database status, and latest ETL timestamp."""
        return HealthResponse(
            status="ok" if db_health.connected else "degraded",
            database="connected" if db_health.connected else "disconnected",
            environment=app_settings.environment,
            last_etl_update=(
                db_health.last_etl_update.isoformat()
                if db_health.last_etl_update is not None
                else None
            ),
        )

    application.include_router(v1_router)

    return application


app = create_app()
