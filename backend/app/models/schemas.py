"""Strict Pydantic v2 schemas for `/api/v1` endpoints."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator

AudienceMode = Literal["student", "graduate"]
NodeType = Literal[
    "stage",
    "exam",
    "degree",
    "specialization",
    "role",
    "skill",
    "tool",
    "project",
]
EdgeType = Literal["pathway", "requires", "builds_to", "pivot"]
MomentumTier = Literal["green", "orange", "red"]
RoiTierKey = Literal["govt", "private", "self_paced"]
FlagReason = Literal[
    "outdated_fee",
    "wrong_eligibility",
    "stale_salary",
    "broken_link",
    "other",
]
FlagStatus = Literal["open", "reviewed", "resolved", "dismissed"]


class StrictSchema(BaseModel):
    """Base schema forbidding unexpected extra fields."""

    model_config = ConfigDict(extra="forbid")


class RoadmapMomentumSummary(StrictSchema):
    """Compact Market Momentum badge summary attached to roadmap nodes."""

    momentum_score: float
    tier: MomentumTier
    formula_version: str
    low_confidence_warning: bool


class RoadmapNodeItem(StrictSchema):
    """Single node item inside the interactive roadmap graph payload."""

    node_id: str
    slug: str
    title: str
    mode: AudienceMode
    node_type: NodeType
    summary: str
    last_verified: date
    source_url: str
    collected_at: date
    is_mock: bool
    momentum: RoadmapMomentumSummary | None = None


class RoadmapEdgeItem(StrictSchema):
    """Directed edge connecting two nodes inside the returned roadmap graph."""

    edge_id: str
    source_node_id: str
    target_node_id: str
    edge_type: EdgeType
    weight: float
    condition_label: str | None = None
    is_mock: bool


class RoadmapResponse(StrictSchema):
    """Response contract for `GET /api/v1/roadmaps`."""

    mode: AudienceMode
    root_id: str | None = None
    has_mock_data: bool
    nodes: list[RoadmapNodeItem]
    edges: list[RoadmapEdgeItem]


class MarketScoreBreakdown(StrictSchema):
    """Full glass-box Market Momentum breakdown for a single node."""

    formula_version: str
    momentum_score: float
    tier: MomentumTier
    growth_score: float
    competition_score: float
    salary_score: float
    resilience_score: float
    confidence_score: float
    low_confidence_warning: bool
    pivot_node_ids: list[str]
    raw_inputs: dict[str, Any]
    explanation_json: dict[str, Any]
    computed_at: datetime
    source_url: str
    collected_at: date
    is_mock: bool


class RoiProfileItem(StrictSchema):
    """Tuition and entry-level compensation profile for a degree or role tier."""

    tier_key: RoiTierKey
    tier_label: str
    tuition_min_inr: int
    tuition_max_inr: int
    duration_months: int
    entry_salary_p25_inr: int
    entry_salary_median_inr: int
    entry_salary_p75_inr: int
    hub_cities: list[str]
    source_url: str
    collected_at: date
    is_mock: bool


class PivotSuggestionItem(StrictSchema):
    """Adjacent transition or pivot node recommendation."""

    node_id: str
    slug: str
    title: str
    mode: AudienceMode
    node_type: NodeType
    tier: MomentumTier | None = None
    momentum_score: float | None = None
    condition_label: str | None = None


class StarterProjectItem(StrictSchema):
    """Starter portfolio project linked via graph edges or node metadata."""

    node_id: str | None = None
    title: str
    summary: str | None = None
    source_url: str | None = None


class NodeDetailResponse(StrictSchema):
    """Response contract for `GET /api/v1/nodes/{node_id}`."""

    node_id: str
    slug: str
    title: str
    mode: AudienceMode
    node_type: NodeType
    summary: str
    metadata: dict[str, Any]
    last_verified: date
    source_url: str
    collected_at: date
    is_mock: bool
    has_mock_data: bool
    market_score: MarketScoreBreakdown | None = None
    roi_profiles: list[RoiProfileItem]
    pivot_suggestions: list[PivotSuggestionItem]
    starter_projects: list[StarterProjectItem]


class ForecastPointItem(StrictSchema):
    """Single historical or forecasted annual demand observation."""

    period_year: int
    is_forecast: bool
    demand_index: float
    ci_lower: float | None = None
    ci_upper: float | None = None
    source_url: str
    collected_at: date
    is_mock: bool


class NodeForecastResponse(StrictSchema):
    """Response contract for `GET /api/v1/nodes/{node_id}/forecast`."""

    node_id: str
    forecast_available: bool
    model_type: str | None = None
    horizon_years: int
    sample_size: int
    backtest_mape: float | None = None
    unit: str
    source_url: str
    collected_at: date
    has_mock_data: bool
    limitation_note: str
    points: list[ForecastPointItem]


class ContentFlagCreateRequest(StrictSchema):
    """Request payload for `POST /api/v1/flags`."""

    node_id: str = Field(min_length=1, max_length=128)
    reason: FlagReason
    details: str = Field(min_length=1, max_length=2000)
    suggested_source_url: str | None = Field(default=None, max_length=500)

    @field_validator("node_id", "details")
    @classmethod
    def _validate_non_blank(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Field must be a non-empty string.")
        return stripped

    @field_validator("suggested_source_url")
    @classmethod
    def _validate_optional_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        if not stripped:
            return None
        parsed = urlparse(stripped)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("suggested_source_url must be a valid http:// or https:// URL.")
        return stripped


class ContentFlagCreateResponse(StrictSchema):
    """Response contract for `POST /api/v1/flags`."""

    flag_id: int
    node_id: str
    status: FlagStatus
    created_at: datetime


class RoiCalculateRequest(StrictSchema):
    """Request payload for `POST /api/v1/roi/calculate`."""

    node_id: str = Field(min_length=1, max_length=128)
    tier_key: RoiTierKey
    custom_tuition_inr: int | None = Field(default=None, ge=0, le=50_000_000)
    monthly_living_cost_inr: int = Field(default=8000, ge=0, le=500_000)
    savings_rate_pct: float = Field(default=30.0, ge=1.0, le=100.0)

    @field_validator("node_id")
    @classmethod
    def _validate_node_id(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("node_id must be a non-empty string.")
        return stripped


class RoiCalculateResponse(StrictSchema):
    """Response contract for `POST /api/v1/roi/calculate`."""

    node_id: str
    tier_key: RoiTierKey
    tier_label: str
    duration_months: int
    tuition_used_inr: int
    total_outlay_inr: int
    entry_salary_p25_inr: int
    entry_salary_median_inr: int
    entry_salary_p75_inr: int
    estimated_monthly_savings_inr: int
    payback_months_p25: int
    payback_months_median: int
    payback_months_p75: int
    source_url: str
    collected_at: date
    is_mock: bool
    has_mock_data: bool


class SkillGapSimulateRequest(StrictSchema):
    """Request payload for `POST /api/v1/simulator/skill-gap`."""

    current_background: str = Field(min_length=1, max_length=128)
    known_skill_ids: list[str] = Field(default_factory=list, max_length=100)
    target_role_id: str = Field(min_length=1, max_length=128)

    @field_validator("current_background", "target_role_id")
    @classmethod
    def _validate_non_blank_text(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Field must be a non-empty string.")
        return stripped

    @field_validator("known_skill_ids")
    @classmethod
    def _normalize_known_skill_ids(cls, values: list[str]) -> list[str]:
        deduped: dict[str, None] = {}
        for item in values:
            stripped = item.strip()
            if stripped:
                deduped[stripped] = None
        return list(deduped.keys())


class SkillGapSimulateResponse(StrictSchema):
    """Response contract for `POST /api/v1/simulator/skill-gap`."""

    target_role_id: str
    readiness_pct: float = Field(ge=0.0, le=100.0)
    completed_skill_ids: list[str]
    missing_bridge_skill_ids: list[str]
    recommended_project_ids: list[str]
    estimated_prep_weeks: int = Field(ge=0)
    has_mock_data: bool


class AdvisorCitationItem(StrictSchema):
    """Verified database record citation attached to an advisor answer."""

    chunk_id: str
    node_id: str | None = None
    title: str
    source_url: str
    collected_at: date


class AdvisorQueryRequest(StrictSchema):
    """Request payload for `POST /api/v1/advisor/query`."""

    question: str = Field(min_length=1, max_length=1000)
    node_id: str | None = Field(default=None, max_length=128)

    @field_validator("question")
    @classmethod
    def _validate_non_blank_question(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("question must be a non-empty string.")
        return stripped

    @field_validator("node_id")
    @classmethod
    def _normalize_optional_node_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        return stripped or None


class AdvisorQueryResponse(StrictSchema):
    """Response contract for `POST /api/v1/advisor/query`."""

    answer: str
    refused: bool
    cached: bool
    citations: list[AdvisorCitationItem]
    has_mock_data: bool


class SearchResultItem(StrictSchema):
    """Single node match returned by `GET /api/v1/search`."""

    node_id: str
    title: str
    mode: AudienceMode
    node_type: NodeType
    tier: MomentumTier | None = None
    momentum_score: float | None = None
    last_verified: date
    is_mock: bool


class SearchResponse(StrictSchema):
    """Response contract for `GET /api/v1/search`."""

    query: str
    has_mock_data: bool
    results: list[SearchResultItem]
