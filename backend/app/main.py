"""FastAPI application entrypoint for PathPulse."""

import logging
from typing import Annotated, Literal

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.api.v1 import router as v1_router
from app.core.config import Settings, get_settings
from app.core.db import DbHealthStatus, get_db_health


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
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Retry-After"],
    )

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
