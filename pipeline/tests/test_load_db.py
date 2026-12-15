"""Offline unit tests for PathPulse end-to-end ETL and PostgreSQL upsert runner."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

import pytest

from pipeline.scripts import load_db
from pipeline.scripts.load_db import (
    LoadError,
    UpsertBundle,
    apply_upsert_bundle,
    build_upsert_bundle,
    main,
    resolve_database_url,
    run_etl,
)
from pipeline.scripts.validate import DEFAULT_RAW_DIR


def test_resolve_database_url_normalization_and_env_file(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Normalizes postgres:// and postgresql:// to postgresql+psycopg:// and reads .env."""
    assert (
        resolve_database_url("postgres://user:pass@host:5432/db?sslmode=require")
        == "postgresql+psycopg://user:pass@host:5432/db?sslmode=require"
    )
    assert (
        resolve_database_url("postgresql://user:pass@host:5432/db")
        == "postgresql+psycopg://user:pass@host:5432/db"
    )

    monkeypatch.delenv("DATABASE_URL", raising=False)
    env_file = tmp_path / ".env"
    env_file.write_text(
        "DATABASE_URL=postgresql://neon:secret@ep-demo.neon.tech/pathpulse?sslmode=require\n",
        encoding="utf-8",
    )
    assert (
        resolve_database_url(env_file=env_file)
        == "postgresql+psycopg://neon:secret@ep-demo.neon.tech/pathpulse?sslmode=require"
    )

    monkeypatch.delenv("DATABASE_URL", raising=False)
    empty_env = tmp_path / ".env.empty"
    empty_env.write_text("", encoding="utf-8")
    with pytest.raises(LoadError, match="DATABASE_URL is not set"):
        resolve_database_url(env_file=empty_env)

    with pytest.raises(LoadError, match="empty"):
        resolve_database_url("   ")


def test_build_upsert_bundle_shapes() -> None:
    """Payload builder validates raw data and produces complete table upsert dictionaries."""
    bundle, forecasts = build_upsert_bundle(raw_dir=DEFAULT_RAW_DIR)

    assert isinstance(bundle, UpsertBundle)
    assert bundle.counts["nodes"] >= 60
    assert bundle.counts["edges"] >= 120
    assert bundle.counts["roi_profiles"] >= 30
    assert 15 <= bundle.counts["market_scores"] <= 20
    assert len(forecasts) == bundle.counts["market_scores"]
    assert bundle.counts["demand_timeseries"] == len(forecasts) * 9  # 6 historical + 3 forecast
    assert all(row["is_mock"] is False for row in bundle.nodes)
    assert all(row["is_mock"] is False for row in bundle.edges)
    assert all(row["is_mock"] is False for row in bundle.roi_profiles)
    assert all(row["is_mock"] is False for row in bundle.market_scores)
    assert all(row["is_mock"] is False for row in bundle.demand_timeseries)

    node_sample = bundle.nodes[0]
    assert isinstance(json.loads(node_sample["metadata"]), dict)
    assert node_sample["source_url"].startswith("https://")

    score_by_id = {row["node_id"]: row for row in bundle.market_scores}
    assert "role_data_analyst" in score_by_id
    assert isinstance(json.loads(score_by_id["role_data_analyst"]["raw_inputs"]), dict)

    roi_sample = bundle.roi_profiles[0]
    assert isinstance(roi_sample["hub_cities"], list)


def test_dry_run_skips_database_connection(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """--dry-run validates and computes all payloads without invoking create_engine."""
    create_engine_mock = MagicMock()
    monkeypatch.setattr(load_db, "create_engine", create_engine_mock)

    summary = run_etl(raw_dir=DEFAULT_RAW_DIR, dry_run=True)
    assert summary.dry_run is True
    assert summary.counts["demand_timeseries"] == len(summary.forecast_results) * 9
    create_engine_mock.assert_not_called()

    exit_code = main(["--raw-dir", str(DEFAULT_RAW_DIR), "--dry-run"])
    captured = capsys.readouterr()
    assert exit_code == 0
    assert "DRY RUN PASSED:" in captured.out
    create_engine_mock.assert_not_called()


def test_apply_upsert_bundle_executes_parameterized_statements_in_fk_order() -> None:
    """DB execution runs parameterized ON CONFLICT upserts in foreign-key-safe order."""
    bundle, _ = build_upsert_bundle(raw_dir=DEFAULT_RAW_DIR)
    executed: list[tuple[str, list[dict[str, Any]]]] = []

    mock_conn = MagicMock()

    def _record_execute(stmt: Any, params: list[dict[str, Any]]) -> None:
        executed.append((str(stmt), params))

    mock_conn.execute.side_effect = _record_execute
    apply_upsert_bundle(mock_conn, bundle)

    assert len(executed) == 5
    sql_texts = [sql for sql, _ in executed]
    assert "INSERT INTO nodes" in sql_texts[0] and "ON CONFLICT (node_id)" in sql_texts[0]
    assert "INSERT INTO edges" in sql_texts[1] and "ON CONFLICT (edge_id)" in sql_texts[1]
    assert (
        "INSERT INTO roi_profiles" in sql_texts[2]
        and "ON CONFLICT (node_id, tier_key)" in sql_texts[2]
    )
    assert (
        "INSERT INTO market_scores" in sql_texts[3]
        and "ON CONFLICT (node_id, formula_version)" in sql_texts[3]
    )
    assert (
        "INSERT INTO demand_timeseries" in sql_texts[4]
        and "ON CONFLICT (node_id, period_year, is_forecast)" in sql_texts[4]
    )

    assert len(executed[0][1]) == bundle.counts["nodes"]
    assert len(executed[4][1]) == bundle.counts["demand_timeseries"]


def test_run_etl_uses_normalized_engine_and_disposes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Non-dry-run ETL creates engine with normalized URL, commits transaction, and disposes."""
    mock_conn = MagicMock()
    mock_begin_ctx = MagicMock()
    mock_begin_ctx.__enter__.return_value = mock_conn
    mock_begin_ctx.__exit__.return_value = False

    mock_engine = MagicMock()
    mock_engine.begin.return_value = mock_begin_ctx

    create_engine_mock = MagicMock(return_value=mock_engine)
    monkeypatch.setattr(load_db, "create_engine", create_engine_mock)

    summary = run_etl(
        raw_dir=DEFAULT_RAW_DIR,
        dry_run=False,
        database_url="postgresql://user:pass@ep-demo.neon.tech/pathpulse",
    )

    assert summary.dry_run is False
    create_engine_mock.assert_called_once_with(
        "postgresql+psycopg://user:pass@ep-demo.neon.tech/pathpulse",
        pool_pre_ping=True,
    )
    assert mock_conn.execute.call_count == 5
    mock_engine.dispose.assert_called_once()


def test_cli_returns_nonzero_when_database_url_missing(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """CLI exits with status 1 and informative stderr message when DATABASE_URL is absent."""
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setattr(load_db, "ENV_FILE", tmp_path / "missing.env")

    exit_code = main(["--raw-dir", str(DEFAULT_RAW_DIR)])
    captured = capsys.readouterr()
    assert exit_code == 1
    assert "ETL LOAD FAILED" in captured.err
