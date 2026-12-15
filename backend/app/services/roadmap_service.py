"""Parameterized SQLAlchemy 2.0 services for roadmaps, nodes, forecasts, and flags."""

from __future__ import annotations

import math
from collections import deque
from collections.abc import Mapping, Sequence
from datetime import date, datetime
from typing import Any, cast

from sqlalchemy import text
from sqlalchemy.engine import Connection, RowMapping

from app.models.schemas import (
    AudienceMode,
    ContentFlagCreateRequest,
    ContentFlagCreateResponse,
    EdgeType,
    FlagStatus,
    ForecastPointItem,
    MarketScoreBreakdown,
    MomentumTier,
    NodeDetailResponse,
    NodeForecastResponse,
    NodeType,
    PivotSuggestionItem,
    RoadmapEdgeItem,
    RoadmapMomentumSummary,
    RoadmapNodeItem,
    RoadmapResponse,
    RoiCalculateRequest,
    RoiCalculateResponse,
    RoiProfileItem,
    RoiTierKey,
    SearchResponse,
    SearchResultItem,
    SkillGapSimulateRequest,
    SkillGapSimulateResponse,
    StarterProjectItem,
)

LOW_CONFIDENCE_THRESHOLD = 40.0
DEFAULT_SKILL_PREP_WEEKS = 3
RowRecord = RowMapping | Mapping[str, Any]

FETCH_NODE_EXISTS_SQL = text("""
    SELECT 1
    FROM nodes
    WHERE node_id = :node_id
    LIMIT 1
""")

FETCH_ROADMAP_NODES_SQL = text("""
    SELECT
        n.node_id, n.slug, n.title, n.mode, n.node_type, n.summary,
        n.last_verified, n.source_url, n.collected_at, n.is_mock,
        ms.momentum_score, ms.tier, ms.formula_version,
        ms.confidence_score, ms.is_mock AS score_is_mock
    FROM nodes AS n
    LEFT JOIN LATERAL (
        SELECT momentum_score, tier, formula_version, confidence_score, is_mock
        FROM market_scores
        WHERE node_id = n.node_id
        ORDER BY computed_at DESC, score_id DESC
        LIMIT 1
    ) AS ms ON true
    WHERE n.mode = :mode
    ORDER BY n.node_id ASC
""")

FETCH_ROADMAP_EDGES_SQL = text("""
    SELECT
        e.edge_id, e.source_node_id, e.target_node_id,
        e.edge_type, e.weight, e.condition_label, e.is_mock
    FROM edges AS e
    JOIN nodes AS src ON src.node_id = e.source_node_id
    JOIN nodes AS tgt ON tgt.node_id = e.target_node_id
    WHERE src.mode = :mode AND tgt.mode = :mode
    ORDER BY e.edge_id ASC
""")

FETCH_NODE_DETAIL_SQL = text("""
    SELECT
        node_id, slug, title, mode, node_type, summary, metadata,
        last_verified, source_url, collected_at, is_mock
    FROM nodes
    WHERE node_id = :node_id
    LIMIT 1
""")

FETCH_LATEST_MARKET_SCORE_SQL = text("""
    SELECT
        formula_version, momentum_score, tier, growth_score,
        competition_score, salary_score, resilience_score, confidence_score,
        pivot_node_ids, raw_inputs, computed_at, source_url, collected_at, is_mock
    FROM market_scores
    WHERE node_id = :node_id
    ORDER BY computed_at DESC, score_id DESC
    LIMIT 1
""")

FETCH_ROI_PROFILES_SQL = text("""
    SELECT
        tier_key, tier_label, tuition_min_inr, tuition_max_inr,
        duration_months, entry_salary_p25_inr, entry_salary_median_inr,
        entry_salary_p75_inr, hub_cities, source_url, collected_at, is_mock
    FROM roi_profiles
    WHERE node_id = :node_id
    ORDER BY tier_key ASC
""")

FETCH_SINGLE_ROI_PROFILE_SQL = text("""
    SELECT
        tier_key, tier_label, tuition_min_inr, tuition_max_inr,
        duration_months, entry_salary_p25_inr, entry_salary_median_inr,
        entry_salary_p75_inr, hub_cities, source_url, collected_at, is_mock
    FROM roi_profiles
    WHERE node_id = :node_id AND tier_key = :tier_key
    LIMIT 1
""")

FETCH_PIVOT_EDGE_TARGETS_SQL = text("""
    SELECT
        n.node_id, n.slug, n.title, n.mode, n.node_type,
        e.condition_label, ms.tier, ms.momentum_score
    FROM edges AS e
    JOIN nodes AS n ON n.node_id = e.target_node_id
    LEFT JOIN LATERAL (
        SELECT tier, momentum_score
        FROM market_scores
        WHERE node_id = n.node_id
        ORDER BY computed_at DESC, score_id DESC
        LIMIT 1
    ) AS ms ON true
    WHERE e.source_node_id = :node_id AND e.edge_type = 'pivot'
    ORDER BY n.node_id ASC
""")

FETCH_NODES_WITH_SCORES_SQL = text("""
    SELECT
        n.node_id, n.slug, n.title, n.mode, n.node_type,
        ms.tier, ms.momentum_score
    FROM nodes AS n
    LEFT JOIN LATERAL (
        SELECT tier, momentum_score
        FROM market_scores
        WHERE node_id = n.node_id
        ORDER BY computed_at DESC, score_id DESC
        LIMIT 1
    ) AS ms ON true
    WHERE n.node_id = ANY(:node_ids)
    ORDER BY n.node_id ASC
""")

FETCH_LINKED_PROJECTS_SQL = text("""
    SELECT n.node_id, n.title, n.summary, n.source_url
    FROM edges AS e
    JOIN nodes AS n ON n.node_id = e.target_node_id
    WHERE e.source_node_id = :node_id AND n.node_type = 'project'
    ORDER BY n.node_id ASC
""")

FETCH_ROLE_REQUIRED_SKILLS_SQL = text("""
    SELECT
        n.node_id, n.node_type, n.metadata, n.is_mock, e.is_mock AS edge_is_mock
    FROM edges AS e
    JOIN nodes AS n ON n.node_id = e.target_node_id
    WHERE e.source_node_id = :target_role_id
      AND e.edge_type = 'requires'
      AND n.node_type IN ('skill', 'tool')
    ORDER BY e.weight DESC, n.node_id ASC
""")

FETCH_ROLE_RECOMMENDED_PROJECTS_SQL = text("""
    SELECT
        n.node_id, n.is_mock, e.is_mock AS edge_is_mock
    FROM edges AS e
    JOIN nodes AS n ON n.node_id = e.target_node_id
    WHERE e.source_node_id = :target_role_id
      AND e.edge_type IN ('builds_to', 'requires')
      AND n.node_type = 'project'
    ORDER BY e.weight DESC, n.node_id ASC
""")

FETCH_DEMAND_TIMESERIES_SQL = text("""
    SELECT
        period_year, is_forecast, demand_index, ci_lower, ci_upper,
        model_type, backtest_mape, sample_size, unit,
        source_url, collected_at, is_mock
    FROM demand_timeseries
    WHERE node_id = :node_id
    ORDER BY period_year ASC, is_forecast ASC
""")

INSERT_CONTENT_FLAG_SQL = text("""
    INSERT INTO content_flags (
        node_id, reason, details, suggested_source_url, reporter_ip_hash
    )
    VALUES (
        :node_id, :reason, :details, :suggested_source_url, :reporter_ip_hash
    )
    RETURNING flag_id, node_id, status, created_at
""")

SEARCH_NODES_SQL = text("""
    SELECT
        n.node_id,
        n.title,
        n.mode,
        n.node_type,
        n.last_verified,
        n.is_mock,
        ms.tier,
        ms.momentum_score,
        ms.is_mock AS score_is_mock,
        (
            CASE
                WHEN lower(n.title) = lower(CAST(:query AS TEXT)) THEN 100.0
                WHEN lower(n.title) LIKE lower(CAST(:prefix_pattern AS TEXT)) ESCAPE '\\' THEN 50.0
                ELSE 0.0
            END
            + GREATEST(
                similarity(n.title, CAST(:query AS TEXT)),
                word_similarity(CAST(:query AS TEXT), n.title)
            ) * 20.0
            + ts_rank(
                to_tsvector('english', coalesce(n.title, '') || ' ' || coalesce(n.summary, '')),
                plainto_tsquery('english', CAST(:query AS TEXT))
            ) * 10.0
            + CASE
                WHEN coalesce(n.metadata::text, '') ILIKE CAST(:like_pattern AS TEXT) ESCAPE '\\'
                THEN 2.0
                ELSE 0.0
              END
        ) AS relevance_score
    FROM nodes AS n
    LEFT JOIN LATERAL (
        SELECT tier, momentum_score, is_mock
        FROM market_scores
        WHERE node_id = n.node_id
        ORDER BY computed_at DESC, score_id DESC
        LIMIT 1
    ) AS ms ON true
    WHERE (
        CAST(:mode AS TEXT) IS NULL OR n.mode = CAST(:mode AS TEXT)
    )
    AND (
        CAST(:tier AS TEXT) IS NULL OR ms.tier = CAST(:tier AS TEXT)
    )
    AND (
        n.title ILIKE CAST(:like_pattern AS TEXT) ESCAPE '\\'
        OR n.summary ILIKE CAST(:like_pattern AS TEXT) ESCAPE '\\'
        OR n.slug ILIKE CAST(:like_pattern AS TEXT) ESCAPE '\\'
        OR coalesce(n.metadata::text, '') ILIKE CAST(:like_pattern AS TEXT) ESCAPE '\\'
        OR similarity(n.title, CAST(:query AS TEXT)) >= 0.15
        OR word_similarity(CAST(:query AS TEXT), n.title) >= 0.30
        OR to_tsvector('english', coalesce(n.title, '') || ' ' || coalesce(n.summary, ''))
            @@ plainto_tsquery('english', CAST(:query AS TEXT))
    )
    ORDER BY relevance_score DESC, n.title ASC, n.node_id ASC
    LIMIT CAST(:limit AS INTEGER)
""")


class EntityNotFoundError(LookupError):
    """Raised when a requested node or time-series record does not exist."""


def _as_float(value: object) -> float:
    return float(cast(float | int | str, value))


def _as_opt_float(value: object) -> float | None:
    return None if value is None else _as_float(value)


def _node_exists(conn: Connection, node_id: str) -> bool:
    row = conn.execute(FETCH_NODE_EXISTS_SQL, {"node_id": node_id}).first()
    return row is not None


def _reachable_node_ids(
    root_id: str,
    edge_rows: Sequence[RowRecord],
) -> set[str]:
    adjacency: dict[str, list[str]] = {}
    for row in edge_rows:
        src = str(row["source_node_id"])
        tgt = str(row["target_node_id"])
        adjacency.setdefault(src, []).append(tgt)

    visited: set[str] = {root_id}
    queue: deque[str] = deque([root_id])
    while queue:
        current = queue.popleft()
        for neighbor in adjacency.get(current, []):
            if neighbor not in visited:
                visited.add(neighbor)
                queue.append(neighbor)
    return visited


def _build_roadmap_node(row: RowRecord) -> tuple[RoadmapNodeItem, bool]:
    momentum: RoadmapMomentumSummary | None = None
    score_is_mock = False
    if row["momentum_score"] is not None and row["tier"] is not None:
        confidence = _as_float(row["confidence_score"])
        score_is_mock = bool(row["score_is_mock"])
        momentum = RoadmapMomentumSummary(
            momentum_score=_as_float(row["momentum_score"]),
            tier=cast(MomentumTier, str(row["tier"])),
            formula_version=str(row["formula_version"]),
            low_confidence_warning=confidence < LOW_CONFIDENCE_THRESHOLD,
        )

    item = RoadmapNodeItem(
        node_id=str(row["node_id"]),
        slug=str(row["slug"]),
        title=str(row["title"]),
        mode=cast(AudienceMode, str(row["mode"])),
        node_type=cast(NodeType, str(row["node_type"])),
        summary=str(row["summary"]),
        last_verified=cast(date, row["last_verified"]),
        source_url=str(row["source_url"]),
        collected_at=cast(date, row["collected_at"]),
        is_mock=bool(row["is_mock"]),
        momentum=momentum,
    )
    return item, item.is_mock or score_is_mock


def get_roadmap(
    conn: Connection,
    mode: AudienceMode,
    root_id: str | None = None,
) -> RoadmapResponse:
    """Fetch filtered roadmap nodes, attached momentum summaries, and valid edges."""
    node_rows = conn.execute(FETCH_ROADMAP_NODES_SQL, {"mode": mode}).mappings().all()
    edge_rows = conn.execute(FETCH_ROADMAP_EDGES_SQL, {"mode": mode}).mappings().all()

    available_ids = {str(row["node_id"]) for row in node_rows}
    cleaned_root = root_id.strip() if root_id is not None and root_id.strip() else None
    if cleaned_root is not None:
        if cleaned_root not in available_ids:
            raise EntityNotFoundError(
                f"Root node '{cleaned_root}' was not found for mode '{mode}'."
            )
        allowed_ids = _reachable_node_ids(cleaned_root, edge_rows)
    else:
        allowed_ids = available_ids

    nodes: list[RoadmapNodeItem] = []
    has_mock = False
    for row in node_rows:
        if str(row["node_id"]) in allowed_ids:
            node_item, row_has_mock = _build_roadmap_node(row)
            nodes.append(node_item)
            has_mock = has_mock or row_has_mock

    edges: list[RoadmapEdgeItem] = []
    for row in edge_rows:
        src = str(row["source_node_id"])
        tgt = str(row["target_node_id"])
        if src in allowed_ids and tgt in allowed_ids:
            edge_item = RoadmapEdgeItem(
                edge_id=str(row["edge_id"]),
                source_node_id=src,
                target_node_id=tgt,
                edge_type=cast(EdgeType, str(row["edge_type"])),
                weight=_as_float(row["weight"]),
                condition_label=(
                    str(row["condition_label"]) if row["condition_label"] is not None else None
                ),
                is_mock=bool(row["is_mock"]),
            )
            edges.append(edge_item)
            has_mock = has_mock or edge_item.is_mock

    return RoadmapResponse(
        mode=mode,
        root_id=cleaned_root,
        has_mock_data=has_mock,
        nodes=nodes,
        edges=edges,
    )


def _build_market_score(row: RowRecord | None) -> MarketScoreBreakdown | None:
    if row is None:
        return None
    raw_inputs = dict(row["raw_inputs"]) if isinstance(row["raw_inputs"], Mapping) else {}
    confidence = _as_float(row["confidence_score"])
    pivot_ids = [str(item) for item in (row["pivot_node_ids"] or [])]
    return MarketScoreBreakdown(
        formula_version=str(row["formula_version"]),
        momentum_score=_as_float(row["momentum_score"]),
        tier=cast(MomentumTier, str(row["tier"])),
        growth_score=_as_float(row["growth_score"]),
        competition_score=_as_float(row["competition_score"]),
        salary_score=_as_float(row["salary_score"]),
        resilience_score=_as_float(row["resilience_score"]),
        confidence_score=confidence,
        low_confidence_warning=confidence < LOW_CONFIDENCE_THRESHOLD,
        pivot_node_ids=pivot_ids,
        raw_inputs=raw_inputs,
        explanation_json=raw_inputs,
        computed_at=cast(datetime, row["computed_at"]),
        source_url=str(row["source_url"]),
        collected_at=cast(date, row["collected_at"]),
        is_mock=bool(row["is_mock"]),
    )


def _build_roi_profiles(rows: Sequence[RowRecord]) -> list[RoiProfileItem]:
    return [
        RoiProfileItem(
            tier_key=cast(RoiTierKey, str(row["tier_key"])),
            tier_label=str(row["tier_label"]),
            tuition_min_inr=int(row["tuition_min_inr"]),
            tuition_max_inr=int(row["tuition_max_inr"]),
            duration_months=int(row["duration_months"]),
            entry_salary_p25_inr=int(row["entry_salary_p25_inr"]),
            entry_salary_median_inr=int(row["entry_salary_median_inr"]),
            entry_salary_p75_inr=int(row["entry_salary_p75_inr"]),
            hub_cities=[str(city) for city in (row["hub_cities"] or [])],
            source_url=str(row["source_url"]),
            collected_at=cast(date, row["collected_at"]),
            is_mock=bool(row["is_mock"]),
        )
        for row in rows
    ]


def _fetch_pivot_suggestions(
    conn: Connection,
    node_id: str,
    score_pivot_ids: Sequence[str],
) -> list[PivotSuggestionItem]:
    edge_rows = conn.execute(FETCH_PIVOT_EDGE_TARGETS_SQL, {"node_id": node_id}).mappings().all()
    suggestions: dict[str, PivotSuggestionItem] = {}
    for row in edge_rows:
        target_id = str(row["node_id"])
        suggestions[target_id] = PivotSuggestionItem(
            node_id=target_id,
            slug=str(row["slug"]),
            title=str(row["title"]),
            mode=cast(AudienceMode, str(row["mode"])),
            node_type=cast(NodeType, str(row["node_type"])),
            tier=cast(MomentumTier, str(row["tier"])) if row["tier"] is not None else None,
            momentum_score=_as_opt_float(row["momentum_score"]),
            condition_label=(
                str(row["condition_label"]) if row["condition_label"] is not None else None
            ),
        )

    missing_ids = [pid for pid in score_pivot_ids if pid not in suggestions]
    if missing_ids:
        extra_rows = (
            conn.execute(FETCH_NODES_WITH_SCORES_SQL, {"node_ids": missing_ids}).mappings().all()
        )
        for row in extra_rows:
            target_id = str(row["node_id"])
            suggestions[target_id] = PivotSuggestionItem(
                node_id=target_id,
                slug=str(row["slug"]),
                title=str(row["title"]),
                mode=cast(AudienceMode, str(row["mode"])),
                node_type=cast(NodeType, str(row["node_type"])),
                tier=cast(MomentumTier, str(row["tier"])) if row["tier"] is not None else None,
                momentum_score=_as_opt_float(row["momentum_score"]),
                condition_label="Recommended Pivot",
            )
    return list(suggestions.values())


def _build_starter_projects(
    conn: Connection,
    node_id: str,
    metadata: Mapping[str, Any],
) -> list[StarterProjectItem]:
    linked_rows = conn.execute(FETCH_LINKED_PROJECTS_SQL, {"node_id": node_id}).mappings().all()
    projects: list[StarterProjectItem] = []
    seen_titles: set[str] = set()

    for row in linked_rows:
        title = str(row["title"])
        seen_titles.add(title.casefold())
        projects.append(
            StarterProjectItem(
                node_id=str(row["node_id"]),
                title=title,
                summary=str(row["summary"]) if row["summary"] is not None else None,
                source_url=str(row["source_url"]) if row["source_url"] is not None else None,
            )
        )

    raw_projects = metadata.get("starter_projects")
    if isinstance(raw_projects, list):
        for entry in raw_projects:
            title_text = str(entry).strip() if isinstance(entry, str) else ""
            if title_text and title_text.casefold() not in seen_titles:
                seen_titles.add(title_text.casefold())
                projects.append(StarterProjectItem(title=title_text))
    return projects


def get_node_detail(conn: Connection, node_id: str) -> NodeDetailResponse:
    """Fetch complete node details, score breakdown, ROI profiles, pivots, and projects."""
    node_row = conn.execute(FETCH_NODE_DETAIL_SQL, {"node_id": node_id}).mappings().first()
    if node_row is None:
        raise EntityNotFoundError(f"Node '{node_id}' was not found.")

    score_row = conn.execute(FETCH_LATEST_MARKET_SCORE_SQL, {"node_id": node_id}).mappings().first()
    roi_rows = conn.execute(FETCH_ROI_PROFILES_SQL, {"node_id": node_id}).mappings().all()

    metadata = dict(node_row["metadata"]) if isinstance(node_row["metadata"], Mapping) else {}
    market_score = _build_market_score(score_row)
    roi_profiles = _build_roi_profiles(roi_rows)
    pivot_suggestions = _fetch_pivot_suggestions(
        conn,
        node_id,
        market_score.pivot_node_ids if market_score is not None else [],
    )
    starter_projects = _build_starter_projects(conn, node_id, metadata)

    node_is_mock = bool(node_row["is_mock"])
    has_mock = (
        node_is_mock
        or (market_score is not None and market_score.is_mock)
        or any(profile.is_mock for profile in roi_profiles)
    )

    return NodeDetailResponse(
        node_id=str(node_row["node_id"]),
        slug=str(node_row["slug"]),
        title=str(node_row["title"]),
        mode=cast(AudienceMode, str(node_row["mode"])),
        node_type=cast(NodeType, str(node_row["node_type"])),
        summary=str(node_row["summary"]),
        metadata=metadata,
        last_verified=cast(date, node_row["last_verified"]),
        source_url=str(node_row["source_url"]),
        collected_at=cast(date, node_row["collected_at"]),
        is_mock=node_is_mock,
        has_mock_data=has_mock,
        market_score=market_score,
        roi_profiles=roi_profiles,
        pivot_suggestions=pivot_suggestions,
        starter_projects=starter_projects,
    )


def get_node_forecast(conn: Connection, node_id: str) -> NodeForecastResponse:
    """Fetch ordered historical and forecasted demand points with 95% CI and MAPE."""
    if not _node_exists(conn, node_id):
        raise EntityNotFoundError(f"Node '{node_id}' was not found.")

    rows = conn.execute(FETCH_DEMAND_TIMESERIES_SQL, {"node_id": node_id}).mappings().all()
    if not rows:
        raise EntityNotFoundError(f"No demand forecast time-series found for node '{node_id}'.")

    historical_rows = [row for row in rows if not bool(row["is_forecast"])]
    forecast_rows = [row for row in rows if bool(row["is_forecast"])]
    forecast_available = len(forecast_rows) > 0
    horizon_years = len(forecast_rows)

    sample_size = (
        int(forecast_rows[0]["sample_size"])
        if forecast_rows and forecast_rows[0]["sample_size"] is not None
        else len(historical_rows)
    )
    model_type = (
        str(forecast_rows[0]["model_type"])
        if forecast_rows and forecast_rows[0]["model_type"] is not None
        else (str(rows[0]["model_type"]) if rows[0]["model_type"] is not None else None)
    )
    backtest_mape = (
        _as_opt_float(forecast_rows[0]["backtest_mape"])
        if forecast_rows
        else _as_opt_float(rows[0]["backtest_mape"])
    )

    limitation_note = (
        f"Time-ordered holdout backtest across n={sample_size} historical years "
        f"({horizon_years}-year max projection horizon)."
        if forecast_available
        else "Forecast omitted: fewer than 4 historical data points available."
    )

    points = [
        ForecastPointItem(
            period_year=int(row["period_year"]),
            is_forecast=bool(row["is_forecast"]),
            demand_index=_as_float(row["demand_index"]),
            ci_lower=_as_opt_float(row["ci_lower"]),
            ci_upper=_as_opt_float(row["ci_upper"]),
            source_url=str(row["source_url"]),
            collected_at=cast(date, row["collected_at"]),
            is_mock=bool(row["is_mock"]),
        )
        for row in rows
    ]

    anchor_row = historical_rows[-1] if historical_rows else rows[0]
    latest_collected = max(cast(date, row["collected_at"]) for row in rows)

    return NodeForecastResponse(
        node_id=node_id,
        forecast_available=forecast_available,
        model_type=model_type,
        horizon_years=horizon_years,
        sample_size=sample_size,
        backtest_mape=backtest_mape,
        unit=str(anchor_row["unit"]),
        source_url=str(anchor_row["source_url"]),
        collected_at=latest_collected,
        has_mock_data=any(point.is_mock for point in points),
        limitation_note=limitation_note,
        points=points,
    )


def create_content_flag(
    conn: Connection,
    payload: ContentFlagCreateRequest,
    reporter_ip_hash: str | None = None,
) -> ContentFlagCreateResponse:
    """Persist a user-submitted content accuracy flag for an existing node."""
    if not _node_exists(conn, payload.node_id):
        raise EntityNotFoundError(f"Node '{payload.node_id}' was not found.")

    row = (
        conn.execute(
            INSERT_CONTENT_FLAG_SQL,
            {
                "node_id": payload.node_id,
                "reason": payload.reason,
                "details": payload.details,
                "suggested_source_url": payload.suggested_source_url,
                "reporter_ip_hash": reporter_ip_hash,
            },
        )
        .mappings()
        .one()
    )
    conn.commit()

    return ContentFlagCreateResponse(
        flag_id=int(row["flag_id"]),
        node_id=str(row["node_id"]),
        status=cast(FlagStatus, str(row["status"])),
        created_at=cast(datetime, row["created_at"]),
    )


def _compute_payback_months(
    total_outlay_inr: int,
    annual_salary_inr: int,
    savings_rate_pct: float,
) -> int:
    if total_outlay_inr == 0:
        return 0
    monthly_savings = (annual_salary_inr / 12.0) * (savings_rate_pct / 100.0)
    if monthly_savings <= 0:
        raise ValueError(
            "Cannot calculate payback months when entry salary is zero and outlay is positive."
        )
    return math.ceil(total_outlay_inr / monthly_savings)


def calculate_node_roi(
    conn: Connection,
    payload: RoiCalculateRequest,
) -> RoiCalculateResponse:
    """Compute deterministic INR outlay, monthly savings, and payback months for a node tier."""
    if not _node_exists(conn, payload.node_id):
        raise EntityNotFoundError(f"Node '{payload.node_id}' was not found.")

    row = (
        conn.execute(
            FETCH_SINGLE_ROI_PROFILE_SQL,
            {"node_id": payload.node_id, "tier_key": payload.tier_key},
        )
        .mappings()
        .first()
    )
    if row is None:
        raise EntityNotFoundError(
            f"No ROI profile found for node '{payload.node_id}' and tier '{payload.tier_key}'."
        )

    tuition_min = int(row["tuition_min_inr"])
    tuition_max = int(row["tuition_max_inr"])
    tuition_used_inr = (
        payload.custom_tuition_inr
        if payload.custom_tuition_inr is not None
        else round((tuition_min + tuition_max) / 2)
    )

    duration_months = int(row["duration_months"])
    total_outlay_inr = tuition_used_inr + (payload.monthly_living_cost_inr * duration_months)

    salary_p25 = int(row["entry_salary_p25_inr"])
    salary_median = int(row["entry_salary_median_inr"])
    salary_p75 = int(row["entry_salary_p75_inr"])

    estimated_monthly_savings_inr = round(
        (salary_median / 12.0) * (payload.savings_rate_pct / 100.0)
    )
    payback_months_p25 = _compute_payback_months(
        total_outlay_inr, salary_p25, payload.savings_rate_pct
    )
    payback_months_median = _compute_payback_months(
        total_outlay_inr, salary_median, payload.savings_rate_pct
    )
    payback_months_p75 = _compute_payback_months(
        total_outlay_inr, salary_p75, payload.savings_rate_pct
    )
    row_is_mock = bool(row["is_mock"])

    return RoiCalculateResponse(
        node_id=payload.node_id,
        tier_key=cast(RoiTierKey, str(row["tier_key"])),
        tier_label=str(row["tier_label"]),
        duration_months=duration_months,
        tuition_used_inr=tuition_used_inr,
        total_outlay_inr=total_outlay_inr,
        entry_salary_p25_inr=salary_p25,
        entry_salary_median_inr=salary_median,
        entry_salary_p75_inr=salary_p75,
        estimated_monthly_savings_inr=estimated_monthly_savings_inr,
        payback_months_p25=payback_months_p25,
        payback_months_median=payback_months_median,
        payback_months_p75=payback_months_p75,
        source_url=str(row["source_url"]),
        collected_at=cast(date, row["collected_at"]),
        is_mock=row_is_mock,
        has_mock_data=row_is_mock,
    )


def _extract_skill_prep_weeks(metadata: object) -> int:
    if isinstance(metadata, Mapping):
        raw_weeks = metadata.get("estimated_weeks")
        if isinstance(raw_weeks, int | float) and not isinstance(raw_weeks, bool) and raw_weeks > 0:
            return math.ceil(float(raw_weeks))
    return DEFAULT_SKILL_PREP_WEEKS


def simulate_skill_gap(
    conn: Connection,
    payload: SkillGapSimulateRequest,
) -> SkillGapSimulateResponse:
    """Compute completed vs. missing bridge skills, starter projects, and prep weeks."""
    target_row = (
        conn.execute(FETCH_NODE_DETAIL_SQL, {"node_id": payload.target_role_id}).mappings().first()
    )
    if target_row is None:
        raise EntityNotFoundError(f"Target role '{payload.target_role_id}' was not found.")

    target_type = str(target_row["node_type"])
    if target_type not in {"role", "specialization"}:
        raise ValueError(
            f"Node '{payload.target_role_id}' has type '{target_type}'; "
            "skill-gap simulation requires a 'role' or 'specialization' target."
        )

    skill_rows = (
        conn.execute(
            FETCH_ROLE_REQUIRED_SKILLS_SQL,
            {"target_role_id": payload.target_role_id},
        )
        .mappings()
        .all()
    )
    project_rows = (
        conn.execute(
            FETCH_ROLE_RECOMMENDED_PROJECTS_SQL,
            {"target_role_id": payload.target_role_id},
        )
        .mappings()
        .all()
    )

    known_set = set(payload.known_skill_ids)
    completed_skill_ids: list[str] = []
    missing_bridge_skill_ids: list[str] = []
    seen_skill_ids: set[str] = set()
    prep_weeks = 0

    for row in skill_rows:
        skill_id = str(row["node_id"])
        if skill_id in seen_skill_ids:
            continue
        seen_skill_ids.add(skill_id)
        if skill_id in known_set:
            completed_skill_ids.append(skill_id)
        else:
            missing_bridge_skill_ids.append(skill_id)
            prep_weeks += _extract_skill_prep_weeks(row["metadata"])

    recommended_project_ids: list[str] = []
    seen_project_ids: set[str] = set()
    for row in project_rows:
        project_id = str(row["node_id"])
        if project_id not in seen_project_ids:
            seen_project_ids.add(project_id)
            recommended_project_ids.append(project_id)

    total_required = len(completed_skill_ids) + len(missing_bridge_skill_ids)
    readiness_pct = (
        round((len(completed_skill_ids) / total_required) * 100.0, 2) if total_required > 0 else 0.0
    )
    estimated_prep_weeks = prep_weeks if missing_bridge_skill_ids else 0

    has_mock = (
        bool(target_row["is_mock"])
        or any(bool(row["is_mock"]) or bool(row["edge_is_mock"]) for row in skill_rows)
        or any(bool(row["is_mock"]) or bool(row["edge_is_mock"]) for row in project_rows)
    )

    return SkillGapSimulateResponse(
        target_role_id=payload.target_role_id,
        readiness_pct=readiness_pct,
        completed_skill_ids=completed_skill_ids,
        missing_bridge_skill_ids=missing_bridge_skill_ids,
        recommended_project_ids=recommended_project_ids,
        estimated_prep_weeks=estimated_prep_weeks,
        has_mock_data=has_mock,
    )


def _escape_like_pattern(raw_value: str) -> str:
    return raw_value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def search_nodes(
    conn: Connection,
    *,
    query: str,
    mode: AudienceMode | None = None,
    tier: MomentumTier | None = None,
    limit: int = 20,
) -> SearchResponse:
    """Fuzzy and full-text search across all roadmap nodes with optional mode/tier filters."""
    cleaned_query = query.strip()
    if not cleaned_query:
        raise ValueError("Search query 'q' must be a non-empty string.")
    if limit < 1 or limit > 50:
        raise ValueError("Search 'limit' must be between 1 and 50.")

    escaped = _escape_like_pattern(cleaned_query)
    rows = (
        conn.execute(
            SEARCH_NODES_SQL,
            {
                "query": cleaned_query,
                "prefix_pattern": f"{escaped}%",
                "like_pattern": f"%{escaped}%",
                "mode": mode,
                "tier": tier,
                "limit": limit,
            },
        )
        .mappings()
        .all()
    )

    results: list[SearchResultItem] = []
    has_mock = False
    for row in rows:
        node_is_mock = bool(row["is_mock"])
        score_is_mock = bool(row["score_is_mock"]) if row["score_is_mock"] is not None else False
        item = SearchResultItem(
            node_id=str(row["node_id"]),
            title=str(row["title"]),
            mode=cast(AudienceMode, str(row["mode"])),
            node_type=cast(NodeType, str(row["node_type"])),
            tier=cast(MomentumTier, str(row["tier"])) if row["tier"] is not None else None,
            momentum_score=_as_opt_float(row["momentum_score"]),
            last_verified=cast(date, row["last_verified"]),
            is_mock=node_is_mock,
        )
        results.append(item)
        has_mock = has_mock or node_is_mock or score_is_mock

    return SearchResponse(
        query=cleaned_query,
        has_mock_data=has_mock,
        results=results,
    )
