"""Database engine initialization and health check utilities."""

import logging
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime
from functools import lru_cache

from fastapi import HTTPException, status
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import get_settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class DbHealthStatus:
    """Database connectivity and latest ETL timestamp summary."""

    connected: bool
    last_etl_update: datetime | None = None


@lru_cache(maxsize=4)
def _cached_engine(database_url: str) -> Engine:
    return create_engine(database_url, pool_pre_ping=True)


def get_engine(database_url: str | None = None) -> Engine | None:
    """Return a SQLAlchemy engine when a database URL is configured."""
    resolved_url = database_url if database_url is not None else get_settings().database_url
    if not resolved_url:
        return None
    return _cached_engine(resolved_url)


def _fetch_latest_etl_timestamp(conn: Connection) -> datetime | None:
    """Return latest `market_scores.computed_at` or None if unavailable/empty."""
    try:
        result = conn.execute(text("SELECT MAX(computed_at) FROM market_scores"))
        value = result.scalar_one_or_none()
        return value if isinstance(value, datetime) else None
    except SQLAlchemyError:
        logger.warning("Unable to query market_scores.computed_at during health check.")
        return None


def check_db_health(engine: Engine | None = None) -> DbHealthStatus:
    """Verify DB connectivity via `SELECT 1` and read the latest ETL timestamp."""
    target_engine = engine if engine is not None else get_engine()
    if target_engine is None:
        return DbHealthStatus(connected=False, last_etl_update=None)

    try:
        with target_engine.connect() as conn:
            conn.execute(text("SELECT 1"))
            last_etl_update = _fetch_latest_etl_timestamp(conn)
        return DbHealthStatus(connected=True, last_etl_update=last_etl_update)
    except SQLAlchemyError:
        logger.exception("Database health check failed.")
        return DbHealthStatus(connected=False, last_etl_update=None)


def get_db_health() -> DbHealthStatus:
    """FastAPI dependency returning current database health status."""
    return check_db_health()


def get_db() -> Iterator[Connection]:
    """FastAPI dependency yielding an active SQLAlchemy connection."""
    engine = get_engine()
    if engine is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is not configured.",
        )
    try:
        with engine.connect() as conn:
            yield conn
            if conn.in_transaction():
                conn.commit()
    except HTTPException:
        raise
    except SQLAlchemyError as exc:
        logger.exception("Database session failed.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database connection unavailable.",
        ) from exc
