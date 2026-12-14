"""Offline tests for FastAPI health endpoint, DB health helper, and config."""

from collections.abc import Iterator
from datetime import UTC, datetime
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app.core.config import Settings, normalize_database_url
from app.core.db import DbHealthStatus, check_db_health, get_db_health, get_engine
from app.main import app


@pytest.fixture(autouse=True)
def reset_dependency_overrides() -> Iterator[None]:
    """Ensure FastAPI dependency overrides do not leak across tests."""
    yield
    app.dependency_overrides.clear()


def test_health_ok_with_timestamp() -> None:
    """Return status ok and ISO timestamp when database is connected."""
    etl_ts = datetime(2026, 2, 1, 10, 30, tzinfo=UTC)
    app.dependency_overrides[get_db_health] = lambda: DbHealthStatus(
        connected=True,
        last_etl_update=etl_ts,
    )

    client = TestClient(app)
    response = client.get("/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["database"] == "connected"
    assert payload["environment"]
    assert payload["last_etl_update"] == etl_ts.isoformat()


def test_health_ok_when_market_scores_empty() -> None:
    """Return status ok and null last_etl_update when market_scores is empty."""
    app.dependency_overrides[get_db_health] = lambda: DbHealthStatus(
        connected=True,
        last_etl_update=None,
    )

    client = TestClient(app)
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["database"] == "connected"
    assert payload["last_etl_update"] is None


def test_health_degraded_when_db_disconnected() -> None:
    """Return status degraded and database disconnected on DB outage."""
    app.dependency_overrides[get_db_health] = lambda: DbHealthStatus(
        connected=False,
        last_etl_update=None,
    )

    client = TestClient(app)
    response = client.get("/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "degraded"
    assert payload["database"] == "disconnected"
    assert payload["last_etl_update"] is None


def test_health_cors_allows_localhost_3000() -> None:
    """Allow CORS requests from the Next.js local dev origin."""
    app.dependency_overrides[get_db_health] = lambda: DbHealthStatus(connected=True)

    client = TestClient(app)
    response = client.get("/health", headers={"Origin": "http://localhost:3000"})

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:3000"


def test_normalize_database_url() -> None:
    """Normalize postgresql:// and postgres:// URLs to postgresql+psycopg://."""
    assert (
        normalize_database_url("postgresql://user:pass@host:5432/db?sslmode=require")
        == "postgresql+psycopg://user:pass@host:5432/db?sslmode=require"
    )
    assert (
        normalize_database_url("postgres://user:pass@host:5432/db")
        == "postgresql+psycopg://user:pass@host:5432/db"
    )
    assert (
        normalize_database_url("  postgresql+psycopg://user:pass@host:5432/db  ")
        == "postgresql+psycopg://user:pass@host:5432/db"
    )
    assert normalize_database_url("   ") == ""

    settings = Settings(DATABASE_URL="postgresql://user:pass@neon.tech/pathpulse")
    assert settings.database_url == "postgresql+psycopg://user:pass@neon.tech/pathpulse"


def test_check_db_health_direct_connected_and_empty() -> None:
    """Verify check_db_health runs SELECT 1 and reads market_scores.computed_at."""
    expected_ts = datetime(2026, 2, 1, 12, 0, tzinfo=UTC)

    mock_conn = MagicMock()
    select_one_result = MagicMock()
    max_ts_result = MagicMock()
    max_ts_result.scalar_one_or_none.return_value = expected_ts
    mock_conn.execute.side_effect = [select_one_result, max_ts_result]

    mock_engine = MagicMock()
    mock_engine.connect.return_value.__enter__.return_value = mock_conn

    status = check_db_health(engine=mock_engine)
    assert status.connected is True
    assert status.last_etl_update == expected_ts
    assert mock_conn.execute.call_count == 2

    # Empty market_scores table returns None gracefully
    mock_conn.execute.side_effect = [MagicMock(), MagicMock(scalar_one_or_none=lambda: None)]
    empty_status = check_db_health(engine=mock_engine)
    assert empty_status.connected is True
    assert empty_status.last_etl_update is None


def test_check_db_health_direct_disconnected() -> None:
    """Return connected=False when SQLAlchemy raises an error."""
    mock_engine = MagicMock()
    mock_engine.connect.side_effect = OperationalError("SELECT 1", {}, Exception("down"))

    status = check_db_health(engine=mock_engine)
    assert status.connected is False
    assert status.last_etl_update is None


def test_check_db_health_missing_url_and_missing_table(monkeypatch: pytest.MonkeyPatch) -> None:
    """Handle unconfigured DATABASE_URL and missing market_scores table gracefully."""
    assert get_engine("") is None

    monkeypatch.setattr("app.core.db.get_engine", lambda: None)
    assert check_db_health() == DbHealthStatus(connected=False, last_etl_update=None)

    mock_conn = MagicMock()
    mock_conn.execute.side_effect = [
        MagicMock(),
        OperationalError("SELECT MAX(computed_at)", {}, Exception("relation missing")),
    ]
    mock_engine = MagicMock()
    mock_engine.connect.return_value.__enter__.return_value = mock_conn

    status = check_db_health(engine=mock_engine)
    assert status.connected is True
    assert status.last_etl_update is None
