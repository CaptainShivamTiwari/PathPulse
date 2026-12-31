"""Offline unit and FastAPI integration tests for `GET /api/v1/methodology`."""

from __future__ import annotations

import json
import logging
from collections.abc import Iterator, Mapping
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pipeline.scripts.scoring import (
    GREEN_COMPOSITE_MIN,
    GREEN_GROWTH_MIN,
    ORANGE_COMPOSITE_MIN,
    WEIGHT_COMPETITION,
    WEIGHT_CONFIDENCE,
    WEIGHT_GROWTH,
    WEIGHT_RESILIENCE,
    WEIGHT_SALARY,
)

from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.main import app
from app.models.schemas import MethodologyResponse
from app.services import methodology_service
from app.services.methodology_service import get_methodology_snapshot, load_source_authorities


class _FakeMappings:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self._rows = rows

    def all(self) -> list[dict[str, Any]]:
        return list(self._rows)

    def first(self) -> dict[str, Any] | None:
        return self._rows[0] if self._rows else None


class _FakeResult:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self._rows = rows

    def mappings(self) -> _FakeMappings:
        return _FakeMappings(self._rows)


class FakeMethodologyConnection:
    """Deterministic fake SQLAlchemy connection covering methodology queries."""

    def __init__(
        self,
        *,
        pgvector_enabled: bool = True,
        health_row: dict[str, Any] | None = None,
        scored_roles: list[dict[str, Any]] | None = None,
        timeseries_rows: list[dict[str, Any]] | None = None,
        fallback_sources: list[dict[str, Any]] | None = None,
    ) -> None:
        self.pgvector_enabled = pgvector_enabled
        self.health_row = (
            health_row
            if health_row is not None
            else {
                "nodes_count": 0,
                "student_nodes_count": 0,
                "graduate_nodes_count": 0,
                "edges_count": 0,
                "roi_profiles_count": 0,
                "demand_timeseries_count": 0,
                "knowledge_chunks_count": 0,
                "last_etl_update": None,
                "min_hist_year": None,
                "max_hist_year": None,
                "nodes_mock": False,
                "edges_mock": False,
                "roi_profiles_mock": False,
                "market_scores_mock": False,
                "demand_timeseries_mock": False,
                "knowledge_chunks_mock": False,
            }
        )
        self.scored_roles = list(scored_roles or [])
        self.timeseries_rows = list(timeseries_rows or [])
        self.fallback_sources = list(fallback_sources or [])

    def execute(self, statement: Any, params: Mapping[str, Any] | None = None) -> _FakeResult:
        sql = str(statement)
        if "pg_extension" in sql:
            return _FakeResult([{"enabled": self.pgvector_enabled}])
        if "AS nodes_count" in sql:
            return _FakeResult([self.health_row])
        if "FROM nodes AS n" in sql and "JOIN LATERAL" in sql:
            return _FakeResult(self.scored_roles)
        if "FROM demand_timeseries" in sql and "node_id = ANY" in sql:
            node_ids = set(params.get("node_ids", [])) if params else set()
            filtered = [row for row in self.timeseries_rows if row["node_id"] in node_ids]
            return _FakeResult(filtered)
        if "combined_sources" in sql:
            return _FakeResult(self.fallback_sources)
        raise AssertionError(f"Unexpected SQL in test: {sql}")


def _sample_populated_conn() -> FakeMethodologyConnection:
    return FakeMethodologyConnection(
        pgvector_enabled=True,
        health_row={
            "nodes_count": 70,
            "student_nodes_count": 16,
            "graduate_nodes_count": 54,
            "edges_count": 140,
            "roi_profiles_count": 37,
            "demand_timeseries_count": 6,
            "knowledge_chunks_count": 124,
            "last_etl_update": datetime(2026, 2, 1, 9, 30, tzinfo=UTC),
            "min_hist_year": 2020,
            "max_hist_year": 2025,
            "nodes_mock": False,
            "edges_mock": False,
            "roi_profiles_mock": True,
            "market_scores_mock": False,
            "demand_timeseries_mock": False,
            "knowledge_chunks_mock": False,
        },
        scored_roles=[
            {
                "node_id": "role_zeta",
                "slug": "zeta",
                "title": "Zeta Engineer",
                "momentum_score": Decimal("70.00"),
                "tier": "green",
                "growth_score": Decimal("60.00"),
                "competition_score": Decimal("70.00"),
                "salary_score": Decimal("75.00"),
                "resilience_score": Decimal("80.00"),
                "confidence_score": Decimal("100.00"),
                "pivot_node_ids": [],
                "source_url": "https://www.ncs.gov.in/",
                "collected_at": date(2026, 2, 1),
                "is_mock": False,
            },
            {
                "node_id": "role_alpha",
                "slug": "alpha",
                "title": "Alpha Analyst",
                "momentum_score": Decimal("70.00"),
                "tier": "orange",
                "growth_score": Decimal("50.00"),
                "competition_score": Decimal("70.00"),
                "salary_score": Decimal("80.00"),
                "resilience_score": Decimal("85.00"),
                "confidence_score": Decimal("100.00"),
                "pivot_node_ids": [],
                "source_url": "https://www.ncs.gov.in/",
                "collected_at": date(2026, 2, 1),
                "is_mock": False,
            },
        ],
        # Role alpha has 3 forecast rows (MAPE 2.00 each); role zeta has 1 (MAPE 8.00).
        # Per-role mean MUST be (2.00 + 8.00) / 2 = 5.00 (NOT raw row average 3.50).
        timeseries_rows=[
            {
                "node_id": "role_alpha",
                "period_year": 2025,
                "is_forecast": False,
                "demand_index": Decimal("130.00"),
                "ci_lower": None,
                "ci_upper": None,
                "model_type": None,
                "backtest_mape": None,
                "sample_size": None,
                "is_mock": False,
            },
            {
                "node_id": "role_alpha",
                "period_year": 2026,
                "is_forecast": True,
                "demand_index": Decimal("140.00"),
                "ci_lower": Decimal("133.00"),
                "ci_upper": Decimal("147.00"),
                "model_type": "ridge_linear_v1",
                "backtest_mape": Decimal("2.00"),
                "sample_size": 6,
                "is_mock": False,
            },
            {
                "node_id": "role_alpha",
                "period_year": 2027,
                "is_forecast": True,
                "demand_index": Decimal("148.00"),
                "ci_lower": Decimal("139.00"),
                "ci_upper": Decimal("157.00"),
                "model_type": "ridge_linear_v1",
                "backtest_mape": Decimal("2.00"),
                "sample_size": 6,
                "is_mock": False,
            },
            {
                "node_id": "role_alpha",
                "period_year": 2028,
                "is_forecast": True,
                "demand_index": Decimal("156.00"),
                "ci_lower": Decimal("145.00"),
                "ci_upper": Decimal("167.00"),
                "model_type": "ridge_linear_v1",
                "backtest_mape": Decimal("2.00"),
                "sample_size": 6,
                "is_mock": False,
            },
            {
                "node_id": "role_zeta",
                "period_year": 2025,
                "is_forecast": False,
                "demand_index": Decimal("180.00"),
                "ci_lower": None,
                "ci_upper": None,
                "model_type": None,
                "backtest_mape": None,
                "sample_size": None,
                "is_mock": False,
            },
            {
                "node_id": "role_zeta",
                "period_year": 2028,
                "is_forecast": True,
                "demand_index": Decimal("220.00"),
                "ci_lower": Decimal("200.00"),
                "ci_upper": Decimal("240.00"),
                "model_type": "ridge_linear_v1",
                "backtest_mape": Decimal("8.00"),
                "sample_size": 4,
                "is_mock": False,
            },
        ],
    )


def test_methodology_endpoint_returns_no_store_per_role_metrics_and_no_secrets() -> None:
    sentinel_api_key = "SENTINEL_LLM_KEY_DO_NOT_LEAK_98765"
    sentinel_db_url = "postgresql+psycopg://secret_user:secret_pass@db.internal:5432/pathpulse"
    sentinel_cors = "https://sentinel-cors-origin.example.com"

    fake_conn = _sample_populated_conn()
    fake_settings = Settings(
        DATABASE_URL=sentinel_db_url,
        LLM_API_KEY=sentinel_api_key,
        CORS_ORIGINS=sentinel_cors,
        LLM_MODEL="gemini-3.5-flash-lite",
        LLM_EMBEDDING_MODEL="gemini-embedding-001",
        RAG_SIMILARITY_THRESHOLD=0.65,
    )

    def _override_db() -> Iterator[Any]:
        yield fake_conn

    def _override_settings() -> Settings:
        return fake_settings

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_settings] = _override_settings
    try:
        client = TestClient(app)
        response = client.get("/api/v1/methodology")
    finally:
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(get_settings, None)

    assert response.status_code == 200
    assert response.headers.get("cache-control") == "no-store"

    raw_body = response.text
    for forbidden in (
        sentinel_api_key,
        sentinel_db_url,
        "secret_pass",
        sentinel_cors,
        "llm_api_key",
        "database_url",
        "cors_origins",
    ):
        assert forbidden not in raw_body

    parsed = MethodologyResponse.model_validate(response.json())
    assert parsed.health.has_mock_data is True
    assert parsed.health.mock_table_flags.roi_profiles is True
    assert parsed.health.counts.nodes == 70
    assert parsed.health.counts.scored_roles == 2
    assert parsed.health.historical_year_span == "2020–2025"

    # Canonical formula sync with pipeline/scripts/scoring.py
    assert parsed.formula.default_weights == {
        "G": WEIGHT_GROWTH,
        "C": WEIGHT_COMPETITION,
        "S": WEIGHT_SALARY,
        "A": WEIGHT_RESILIENCE,
        "D": WEIGHT_CONFIDENCE,
    }
    assert parsed.formula.thresholds.green_composite_min == GREEN_COMPOSITE_MIN
    assert parsed.formula.thresholds.green_growth_min == GREEN_GROWTH_MIN
    assert parsed.formula.thresholds.orange_composite_min == ORANGE_COMPOSITE_MIN

    # Deterministic tie-breaking: identical 70.00 score sorted by node_id ASCII order
    assert [role.node_id for role in parsed.roles] == ["role_alpha", "role_zeta"]
    assert [role.official_rank for role in parsed.roles] == [1, 2]

    # Per-role MAPE aggregation (NOT raw row average 3.50)
    assert parsed.backtest_summary.forecasted_roles_count == 2
    assert parsed.backtest_summary.mean_mape == 5.0
    assert parsed.backtest_summary.max_mape == 8.0
    assert parsed.backtest_summary.min_sample_size == 4
    assert parsed.backtest_summary.max_sample_size == 6
    assert "rmse" in parsed.forecast.offline_only_metrics
    assert "mae" in parsed.forecast.offline_only_metrics
    assert parsed.rag.embedding_model == "gemini-embedding-001"
    assert parsed.rag.embedding_dimension == 768
    assert parsed.rag.similarity_threshold == 0.65
    assert parsed.rag.caches_gate_refusals is False
    assert parsed.sources_origin == "manifest"
    assert len(parsed.sources) >= 1


def test_methodology_handles_empty_tables_cleanly() -> None:
    empty_conn = FakeMethodologyConnection(pgvector_enabled=False)
    settings = Settings(DATABASE_URL="", LLM_API_KEY="")

    snapshot = get_methodology_snapshot(empty_conn, settings)  # type: ignore[arg-type]

    assert snapshot.health.pgvector_enabled is False
    assert snapshot.health.last_etl_update is None
    assert snapshot.health.has_mock_data is False
    assert snapshot.health.historical_year_span is None
    assert snapshot.health.counts.nodes == 0
    assert snapshot.health.counts.scored_roles == 0
    assert snapshot.backtest_summary.forecasted_roles_count == 0
    assert snapshot.backtest_summary.mean_mape is None
    assert snapshot.backtest_summary.max_mape is None
    assert snapshot.backtest_summary.min_sample_size is None
    assert snapshot.backtest_summary.max_sample_size is None
    assert snapshot.roles == []


def test_load_source_authorities_falls_back_safely_on_missing_or_invalid_manifest(
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    fallback_rows = [
        {
            "source_url": "https://www.nirfindia.org/",
            "collected_at": date(2026, 2, 1),
            "is_mock": False,
            "target_tables": ["nodes", "roi_profiles"],
        },
        {
            "source_url": "javascript:alert(1)",
            "collected_at": date(2026, 2, 1),
            "is_mock": False,
            "target_tables": ["nodes"],
        },
        {
            "source_url": "https:///no-host",
            "collected_at": date(2026, 2, 1),
            "is_mock": False,
            "target_tables": ["nodes"],
        },
    ]
    conn = FakeMethodologyConnection(fallback_sources=fallback_rows)
    caplog.set_level(logging.WARNING, logger=methodology_service.__name__)

    # 1. Missing manifest (OSError)
    missing_path = tmp_path / "does_not_exist.json"
    items, origin = load_source_authorities(conn, manifest_path=missing_path)  # type: ignore[arg-type]
    assert origin == "database_fallback"
    assert len(items) == 1  # javascript: and empty-netloc URL dropped
    assert items[0].source_url == "https://www.nirfindia.org/"
    assert str(tmp_path) not in json.dumps([item.model_dump(mode="json") for item in items])
    assert "Failed to load sources manifest (FileNotFoundError)" in caplog.text
    assert str(tmp_path) not in caplog.text

    # 2. Malformed JSON (ValueError)
    caplog.clear()
    bad_json = tmp_path / "bad.json"
    bad_json.write_text("{not valid json", encoding="utf-8")
    items2, origin2 = load_source_authorities(conn, manifest_path=bad_json)  # type: ignore[arg-type]
    assert origin2 == "database_fallback"
    assert len(items2) >= 1
    assert "Failed to load sources manifest (JSONDecodeError)" in caplog.text
    assert str(tmp_path) not in caplog.text

    # 3. Missing required keys (KeyError) / invalid target_tables type (TypeError)
    caplog.clear()
    bad_schema = tmp_path / "bad_schema.json"
    bad_schema.write_text(
        json.dumps(
            {
                "sources": [
                    {
                        "source_id": "broken",
                        "title": "Broken",
                        "publisher": "Test",
                        "source_url": "https://example.com/",
                        "collected_at": "2026-02-01",
                        "target_tables": "not-a-list",
                    }
                ]
            }
        ),
        encoding="utf-8",
    )
    items3, origin3 = load_source_authorities(conn, manifest_path=bad_schema)  # type: ignore[arg-type]
    assert origin3 == "database_fallback"
    assert len(items3) >= 1
    assert "Failed to load sources manifest (TypeError)" in caplog.text
    assert str(tmp_path) not in caplog.text


def test_load_source_authorities_prefers_cwd_when_root_dir_in_site_packages(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    real_manifest = (
        Path(__file__).resolve().parents[2] / "pipeline" / "raw" / "sources_manifest.json"
    )
    fake_site_packages_file = (
        tmp_path / ".venv" / "lib" / "python3.11" / "site-packages" / "app" / "core" / "config.py"
    )
    fake_site_packages_root = fake_site_packages_file.resolve().parents[3]
    assert "lib" in fake_site_packages_root.parts
    assert not (fake_site_packages_root / "pipeline" / "raw" / "sources_manifest.json").exists()

    # Copy the real manifest into a simulated Render CWD checkout.
    expected_count = len(json.loads(real_manifest.read_text(encoding="utf-8"))["sources"])
    render_cwd = tmp_path / "render_src"
    cwd_manifest = render_cwd / "pipeline" / "raw" / "sources_manifest.json"
    cwd_manifest.parent.mkdir(parents=True)
    cwd_manifest.write_text(real_manifest.read_text(encoding="utf-8"), encoding="utf-8")

    monkeypatch.setattr(methodology_service, "ROOT_DIR", fake_site_packages_root)
    monkeypatch.setattr(
        methodology_service,
        "DEFAULT_MANIFEST_PATH",
        fake_site_packages_root / "pipeline" / "raw" / "sources_manifest.json",
    )
    monkeypatch.chdir(render_cwd)

    conn = FakeMethodologyConnection()
    items, origin = load_source_authorities(conn)  # type: ignore[arg-type]
    assert origin == "manifest"
    assert len(items) == expected_count
    assert expected_count >= 44
    assert all(item.is_mock is False for item in items)

    snapshot = get_methodology_snapshot(conn, Settings(DATABASE_URL="", LLM_API_KEY=""))  # type: ignore[arg-type]
    assert snapshot.sources_origin == "manifest"
    assert len(snapshot.sources) == expected_count
    assert snapshot.health.counts.manifest_sources == expected_count


def test_real_sources_manifest_loads_all_entries() -> None:
    real_manifest = (
        Path(__file__).resolve().parents[2] / "pipeline" / "raw" / "sources_manifest.json"
    )
    expected_count = len(json.loads(real_manifest.read_text(encoding="utf-8"))["sources"])
    conn = FakeMethodologyConnection()
    items, origin = load_source_authorities(conn)  # type: ignore[arg-type]
    assert origin == "manifest"
    assert len(items) == expected_count
    assert len({item.source_id for item in items}) == expected_count
    assert expected_count >= 44
    assert all(item.is_mock is False for item in items)
