"""End-to-end PathPulse ETL runner: validate, score, forecast, and PostgreSQL upsert."""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import ENV_FILE, normalize_database_url
from pipeline.scripts.forecast import (
    MAX_HORIZON_YEARS,
    MODEL_OLS,
    MODEL_RIDGE,
    ModelType,
    NodeForecastResult,
    forecast_raw_directory,
)
from pipeline.scripts.scoring import MarketScoreRecord, score_raw_directory
from pipeline.scripts.validate import DEFAULT_RAW_DIR, ValidationError, validate_raw_directory

UPSERT_NODES_SQL = text("""
    INSERT INTO nodes (
        node_id, slug, title, mode, node_type, summary, metadata,
        last_verified, source_url, collected_at, is_mock
    )
    VALUES (
        :node_id, :slug, :title, :mode, :node_type, :summary, CAST(:metadata AS jsonb),
        :last_verified, :source_url, :collected_at, :is_mock
    )
    ON CONFLICT (node_id) DO UPDATE SET
        slug = EXCLUDED.slug,
        title = EXCLUDED.title,
        mode = EXCLUDED.mode,
        node_type = EXCLUDED.node_type,
        summary = EXCLUDED.summary,
        metadata = EXCLUDED.metadata,
        last_verified = EXCLUDED.last_verified,
        source_url = EXCLUDED.source_url,
        collected_at = EXCLUDED.collected_at,
        is_mock = EXCLUDED.is_mock,
        updated_at = now()
""")

UPSERT_EDGES_SQL = text("""
    INSERT INTO edges (
        edge_id, source_node_id, target_node_id, edge_type, weight,
        condition_label, source_url, collected_at, is_mock
    )
    VALUES (
        :edge_id, :source_node_id, :target_node_id, :edge_type, :weight,
        :condition_label, :source_url, :collected_at, :is_mock
    )
    ON CONFLICT (edge_id) DO UPDATE SET
        source_node_id = EXCLUDED.source_node_id,
        target_node_id = EXCLUDED.target_node_id,
        edge_type = EXCLUDED.edge_type,
        weight = EXCLUDED.weight,
        condition_label = EXCLUDED.condition_label,
        source_url = EXCLUDED.source_url,
        collected_at = EXCLUDED.collected_at,
        is_mock = EXCLUDED.is_mock
""")

UPSERT_ROI_PROFILES_SQL = text("""
    INSERT INTO roi_profiles (
        node_id, tier_key, tier_label, tuition_min_inr, tuition_max_inr,
        duration_months, entry_salary_p25_inr, entry_salary_median_inr,
        entry_salary_p75_inr, hub_cities, source_url, collected_at, is_mock
    )
    VALUES (
        :node_id, :tier_key, :tier_label, :tuition_min_inr, :tuition_max_inr,
        :duration_months, :entry_salary_p25_inr, :entry_salary_median_inr,
        :entry_salary_p75_inr, :hub_cities, :source_url, :collected_at, :is_mock
    )
    ON CONFLICT (node_id, tier_key) DO UPDATE SET
        tier_label = EXCLUDED.tier_label,
        tuition_min_inr = EXCLUDED.tuition_min_inr,
        tuition_max_inr = EXCLUDED.tuition_max_inr,
        duration_months = EXCLUDED.duration_months,
        entry_salary_p25_inr = EXCLUDED.entry_salary_p25_inr,
        entry_salary_median_inr = EXCLUDED.entry_salary_median_inr,
        entry_salary_p75_inr = EXCLUDED.entry_salary_p75_inr,
        hub_cities = EXCLUDED.hub_cities,
        source_url = EXCLUDED.source_url,
        collected_at = EXCLUDED.collected_at,
        is_mock = EXCLUDED.is_mock
""")

UPSERT_MARKET_SCORES_SQL = text("""
    INSERT INTO market_scores (
        node_id, formula_version, growth_score, competition_score,
        salary_score, resilience_score, confidence_score, momentum_score,
        tier, pivot_node_ids, raw_inputs, computed_at,
        source_url, collected_at, is_mock
    )
    VALUES (
        :node_id, :formula_version, :growth_score, :competition_score,
        :salary_score, :resilience_score, :confidence_score, :momentum_score,
        :tier, :pivot_node_ids, CAST(:raw_inputs AS jsonb), :computed_at,
        :source_url, :collected_at, :is_mock
    )
    ON CONFLICT (node_id, formula_version) DO UPDATE SET
        growth_score = EXCLUDED.growth_score,
        competition_score = EXCLUDED.competition_score,
        salary_score = EXCLUDED.salary_score,
        resilience_score = EXCLUDED.resilience_score,
        confidence_score = EXCLUDED.confidence_score,
        momentum_score = EXCLUDED.momentum_score,
        tier = EXCLUDED.tier,
        pivot_node_ids = EXCLUDED.pivot_node_ids,
        raw_inputs = EXCLUDED.raw_inputs,
        computed_at = EXCLUDED.computed_at,
        source_url = EXCLUDED.source_url,
        collected_at = EXCLUDED.collected_at,
        is_mock = EXCLUDED.is_mock
""")

UPSERT_DEMAND_TIMESERIES_SQL = text("""
    INSERT INTO demand_timeseries (
        node_id, period_year, is_forecast, demand_index, ci_lower, ci_upper,
        model_type, backtest_mape, sample_size, unit,
        source_url, collected_at, is_mock
    )
    VALUES (
        :node_id, :period_year, :is_forecast, :demand_index, :ci_lower, :ci_upper,
        :model_type, :backtest_mape, :sample_size, :unit,
        :source_url, :collected_at, :is_mock
    )
    ON CONFLICT (node_id, period_year, is_forecast) DO UPDATE SET
        demand_index = EXCLUDED.demand_index,
        ci_lower = EXCLUDED.ci_lower,
        ci_upper = EXCLUDED.ci_upper,
        model_type = EXCLUDED.model_type,
        backtest_mape = EXCLUDED.backtest_mape,
        sample_size = EXCLUDED.sample_size,
        unit = EXCLUDED.unit,
        source_url = EXCLUDED.source_url,
        collected_at = EXCLUDED.collected_at,
        is_mock = EXCLUDED.is_mock
""")


class LoadError(RuntimeError):
    """Raised when DB configuration or ETL payload loading fails."""


@dataclass(frozen=True, slots=True)
class UpsertBundle:
    """Parameterized row payloads ready for idempotent PostgreSQL upserts."""

    nodes: tuple[dict[str, Any], ...]
    edges: tuple[dict[str, Any], ...]
    roi_profiles: tuple[dict[str, Any], ...]
    market_scores: tuple[dict[str, Any], ...]
    demand_timeseries: tuple[dict[str, Any], ...]

    @property
    def counts(self) -> dict[str, int]:
        """Return per-table row counts."""
        return {
            "nodes": len(self.nodes),
            "edges": len(self.edges),
            "roi_profiles": len(self.roi_profiles),
            "market_scores": len(self.market_scores),
            "demand_timeseries": len(self.demand_timeseries),
        }


@dataclass(frozen=True, slots=True)
class LoadSummary:
    """Summary returned by a dry-run or live ETL load."""

    dry_run: bool
    counts: dict[str, int]
    forecast_results: tuple[NodeForecastResult, ...]


def resolve_database_url(
    database_url: str | None = None,
    *,
    env_file: Path | None = None,
) -> str:
    """Resolve and normalize DATABASE_URL from argument, env, or root `.env`."""
    if database_url is not None:
        normalized = normalize_database_url(database_url)
        if not normalized:
            raise LoadError("DATABASE_URL is empty.")
        return normalized

    target_env = ENV_FILE if env_file is None else env_file
    if target_env.exists():
        load_dotenv(dotenv_path=target_env, override=False)

    raw_url = os.environ.get("DATABASE_URL", "")
    normalized = normalize_database_url(raw_url)
    if not normalized:
        raise LoadError(
            "DATABASE_URL is not set. Configure it in `.env` or environment, or pass --dry-run."
        )
    return normalized


def _load_json_array(path: Path) -> list[dict[str, Any]]:
    payload: Any = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, list):
        raise LoadError(f"Expected JSON array in {path}")
    return [dict(item) for item in payload]


def _serialize_node_row(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "node_id": str(row["node_id"]).strip(),
        "slug": str(row["slug"]).strip(),
        "title": str(row["title"]).strip(),
        "mode": str(row["mode"]).strip(),
        "node_type": str(row["node_type"]).strip(),
        "summary": str(row["summary"]).strip(),
        "metadata": json.dumps(row["metadata"], sort_keys=True),
        "last_verified": date.fromisoformat(str(row["last_verified"])),
        "source_url": str(row["source_url"]).strip(),
        "collected_at": date.fromisoformat(str(row["collected_at"])),
        "is_mock": bool(row["is_mock"]),
    }


def _serialize_edge_row(row: dict[str, Any]) -> dict[str, Any]:
    label = row.get("condition_label")
    return {
        "edge_id": str(row["edge_id"]).strip(),
        "source_node_id": str(row["source_node_id"]).strip(),
        "target_node_id": str(row["target_node_id"]).strip(),
        "edge_type": str(row["edge_type"]).strip(),
        "weight": round(float(row["weight"]), 2),
        "condition_label": str(label).strip() if isinstance(label, str) and label.strip() else None,
        "source_url": str(row["source_url"]).strip(),
        "collected_at": date.fromisoformat(str(row["collected_at"])),
        "is_mock": bool(row["is_mock"]),
    }


def _serialize_roi_row(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "node_id": str(row["node_id"]).strip(),
        "tier_key": str(row["tier_key"]).strip(),
        "tier_label": str(row["tier_label"]).strip(),
        "tuition_min_inr": int(row["tuition_min_inr"]),
        "tuition_max_inr": int(row["tuition_max_inr"]),
        "duration_months": int(row["duration_months"]),
        "entry_salary_p25_inr": int(row["entry_salary_p25_inr"]),
        "entry_salary_median_inr": int(row["entry_salary_median_inr"]),
        "entry_salary_p75_inr": int(row["entry_salary_p75_inr"]),
        "hub_cities": [str(city).strip() for city in row["hub_cities"]],
        "source_url": str(row["source_url"]).strip(),
        "collected_at": date.fromisoformat(str(row["collected_at"])),
        "is_mock": bool(row["is_mock"]),
    }


def _serialize_score_row(record: MarketScoreRecord) -> dict[str, Any]:
    payload = record.to_db_dict()
    payload["raw_inputs"] = json.dumps(payload["raw_inputs"], sort_keys=True)
    return payload


def build_upsert_bundle(
    raw_dir: Path = DEFAULT_RAW_DIR,
    *,
    horizon_years: int = MAX_HORIZON_YEARS,
    model_name: ModelType = MODEL_RIDGE,
    reference_date: date | None = None,
) -> tuple[UpsertBundle, tuple[NodeForecastResult, ...]]:
    """Run validate -> score -> forecast and assemble parameterized upsert payloads."""
    validate_raw_directory(raw_dir=raw_dir, reference_date=reference_date)
    score_records = score_raw_directory(raw_dir=raw_dir, reference_date=reference_date)
    forecast_results = forecast_raw_directory(
        raw_dir=raw_dir,
        horizon_years=horizon_years,
        model_name=model_name,
        reference_date=reference_date,
    )

    nodes_rows = tuple(_serialize_node_row(r) for r in _load_json_array(raw_dir / "nodes.json"))
    edges_rows = tuple(_serialize_edge_row(r) for r in _load_json_array(raw_dir / "edges.json"))
    roi_rows = tuple(_serialize_roi_row(r) for r in _load_json_array(raw_dir / "roi_profiles.json"))
    score_rows = tuple(_serialize_score_row(rec) for rec in score_records)
    ts_rows = tuple(rec.to_db_dict() for result in forecast_results for rec in result.records)

    bundle = UpsertBundle(
        nodes=nodes_rows,
        edges=edges_rows,
        roi_profiles=roi_rows,
        market_scores=score_rows,
        demand_timeseries=ts_rows,
    )
    return bundle, tuple(forecast_results)


def apply_upsert_bundle(conn: Connection, bundle: UpsertBundle) -> None:
    """Execute idempotent PostgreSQL upserts in foreign-key-safe order."""
    if bundle.nodes:
        conn.execute(UPSERT_NODES_SQL, list(bundle.nodes))
    if bundle.edges:
        conn.execute(UPSERT_EDGES_SQL, list(bundle.edges))
    if bundle.roi_profiles:
        conn.execute(UPSERT_ROI_PROFILES_SQL, list(bundle.roi_profiles))
    if bundle.market_scores:
        conn.execute(UPSERT_MARKET_SCORES_SQL, list(bundle.market_scores))
    if bundle.demand_timeseries:
        conn.execute(UPSERT_DEMAND_TIMESERIES_SQL, list(bundle.demand_timeseries))


def run_etl(
    raw_dir: Path = DEFAULT_RAW_DIR,
    *,
    dry_run: bool = False,
    database_url: str | None = None,
    engine: Engine | None = None,
    horizon_years: int = MAX_HORIZON_YEARS,
    model_name: ModelType = MODEL_RIDGE,
    reference_date: date | None = None,
) -> LoadSummary:
    """Execute the full PathPulse ETL pipeline and optionally persist to PostgreSQL."""
    bundle, forecast_results = build_upsert_bundle(
        raw_dir=raw_dir,
        horizon_years=horizon_years,
        model_name=model_name,
        reference_date=reference_date,
    )
    if dry_run:
        return LoadSummary(
            dry_run=True,
            counts=bundle.counts,
            forecast_results=forecast_results,
        )

    target_engine = engine
    owns_engine = False
    if target_engine is None:
        resolved_url = resolve_database_url(database_url)
        target_engine = create_engine(resolved_url, pool_pre_ping=True)
        owns_engine = True

    try:
        with target_engine.begin() as conn:
            apply_upsert_bundle(conn, bundle)
    finally:
        if owns_engine:
            target_engine.dispose()

    return LoadSummary(
        dry_run=False,
        counts=bundle.counts,
        forecast_results=forecast_results,
    )


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint for running PathPulse end-to-end ETL and database upserts."""
    parser = argparse.ArgumentParser(
        description="Validate, score, forecast, and upsert PathPulse datasets into PostgreSQL."
    )
    parser.add_argument(
        "--raw-dir",
        type=Path,
        default=DEFAULT_RAW_DIR,
        help="Path to raw datasets directory (default: pipeline/raw).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate and compute all payloads without connecting to PostgreSQL.",
    )
    parser.add_argument(
        "--horizon-years",
        type=int,
        default=MAX_HORIZON_YEARS,
        help="Forecast horizon in years (1..3, default: 3).",
    )
    parser.add_argument(
        "--model",
        choices=[MODEL_RIDGE, MODEL_OLS],
        default=MODEL_RIDGE,
        help="Regression estimator to fit (default: ridge_linear_v1).",
    )
    args = parser.parse_args(list(argv) if argv is not None else None)
    try:
        summary = run_etl(
            raw_dir=args.raw_dir,
            dry_run=args.dry_run,
            horizon_years=args.horizon_years,
            model_name=args.model,
        )
    except (ValidationError, ValueError, LoadError, SQLAlchemyError) as exc:
        print(f"ETL LOAD FAILED:\n{exc}", file=sys.stderr)
        return 1

    mode_label = "DRY RUN PASSED" if summary.dry_run else "DB UPSERT PASSED"
    counts_str = ", ".join(f"{table}={count}" for table, count in summary.counts.items())
    print(f"{mode_label}: {counts_str}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
