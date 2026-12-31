"""Service layer for `GET /api/v1/methodology` data health, formula specs, and sources."""

from __future__ import annotations

import hashlib
import json
import logging
from collections.abc import Mapping, Sequence
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any, cast
from urllib.parse import urlparse

from pipeline.scripts.embed_chunks import EMBEDDING_DIMENSION
from pipeline.scripts.forecast import (
    DEFAULT_ALPHA,
    MAX_HORIZON_YEARS,
    MIN_SAMPLE_SIZE,
    MODEL_RIDGE,
)
from pipeline.scripts.scoring import (
    CAGR_MAX,
    CAGR_MIN,
    FORMULA_VERSION,
    GREEN_COMPOSITE_MIN,
    GREEN_GROWTH_MIN,
    LOW_CONFIDENCE_THRESHOLD,
    ORANGE_COMPOSITE_MIN,
    SALARY_CAGR_MAX,
    SALARY_CAGR_MIN,
    SALARY_LEVEL_MAX_INR,
    SALARY_LEVEL_MIN_INR,
    TIER_LABELS,
    WEIGHT_COMPETITION,
    WEIGHT_CONFIDENCE,
    WEIGHT_GROWTH,
    WEIGHT_RESILIENCE,
    WEIGHT_SALARY,
)
from sqlalchemy import text
from sqlalchemy.engine import Connection, RowMapping

from app.core.config import ROOT_DIR, Settings
from app.models.schemas import (
    FactorKey,
    MethodologyBacktestSummary,
    MethodologyCounts,
    MethodologyFactorSpec,
    MethodologyForecastConfig,
    MethodologyFormulaConfig,
    MethodologyHealthSummary,
    MethodologyMockFlags,
    MethodologyRagConfig,
    MethodologyResponse,
    MethodologyRoleRow,
    MethodologyTierThresholds,
    MomentumTier,
    SourceAuthorityItem,
    SourcesOrigin,
)
from app.services.advisor_service import (
    CACHE_TTL_DAYS,
    REFUSAL_MESSAGE,
    TOP_K_CHUNKS,
)

logger = logging.getLogger(__name__)

MANIFEST_RELATIVE_PATH = Path("pipeline") / "raw" / "sources_manifest.json"
DEFAULT_MANIFEST_PATH = ROOT_DIR / MANIFEST_RELATIVE_PATH
FORMULA_EXPRESSION = "0.30*G + 0.25*C + 0.20*S + 0.15*A + 0.10*D"
RowRecord = RowMapping | Mapping[str, Any]

CHECK_PGVECTOR_SQL = text("""
    SELECT EXISTS (
        SELECT 1
        FROM pg_extension
        WHERE extname = 'vector'
    ) AS enabled
""")

FETCH_HEALTH_COUNTS_SQL = text("""
    SELECT
        (SELECT COUNT(*) FROM nodes) AS nodes_count,
        (SELECT COUNT(*) FROM nodes WHERE mode = 'student') AS student_nodes_count,
        (SELECT COUNT(*) FROM nodes WHERE mode = 'graduate') AS graduate_nodes_count,
        (SELECT COUNT(*) FROM edges) AS edges_count,
        (SELECT COUNT(*) FROM roi_profiles) AS roi_profiles_count,
        (SELECT COUNT(*) FROM demand_timeseries) AS demand_timeseries_count,
        (SELECT COUNT(*) FROM knowledge_chunks) AS knowledge_chunks_count,
        (SELECT MAX(computed_at) FROM market_scores) AS last_etl_update,
        (SELECT MIN(period_year) FROM demand_timeseries WHERE is_forecast = false) AS min_hist_year,
        (SELECT MAX(period_year) FROM demand_timeseries WHERE is_forecast = false) AS max_hist_year,
        (SELECT COALESCE(BOOL_OR(is_mock), false) FROM nodes) AS nodes_mock,
        (SELECT COALESCE(BOOL_OR(is_mock), false) FROM edges) AS edges_mock,
        (SELECT COALESCE(BOOL_OR(is_mock), false) FROM roi_profiles) AS roi_profiles_mock,
        (SELECT COALESCE(BOOL_OR(is_mock), false) FROM market_scores) AS market_scores_mock,
        (SELECT COALESCE(BOOL_OR(is_mock), false) FROM demand_timeseries) AS demand_timeseries_mock,
        (SELECT COALESCE(BOOL_OR(is_mock), false) FROM knowledge_chunks) AS knowledge_chunks_mock
""")

FETCH_SCORED_ROLES_SQL = text("""
    SELECT
        n.node_id,
        n.slug,
        n.title,
        ms.momentum_score,
        ms.tier,
        ms.growth_score,
        ms.competition_score,
        ms.salary_score,
        ms.resilience_score,
        ms.confidence_score,
        ms.pivot_node_ids,
        ms.source_url,
        ms.collected_at,
        (n.is_mock OR ms.is_mock) AS is_mock
    FROM nodes AS n
    JOIN LATERAL (
        SELECT
            momentum_score,
            tier,
            growth_score,
            competition_score,
            salary_score,
            resilience_score,
            confidence_score,
            pivot_node_ids,
            source_url,
            collected_at,
            is_mock
        FROM market_scores
        WHERE node_id = n.node_id
        ORDER BY computed_at DESC, score_id DESC
        LIMIT 1
    ) AS ms ON true
    ORDER BY ms.momentum_score DESC, n.node_id ASC
""")

FETCH_TIMESERIES_FOR_ROLES_SQL = text("""
    SELECT
        node_id,
        period_year,
        is_forecast,
        demand_index,
        ci_lower,
        ci_upper,
        model_type,
        backtest_mape,
        sample_size,
        is_mock
    FROM demand_timeseries
    WHERE node_id = ANY(:node_ids)
    ORDER BY node_id ASC, period_year ASC, is_forecast ASC
""")

FETCH_FALLBACK_SOURCES_SQL = text("""
    SELECT
        source_url,
        MAX(collected_at) AS collected_at,
        COALESCE(BOOL_OR(is_mock), false) AS is_mock,
        ARRAY_AGG(DISTINCT source_table ORDER BY source_table) AS target_tables
    FROM (
        SELECT source_url, collected_at, is_mock, 'nodes' AS source_table FROM nodes
        UNION ALL
        SELECT source_url, collected_at, is_mock, 'market_scores' AS source_table
        FROM market_scores
        UNION ALL
        SELECT source_url, collected_at, is_mock, 'demand_timeseries' AS source_table
        FROM demand_timeseries
        UNION ALL
        SELECT source_url, collected_at, is_mock, 'knowledge_chunks' AS source_table
        FROM knowledge_chunks
    ) AS combined_sources
    GROUP BY source_url
    ORDER BY source_url ASC
""")


def _as_float(value: object) -> float:
    return round(float(cast(float | int | str, value)), 2)


def _as_opt_float(value: object) -> float | None:
    return None if value is None else _as_float(value)


def _as_int(value: object) -> int:
    return 0 if value is None else int(cast(int | float | str, value))


def _is_valid_http_url(raw_url: str) -> bool:
    cleaned = raw_url.strip()
    if not cleaned:
        return False
    parsed = urlparse(cleaned)
    return parsed.scheme in {"http", "https"} and bool(parsed.netloc)


def _parse_iso_date(value: object) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        return date.fromisoformat(value.strip())
    raise ValueError("Invalid collected_at date value.")


def _build_formula_config() -> MethodologyFormulaConfig:
    default_weights: dict[FactorKey, float] = {
        "G": WEIGHT_GROWTH,
        "C": WEIGHT_COMPETITION,
        "S": WEIGHT_SALARY,
        "A": WEIGHT_RESILIENCE,
        "D": WEIGHT_CONFIDENCE,
    }
    factors = [
        MethodologyFactorSpec(
            key="G",
            name="Hiring Growth Velocity",
            weight=WEIGHT_GROWTH,
            rationale=(
                "3-year historical demand CAGR linearly normalized over [-10%, +25%] annual bounds."
            ),
        ),
        MethodologyFactorSpec(
            key="C",
            name="Supply / Competition Balance",
            weight=WEIGHT_COMPETITION,
            rationale=(
                "Demand-to-supply ratio ([0.50, 1.50]) and 3-year demand-minus-supply CAGR spread."
            ),
        ),
        MethodologyFactorSpec(
            key="S",
            name="Entry Salary Trajectory",
            weight=WEIGHT_SALARY,
            rationale=(
                "Real INR median entry salary (3.0–12.0+ LPA, 60%) "
                "plus 3-year salary CAGR ([-5%, +15%], 40%)."
            ),
        ),
        MethodologyFactorSpec(
            key="A",
            name="Automation & Tooling Resilience",
            weight=WEIGHT_RESILIENCE,
            rationale=(
                "Resistance to routine task displacement and AI complementarity benchmark [0, 100]."
            ),
        ),
        MethodologyFactorSpec(
            key="D",
            name="Data Confidence & Freshness",
            weight=WEIGHT_CONFIDENCE,
            rationale=(
                "Independent source count (60 pts), sample length (40 pts), "
                "minus 15 pts per 6 months past collected_at."
            ),
        ),
    ]
    return MethodologyFormulaConfig(
        formula_version=FORMULA_VERSION,
        formula_expression=FORMULA_EXPRESSION,
        default_weights=default_weights,
        factors=factors,
        cagr_bounds_pct=[round(CAGR_MIN * 100.0, 2), round(CAGR_MAX * 100.0, 2)],
        salary_band_inr=[int(SALARY_LEVEL_MIN_INR), int(SALARY_LEVEL_MAX_INR)],
        salary_cagr_bounds_pct=[
            round(SALARY_CAGR_MIN * 100.0, 2),
            round(SALARY_CAGR_MAX * 100.0, 2),
        ],
        thresholds=MethodologyTierThresholds(
            green_composite_min=GREEN_COMPOSITE_MIN,
            green_growth_min=GREEN_GROWTH_MIN,
            orange_composite_min=ORANGE_COMPOSITE_MIN,
            low_confidence_threshold=LOW_CONFIDENCE_THRESHOLD,
        ),
        guardrail_rules=[
            (
                f"Green tier requires composite score >= {GREEN_COMPOSITE_MIN:.1f} "
                f"AND Hiring Growth (G) >= {GREEN_GROWTH_MIN:.1f}. Roles meeting the "
                "composite threshold with lower G are capped at Orange."
            ),
            (
                f"Orange tier covers composite scores in [{ORANGE_COMPOSITE_MIN:.1f}, "
                f"{GREEN_COMPOSITE_MIN:.1f}) or high-composite roles capped by the G guardrail."
            ),
            (
                f"Red tier applies when composite score < {ORANGE_COMPOSITE_MIN:.1f} and "
                "must link at least one adjacent pivot target (never labeled 'dead')."
            ),
            (
                f"Scores with Data Confidence (D) < {LOW_CONFIDENCE_THRESHOLD:.1f} carry a "
                "'Limited Data Coverage' warning regardless of tier."
            ),
        ],
        tier_labels=dict(TIER_LABELS),
    )


def _build_forecast_config() -> MethodologyForecastConfig:
    return MethodologyForecastConfig(
        model_type=MODEL_RIDGE,
        alpha=DEFAULT_ALPHA,
        min_sample_size=MIN_SAMPLE_SIZE,
        max_horizon_years=MAX_HORIZON_YEARS,
        ci_level_pct=95,
        holdout_policy_note=(
            "Time-ordered holdout split without lookahead leakage: "
            "n >= 6 holds out final 2 years; 4 <= n < 6 holds out final 1 year. "
            "Model refits on all historical years before projecting 1–3 years forward "
            "with Student-t 95% prediction intervals clipped at >= 0."
        ),
        persisted_metrics=["backtest_mape", "sample_size", "model_type", "ci_lower", "ci_upper"],
        offline_only_metrics=["rmse", "mae"],
    )


def _build_rag_config(settings: Settings) -> MethodologyRagConfig:
    return MethodologyRagConfig(
        embedding_model=settings.llm_embedding_model,
        embedding_dimension=EMBEDDING_DIMENSION,
        generation_model=settings.llm_model,
        similarity_threshold=settings.rag_similarity_threshold,
        top_k_chunks=TOP_K_CHUNKS,
        cache_ttl_days=CACHE_TTL_DAYS,
        refusal_message=REFUSAL_MESSAGE,
        refusal_policy_note=(
            f"Queries embed with {settings.llm_embedding_model} ({EMBEDDING_DIMENSION}-d "
            f"L2-normalized vectors) and retrieve up to {TOP_K_CHUNKS} pgvector chunks above "
            f"cosine similarity {settings.rag_similarity_threshold:.2f}. Every factual claim "
            "must cite exact retrieved chunk IDs; missing or unverified claims trigger an "
            "explicit refusal. Retrieval-gate refusals are never cached so corpus updates "
            "take effect immediately."
        ),
        caches_gate_refusals=False,
    )


def _parse_manifest_entries(raw_payload: object) -> list[SourceAuthorityItem]:
    if not isinstance(raw_payload, Mapping):
        raise ValueError("Manifest root must be a JSON object.")
    raw_sources = raw_payload.get("sources")
    if not isinstance(raw_sources, list):
        raise ValueError("Manifest 'sources' must be a list.")

    parsed_items: list[SourceAuthorityItem] = []
    for entry in raw_sources:
        if not isinstance(entry, Mapping):
            continue
        source_url = str(entry["source_url"]).strip()
        if not _is_valid_http_url(source_url):
            continue
        source_id = str(entry["source_id"]).strip()
        title = str(entry["title"]).strip()
        publisher = str(entry["publisher"]).strip()
        if not source_id or not title or not publisher:
            continue
        raw_tables = entry.get("target_tables", [])
        if not isinstance(raw_tables, list):
            raise TypeError("target_tables must be a list.")
        parsed_items.append(
            SourceAuthorityItem(
                source_id=source_id,
                title=title,
                publisher=publisher,
                source_url=source_url,
                collected_at=_parse_iso_date(entry["collected_at"]),
                license_or_type=str(entry.get("license_or_type") or "Public Source").strip(),
                refresh_cadence=str(entry.get("refresh_cadence") or "annual").strip(),
                target_tables=[str(t).strip() for t in raw_tables if str(t).strip()],
                notes=str(entry.get("notes") or "").strip(),
                is_mock=False,
            )
        )
    return parsed_items


def _load_fallback_sources_from_db(conn: Connection) -> list[SourceAuthorityItem]:
    rows = conn.execute(FETCH_FALLBACK_SOURCES_SQL).mappings().all()
    items: list[SourceAuthorityItem] = []
    for row in rows:
        raw_url = str(row["source_url"]).strip()
        if not _is_valid_http_url(raw_url):
            continue
        parsed_url = urlparse(raw_url)
        host = parsed_url.netloc.removeprefix("www.")
        digest = hashlib.sha256(raw_url.encode("utf-8")).hexdigest()[:8]
        raw_tables = row["target_tables"]
        tables = (
            [str(t).strip() for t in raw_tables if str(t).strip()]
            if isinstance(raw_tables, Sequence) and not isinstance(raw_tables, str)
            else []
        )
        items.append(
            SourceAuthorityItem(
                source_id=f"db_{digest}",
                title=host or "Verified Source",
                publisher=host or "Database Provenance URL",
                source_url=raw_url,
                collected_at=_parse_iso_date(row["collected_at"]),
                license_or_type="Verified Public Reference",
                refresh_cadence="periodic",
                target_tables=tables,
                notes="Aggregated directly from verified PostgreSQL provenance URLs.",
                is_mock=bool(row["is_mock"]),
            )
        )
    return items


def _resolve_default_manifest_path() -> Path:
    """Return the first existing default manifest path (CWD first, then ROOT_DIR)."""
    candidates = (
        Path.cwd() / MANIFEST_RELATIVE_PATH,
        ROOT_DIR / MANIFEST_RELATIVE_PATH,
    )
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    return ROOT_DIR / MANIFEST_RELATIVE_PATH


def load_source_authorities(
    conn: Connection,
    *,
    manifest_path: Path | None = None,
) -> tuple[list[SourceAuthorityItem], SourcesOrigin]:
    """Safely load canonical sources from manifest JSON, falling back to DB provenance URLs."""
    try:
        resolved_path = (
            manifest_path if manifest_path is not None else _resolve_default_manifest_path()
        )
        raw_text = resolved_path.read_text(encoding="utf-8")
        raw_payload: object = json.loads(raw_text)
        items = _parse_manifest_entries(raw_payload)
        if items:
            return items, "manifest"
    except (OSError, ValueError, KeyError, TypeError) as exc:
        logger.warning("Failed to load sources manifest (%s)", type(exc).__name__)

    return _load_fallback_sources_from_db(conn), "database_fallback"


def _build_role_rows(
    conn: Connection,
    role_rows: Sequence[RowRecord],
) -> tuple[list[MethodologyRoleRow], MethodologyBacktestSummary]:
    if not role_rows:
        return [], MethodologyBacktestSummary(
            forecasted_roles_count=0,
            mean_mape=None,
            max_mape=None,
            min_sample_size=None,
            max_sample_size=None,
            metrics_note=(
                "No scored roles with holdout forecasts are currently stored in PostgreSQL."
            ),
        )

    # Sort deterministically by (-rounded_score, node_id) before assigning 1-based official_rank.
    ordered_rows = sorted(
        role_rows,
        key=lambda row: (-_as_float(row["momentum_score"]), str(row["node_id"])),
    )
    node_ids = [str(row["node_id"]) for row in ordered_rows]
    ts_rows = conn.execute(FETCH_TIMESERIES_FOR_ROLES_SQL, {"node_ids": node_ids}).mappings().all()

    series_by_node: dict[str, list[RowRecord]] = {}
    for ts in ts_rows:
        series_by_node.setdefault(str(ts["node_id"]), []).append(ts)

    result_roles: list[MethodologyRoleRow] = []
    for rank, row in enumerate(ordered_rows, start=1):
        node_id = str(row["node_id"])
        node_ts = series_by_node.get(node_id, [])
        hist_rows = [pt for pt in node_ts if not bool(pt["is_forecast"])]
        fc_rows = [pt for pt in node_ts if bool(pt["is_forecast"])]

        latest_hist = max(hist_rows, key=lambda pt: int(pt["period_year"])) if hist_rows else None
        latest_fc = max(fc_rows, key=lambda pt: int(pt["period_year"])) if fc_rows else None
        forecast_available = latest_fc is not None

        sample_size: int | None
        if latest_fc is not None and latest_fc["sample_size"] is not None:
            sample_size = int(latest_fc["sample_size"])
        elif hist_rows:
            sample_size = len(hist_rows)
        else:
            sample_size = None

        backtest_mape = _as_opt_float(latest_fc["backtest_mape"]) if latest_fc is not None else None
        model_type = (
            str(latest_fc["model_type"])
            if latest_fc is not None and latest_fc["model_type"] is not None
            else None
        )
        if forecast_available and sample_size is not None:
            limitation_note = (
                f"Time-ordered holdout backtest across n={sample_size} historical years "
                f"({len(fc_rows)}-year horizon)."
            )
        elif hist_rows:
            limitation_note = (
                f"Insufficient historical sample size (n={len(hist_rows)} < {MIN_SAMPLE_SIZE}); "
                "forecast omitted."
            )
        else:
            limitation_note = "No demand time-series stored for this role yet."

        confidence = _as_float(row["confidence_score"])
        pivot_ids = [str(pid) for pid in (row["pivot_node_ids"] or [])]

        result_roles.append(
            MethodologyRoleRow(
                node_id=node_id,
                slug=str(row["slug"]),
                title=str(row["title"]),
                official_rank=rank,
                momentum_score=_as_float(row["momentum_score"]),
                tier=cast(MomentumTier, str(row["tier"])),
                growth_score=_as_float(row["growth_score"]),
                competition_score=_as_float(row["competition_score"]),
                salary_score=_as_float(row["salary_score"]),
                resilience_score=_as_float(row["resilience_score"]),
                confidence_score=confidence,
                low_confidence_warning=confidence < LOW_CONFIDENCE_THRESHOLD,
                pivot_node_ids=pivot_ids,
                source_url=str(row["source_url"]),
                collected_at=_parse_iso_date(row["collected_at"]),
                is_mock=bool(row["is_mock"]),
                forecast_available=forecast_available,
                model_type=model_type,
                sample_size=sample_size,
                backtest_mape=backtest_mape,
                latest_year=int(latest_hist["period_year"]) if latest_hist is not None else None,
                latest_demand_index=(
                    _as_float(latest_hist["demand_index"]) if latest_hist is not None else None
                ),
                forecast_end_year=int(latest_fc["period_year"]) if latest_fc is not None else None,
                forecast_end_index=(
                    _as_float(latest_fc["demand_index"]) if latest_fc is not None else None
                ),
                forecast_ci_lower=(
                    _as_opt_float(latest_fc["ci_lower"]) if latest_fc is not None else None
                ),
                forecast_ci_upper=(
                    _as_opt_float(latest_fc["ci_upper"]) if latest_fc is not None else None
                ),
                forecast_limitation_note=limitation_note,
            )
        )

    # Aggregate strictly once per distinct scored role (node_id).
    per_role_mapes = [
        role.backtest_mape
        for role in result_roles
        if role.forecast_available and role.backtest_mape is not None
    ]
    per_role_samples = [
        role.sample_size
        for role in result_roles
        if role.forecast_available and role.sample_size is not None
    ]
    backtest_summary = MethodologyBacktestSummary(
        forecasted_roles_count=len(per_role_mapes),
        mean_mape=(round(sum(per_role_mapes) / len(per_role_mapes), 2) if per_role_mapes else None),
        max_mape=round(max(per_role_mapes), 2) if per_role_mapes else None,
        min_sample_size=min(per_role_samples) if per_role_samples else None,
        max_sample_size=max(per_role_samples) if per_role_samples else None,
        metrics_note=(
            "Holdout MAPE and sample sizes are aggregated once per distinct scored role "
            "from PostgreSQL demand_timeseries. RMSE and MAE are computed during offline "
            "ETL validation (docs/backtest_report.md) and are not persisted per row in SQL."
        ),
    )
    return result_roles, backtest_summary


def get_methodology_snapshot(
    conn: Connection,
    settings: Settings,
    *,
    manifest_path: Path | None = None,
) -> MethodologyResponse:
    """Assemble live data health, formula config, per-role backtests, and source authorities."""
    pgvector_row = conn.execute(CHECK_PGVECTOR_SQL).mappings().first()
    pgvector_enabled = bool(pgvector_row["enabled"]) if pgvector_row is not None else False

    health_row: RowRecord = conn.execute(FETCH_HEALTH_COUNTS_SQL).mappings().first() or {}
    role_rows = conn.execute(FETCH_SCORED_ROLES_SQL).mappings().all()

    roles, backtest_summary = _build_role_rows(conn, role_rows)
    sources, sources_origin = load_source_authorities(conn, manifest_path=manifest_path)

    min_year = health_row.get("min_hist_year")
    max_year = health_row.get("max_hist_year")
    historical_year_span = (
        f"{int(min_year)}–{int(max_year)}"
        if min_year is not None and max_year is not None
        else None
    )

    last_etl_raw = health_row.get("last_etl_update")
    last_etl_update = last_etl_raw if isinstance(last_etl_raw, datetime) else None

    mock_flags = MethodologyMockFlags(
        nodes=bool(health_row.get("nodes_mock") or False),
        edges=bool(health_row.get("edges_mock") or False),
        roi_profiles=bool(health_row.get("roi_profiles_mock") or False),
        market_scores=bool(health_row.get("market_scores_mock") or False),
        demand_timeseries=bool(health_row.get("demand_timeseries_mock") or False),
        knowledge_chunks=bool(health_row.get("knowledge_chunks_mock") or False),
    )
    has_mock_data = (
        mock_flags.nodes
        or mock_flags.edges
        or mock_flags.roi_profiles
        or mock_flags.market_scores
        or mock_flags.demand_timeseries
        or mock_flags.knowledge_chunks
        or any(source.is_mock for source in sources)
    )

    counts = MethodologyCounts(
        nodes=_as_int(health_row.get("nodes_count")),
        student_nodes=_as_int(health_row.get("student_nodes_count")),
        graduate_nodes=_as_int(health_row.get("graduate_nodes_count")),
        edges=_as_int(health_row.get("edges_count")),
        roi_profiles=_as_int(health_row.get("roi_profiles_count")),
        scored_roles=len(roles),
        demand_timeseries_rows=_as_int(health_row.get("demand_timeseries_count")),
        knowledge_chunks=_as_int(health_row.get("knowledge_chunks_count")),
        manifest_sources=len(sources),
    )

    return MethodologyResponse(
        generated_at=datetime.now(UTC),
        health=MethodologyHealthSummary(
            database_status="connected",
            pgvector_enabled=pgvector_enabled,
            last_etl_update=last_etl_update,
            has_mock_data=has_mock_data,
            mock_table_flags=mock_flags,
            counts=counts,
            historical_year_span=historical_year_span,
        ),
        formula=_build_formula_config(),
        forecast=_build_forecast_config(),
        rag=_build_rag_config(settings),
        backtest_summary=backtest_summary,
        roles=roles,
        sources_origin=sources_origin,
        sources=sources,
    )
