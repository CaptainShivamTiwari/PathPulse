"""Offline tests for FastAPI health endpoint, DB health helper, and config."""

from collections.abc import Iterator
from datetime import UTC, datetime
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app.core.config import Settings, get_settings, normalize_database_url, parse_cors_origins
from app.core.db import DbHealthStatus, check_db_health, get_db_health, get_engine
from app.main import app, create_app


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
    exposed_headers = response.headers.get("access-control-expose-headers", "").lower()
    assert "retry-after" in exposed_headers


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


def test_cors_origins_env_and_kwargs_parsing(monkeypatch: pytest.MonkeyPatch) -> None:
    """Support comma-separated HTTPS origins, JSON lists, and reject wildcard '*'."""
    monkeypatch.setenv(
        "CORS_ORIGINS",
        "https://pathpulse.vercel.app/, http://localhost:3000, https://pathpulse.vercel.app",
    )
    env_settings = Settings(_env_file=None)
    assert env_settings.cors_origins == [
        "https://pathpulse.vercel.app",
        "http://localhost:3000",
    ]

    kwarg_settings = Settings(
        _env_file=None,
        cors_origins=["https://preview-pathpulse.vercel.app/"],
    )
    assert kwarg_settings.cors_origins == ["https://preview-pathpulse.vercel.app"]

    assert parse_cors_origins('["https://app.vercel.app/", "http://localhost:3000"]') == [
        "https://app.vercel.app",
        "http://localhost:3000",
    ]
    assert parse_cors_origins("   ") == ["http://localhost:3000"]

    with pytest.raises(ValueError, match="Wildcard '\\*'"):
        parse_cors_origins("https://app.vercel.app, *")


def test_gemini_and_rag_settings_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify updated Gemini model defaults and RAG_SIMILARITY_THRESHOLD bounds."""
    monkeypatch.delenv("LLM_MODEL", raising=False)
    monkeypatch.delenv("LLM_EMBEDDING_MODEL", raising=False)
    monkeypatch.delenv("RAG_SIMILARITY_THRESHOLD", raising=False)
    defaults = Settings(_env_file=None)
    assert defaults.llm_model == "gemini-3.5-flash-lite"
    assert defaults.llm_embedding_model == "gemini-embedding-001"
    assert defaults.rag_similarity_threshold == 0.65

    monkeypatch.setenv("RAG_SIMILARITY_THRESHOLD", "0.80")
    assert Settings(_env_file=None).rag_similarity_threshold == 0.80

    with pytest.raises(ValueError):
        Settings(_env_file=None, RAG_SIMILARITY_THRESHOLD=1.5)


def test_cors_middleware_allows_comma_separated_production_https_origin(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify CORSMiddleware returns exact HTTPS origin without wildcarding credentials."""
    monkeypatch.setenv(
        "CORS_ORIGINS",
        "https://pathpulse.vercel.app, https://pathpulse-preview.vercel.app",
    )
    get_settings.cache_clear()
    try:
        prod_app = create_app()
        prod_app.dependency_overrides[get_db_health] = lambda: DbHealthStatus(connected=True)
        client = TestClient(prod_app)

        allowed = client.get(
            "/health",
            headers={"Origin": "https://pathpulse.vercel.app"},
        )
        assert allowed.status_code == 200
        assert allowed.headers.get("access-control-allow-origin") == "https://pathpulse.vercel.app"
        assert allowed.headers.get("access-control-allow-credentials") == "true"
        exposed_headers = allowed.headers.get("access-control-expose-headers", "").lower()
        assert "retry-after" in exposed_headers

        disallowed = client.get(
            "/health",
            headers={"Origin": "https://untrusted.example.com"},
        )
        assert disallowed.status_code == 200
        assert disallowed.headers.get("access-control-allow-origin") is None
    finally:
        get_settings.cache_clear()


def test_configure_logging_sets_info_level() -> None:
    """Ensure app and backend.app loggers emit INFO telemetry under uvicorn."""
    import logging

    from app.main import configure_logging

    app_logger = logging.getLogger("app")
    backend_app_logger = logging.getLogger("backend.app")
    prev_app_level = app_logger.level
    prev_backend_level = backend_app_logger.level
    try:
        app_logger.setLevel(logging.WARNING)
        backend_app_logger.setLevel(logging.WARNING)
        configure_logging()
        assert app_logger.level == logging.INFO
        assert backend_app_logger.level == logging.INFO
    finally:
        app_logger.setLevel(prev_app_level)
        backend_app_logger.setLevel(prev_backend_level)


def test_security_and_cache_headers_and_cors_preflight() -> None:
    """Verify API security headers, no-store on /health, and tightened CORS preflight."""
    app.dependency_overrides[get_db_health] = lambda: DbHealthStatus(connected=True)
    client = TestClient(app)

    health_resp = client.get("/health")
    assert health_resp.status_code == 200
    assert health_resp.headers.get("x-content-type-options") == "nosniff"
    assert health_resp.headers.get("x-frame-options") == "DENY"
    assert health_resp.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
    assert (
        health_resp.headers.get("permissions-policy") == "camera=(), microphone=(), geolocation=()"
    )
    assert health_resp.headers.get("cache-control") == "no-store"

    api_health = client.get("/api/v1/health")
    assert api_health.status_code == 200
    assert api_health.headers.get("cache-control") == "no-store"

    preflight = client.options(
        "/api/v1/advisor/query",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type",
        },
    )
    assert preflight.status_code == 200
    allowed_methods = preflight.headers.get("access-control-allow-methods", "")
    assert "GET" in allowed_methods
    assert "POST" in allowed_methods
    assert "OPTIONS" in allowed_methods
    assert "DELETE" not in allowed_methods
    allowed_headers = preflight.headers.get("access-control-allow-headers", "").lower()
    assert "accept" in allowed_headers
    assert "content-type" in allowed_headers
    assert "x-custom-unlisted" not in allowed_headers

    disallowed_preflight = client.options(
        "/api/v1/advisor/query",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "DELETE",
        },
    )
    assert disallowed_preflight.status_code == 400
