"""Deterministic Market Momentum v1.0 scoring engine for PathPulse."""

from __future__ import annotations

import argparse
import json
import math
import sys
from collections.abc import Sequence
from datetime import UTC, date, datetime
from numbers import Real
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlparse

import pandas as pd
from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator

from pipeline.scripts.validate import DEFAULT_RAW_DIR, ValidationError, validate_raw_directory

FORMULA_VERSION = "v1.0"

WEIGHT_GROWTH = 0.30
WEIGHT_COMPETITION = 0.25
WEIGHT_SALARY = 0.20
WEIGHT_RESILIENCE = 0.15
WEIGHT_CONFIDENCE = 0.10

CAGR_MIN = -0.10
CAGR_MAX = 0.25

GREEN_COMPOSITE_MIN = 70.0
GREEN_GROWTH_MIN = 55.0
ORANGE_COMPOSITE_MIN = 45.0
LOW_CONFIDENCE_THRESHOLD = 40.0

SALARY_LEVEL_MIN_INR = 300_000.0
SALARY_LEVEL_MAX_INR = 1_200_000.0
SALARY_CAGR_MIN = -0.05
SALARY_CAGR_MAX = 0.15

TierKey = Literal["green", "orange", "red"]

TIER_LABELS: dict[TierKey, str] = {
    "green": "High Growth & Resilient",
    "orange": "Volatile / Skill-Dependent",
    "red": "Contracting / Pivot Recommended",
}


class ScoringError(ValueError):
    """Raised when scoring inputs fail validation or provenance invariants."""


class MarketScoreRecord(BaseModel):
    """Strict Pydantic v2 record matching the `market_scores` PostgreSQL schema."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    node_id: str = Field(min_length=1)
    formula_version: str = Field(default=FORMULA_VERSION, min_length=1)
    growth_score: float = Field(ge=0.0, le=100.0)
    competition_score: float = Field(ge=0.0, le=100.0)
    salary_score: float = Field(ge=0.0, le=100.0)
    resilience_score: float = Field(ge=0.0, le=100.0)
    confidence_score: float = Field(ge=0.0, le=100.0)
    momentum_score: float = Field(ge=0.0, le=100.0)
    tier: TierKey
    pivot_node_ids: list[str] = Field(default_factory=list)
    raw_inputs: dict[str, Any]
    computed_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    source_url: str = Field(min_length=1)
    collected_at: date
    is_mock: bool

    @field_validator("node_id", "formula_version")
    @classmethod
    def _strip_non_empty(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Field must be a non-empty string.")
        return stripped

    @field_validator("source_url")
    @classmethod
    def _validate_source_url(cls, value: str) -> str:
        stripped = value.strip()
        parsed = urlparse(stripped)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("source_url must be a valid non-empty http:// or https:// URL.")
        return stripped

    @field_validator(
        "growth_score",
        "competition_score",
        "salary_score",
        "resilience_score",
        "confidence_score",
        "momentum_score",
    )
    @classmethod
    def _validate_finite_score(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("Score must be finite.")
        return round(float(value), 2)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def composite_score(self) -> float:
        """Alias for `momentum_score` used in API and CLI breakdowns."""
        return self.momentum_score

    @computed_field  # type: ignore[prop-decorator]
    @property
    def tier_label(self) -> str:
        """Human-readable WCAG AA badge label for `tier`."""
        return TIER_LABELS[self.tier]

    @computed_field  # type: ignore[prop-decorator]
    @property
    def explanation_json(self) -> dict[str, Any]:
        """Glass-box breakdown payload stored in `market_scores.raw_inputs`."""
        return self.raw_inputs

    def to_db_dict(self) -> dict[str, Any]:
        """Serialize exclusively the 15 insertable columns of `market_scores`."""
        return {
            "node_id": self.node_id,
            "formula_version": self.formula_version,
            "growth_score": self.growth_score,
            "competition_score": self.competition_score,
            "salary_score": self.salary_score,
            "resilience_score": self.resilience_score,
            "confidence_score": self.confidence_score,
            "momentum_score": self.momentum_score,
            "tier": self.tier,
            "pivot_node_ids": list(self.pivot_node_ids),
            "raw_inputs": dict(self.raw_inputs),
            "computed_at": self.computed_at,
            "source_url": self.source_url,
            "collected_at": self.collected_at,
            "is_mock": self.is_mock,
        }


def _validate_finite_number(value: object, name: str) -> float:
    if isinstance(value, bool) or not isinstance(value, Real):
        raise ScoringError(f"{name} must be a numeric value, got {type(value).__name__}.")
    numeric = float(value)
    if not math.isfinite(numeric):
        raise ScoringError(f"{name} must be a finite number (got {value}).")
    return numeric


def _validate_sub_score(value: object, name: str) -> float:
    numeric = _validate_finite_number(value, name)
    if numeric < 0.0 or numeric > 100.0:
        raise ScoringError(f"{name} must be within [0.0, 100.0], got {numeric}.")
    return round(numeric, 2)


def _clamp_0_100(value: float) -> float:
    return round(min(100.0, max(0.0, value)), 2)


def _linear_scale(value: float, low: float, high: float) -> float:
    return _clamp_0_100(((value - low) / (high - low)) * 100.0)


def _validate_provenance(
    source_url: object,
    collected_at: object,
    is_mock: object,
) -> tuple[str, date, bool]:
    if not isinstance(source_url, str) or not source_url.strip():
        raise ScoringError("source_url must be a non-empty string.")
    parsed_url = urlparse(source_url.strip())
    if parsed_url.scheme not in {"http", "https"} or not parsed_url.netloc:
        raise ScoringError("source_url must be a valid http:// or https:// URL.")

    if isinstance(collected_at, datetime):
        parsed_date = collected_at.date()
    elif isinstance(collected_at, date):
        parsed_date = collected_at
    elif isinstance(collected_at, str) and collected_at.strip():
        try:
            parsed_date = date.fromisoformat(collected_at.strip())
        except ValueError as exc:
            raise ScoringError(f"collected_at must be a valid ISO date: {collected_at}") from exc
    else:
        raise ScoringError("collected_at must be a date or non-empty ISO date string.")

    if not isinstance(is_mock, bool):
        raise ScoringError("is_mock must be a strict boolean.")
    return source_url.strip(), parsed_date, is_mock


def _compute_series_cagr(
    observations: Sequence[tuple[int, float]],
    series_name: str,
) -> tuple[float, int, int, float, float]:
    """Compute 3-year (or max-available) CAGR from (period_year, value) pairs."""
    if len(observations) < 2:
        raise ScoringError(f"{series_name} requires at least 2 annual observations.")

    year_map: dict[int, float] = {}
    for raw_year, raw_val in observations:
        if isinstance(raw_year, bool) or not isinstance(raw_year, int):
            raise ScoringError(f"{series_name} year must be an integer, got {raw_year!r}.")
        val = _validate_finite_number(raw_val, f"{series_name}[{raw_year}]")
        if val <= 0.0:
            raise ScoringError(f"{series_name}[{raw_year}] must be > 0 for CAGR, got {val}.")
        if raw_year in year_map:
            raise ScoringError(f"Duplicate year {raw_year} in {series_name}.")
        year_map[raw_year] = val

    sorted_years = sorted(year_map)
    end_year = sorted_years[-1]
    target_start = end_year - 3
    if target_start in year_map:
        start_year = target_start
    elif len(sorted_years) >= 4:
        start_year = sorted_years[-4]
    else:
        start_year = sorted_years[0]

    years_elapsed = end_year - start_year
    start_val = year_map[start_year]
    end_val = year_map[end_year]
    cagr = (end_val / start_val) ** (1.0 / years_elapsed) - 1.0
    return cagr, start_year, end_year, start_val, end_val


def normalize_cagr_to_growth_score(cagr: object) -> float:
    """Linearly normalize annual CAGR from [-10%, +25%] to [0.0, 100.0]."""
    numeric_cagr = _validate_finite_number(cagr, "cagr")
    return _linear_scale(numeric_cagr, CAGR_MIN, CAGR_MAX)


def compute_growth_score(
    demand_observations: Sequence[tuple[int, float]],
) -> tuple[float, dict[str, Any]]:
    """Compute Hiring Growth Score (G) from 3-year historical demand CAGR."""
    cagr, start_year, end_year, start_val, end_val = _compute_series_cagr(
        demand_observations,
        "demand_index",
    )
    score = normalize_cagr_to_growth_score(cagr)
    details = {
        "window": f"{start_year}-{end_year}",
        "start_demand_index": start_val,
        "end_demand_index": end_val,
        "cagr_pct": round(cagr * 100.0, 2),
        "bounds_pct": [CAGR_MIN * 100.0, CAGR_MAX * 100.0],
    }
    return score, details


def compute_competition_score(
    demand_observations: Sequence[tuple[int, float]],
    supply_observations: Sequence[tuple[int, float]],
) -> tuple[float, dict[str, Any]]:
    """Compute Supply / Competition Balance (C) from demand-vs-supply ratio & growth gap."""
    demand_cagr, _, d_end_year, _, latest_demand = _compute_series_cagr(
        demand_observations,
        "demand_index",
    )
    supply_cagr, _, s_end_year, _, latest_supply = _compute_series_cagr(
        supply_observations,
        "supply_volume_index",
    )
    ratio = latest_demand / latest_supply
    ratio_score = _linear_scale(ratio, 0.50, 1.50)
    growth_gap = demand_cagr - supply_cagr
    gap_score = _linear_scale(growth_gap, -0.25, 0.25)
    score = round(0.50 * ratio_score + 0.50 * gap_score, 2)
    details = {
        "latest_demand_year": d_end_year,
        "latest_supply_year": s_end_year,
        "demand_to_supply_ratio": round(ratio, 4),
        "demand_minus_supply_cagr_pct": round(growth_gap * 100.0, 2),
    }
    return score, details


def compute_salary_score(
    salary_observations: Sequence[tuple[int, float]],
) -> tuple[float, dict[str, Any]]:
    """Compute Entry Salary Trajectory (S) from INR median level and 3-year CAGR."""
    sal_cagr, start_year, end_year, start_sal, end_sal = _compute_series_cagr(
        salary_observations,
        "median_salary_inr",
    )
    level_score = _linear_scale(end_sal, SALARY_LEVEL_MIN_INR, SALARY_LEVEL_MAX_INR)
    trajectory_score = _linear_scale(sal_cagr, SALARY_CAGR_MIN, SALARY_CAGR_MAX)
    score = round(0.60 * level_score + 0.40 * trajectory_score, 2)
    details = {
        "window": f"{start_year}-{end_year}",
        "start_salary_inr": start_sal,
        "latest_salary_inr": end_sal,
        "salary_cagr_pct": round(sal_cagr * 100.0, 2),
    }
    return score, details


def compute_resilience_score(
    automation_resilience_pct: object,
) -> tuple[float, dict[str, Any]]:
    """Validate and normalize Automation & Tooling Resilience (A) in [0.0, 100.0]."""
    score = _validate_sub_score(automation_resilience_pct, "automation_resilience_pct")
    return score, {"automation_resilience_pct": score}


def compute_confidence_score(
    source_count: int,
    sample_size: int,
    collected_at: date,
    reference_date: date | None = None,
) -> tuple[float, dict[str, Any]]:
    """Compute Data Confidence & Freshness (D) in [0.0, 100.0]."""
    if isinstance(source_count, bool) or source_count < 1:
        raise ScoringError(f"source_count must be an integer >= 1, got {source_count!r}.")
    if isinstance(sample_size, bool) or sample_size < 1:
        raise ScoringError(f"sample_size must be an integer >= 1, got {sample_size!r}.")

    ref_date = reference_date or date.today()
    age_days = max(0, (ref_date - collected_at).days)
    six_month_periods = age_days // 180
    freshness_penalty = 15.0 * six_month_periods

    source_pts = (min(source_count, 3) / 3.0) * 60.0
    sample_pts = (min(sample_size, 6) / 6.0) * 40.0
    score = _clamp_0_100(source_pts + sample_pts - freshness_penalty)
    details = {
        "source_count": source_count,
        "sample_size": sample_size,
        "age_days": age_days,
        "freshness_penalty_pts": freshness_penalty,
    }
    return score, details


def classify_tier(composite_score: float, growth_score: float) -> tuple[TierKey, str]:
    """Deterministically classify tier with the green growth guardrail (G >= 55.0)."""
    score = _validate_sub_score(composite_score, "composite_score")
    growth = _validate_sub_score(growth_score, "growth_score")

    if score >= GREEN_COMPOSITE_MIN and growth >= GREEN_GROWTH_MIN:
        tier: TierKey = "green"
    elif score >= ORANGE_COMPOSITE_MIN:
        tier = "orange"
    else:
        tier = "red"
    return tier, TIER_LABELS[tier]


def _build_explanation_payload(
    *,
    growth_score: float,
    competition_score: float,
    salary_score: float,
    resilience_score: float,
    confidence_score: float,
    composite_score: float,
    tier: TierKey,
    tier_label: str,
    raw_inputs: dict[str, Any],
) -> dict[str, Any]:
    return {
        "formula_version": FORMULA_VERSION,
        "formula": "0.30*G + 0.25*C + 0.20*S + 0.15*A + 0.10*D",
        "composite_score": composite_score,
        "tier": tier,
        "tier_label": tier_label,
        "low_confidence_warning": confidence_score < LOW_CONFIDENCE_THRESHOLD,
        "weights": {
            "G": WEIGHT_GROWTH,
            "C": WEIGHT_COMPETITION,
            "S": WEIGHT_SALARY,
            "A": WEIGHT_RESILIENCE,
            "D": WEIGHT_CONFIDENCE,
        },
        "factors": {
            "G": {
                "name": "Hiring Growth Velocity",
                "weight": WEIGHT_GROWTH,
                "score": growth_score,
                "rationale": (
                    "3-year historical demand CAGR linearly normalized over [-10%, +25%]."
                ),
            },
            "C": {
                "name": "Supply / Competition Balance",
                "weight": WEIGHT_COMPETITION,
                "score": competition_score,
                "rationale": "Demand-to-supply ratio and relative 3-year growth balance.",
            },
            "S": {
                "name": "Entry Salary Trajectory",
                "weight": WEIGHT_SALARY,
                "score": salary_score,
                "rationale": "INR median entry salary benchmarked on 3–12 LPA + 3-year CAGR.",
            },
            "A": {
                "name": "Automation & Tooling Resilience",
                "weight": WEIGHT_RESILIENCE,
                "score": resilience_score,
                "rationale": "Task-level automation resistance percentage [0, 100].",
            },
            "D": {
                "name": "Data Confidence & Freshness",
                "weight": WEIGHT_CONFIDENCE,
                "score": confidence_score,
                "rationale": "Source diversity, sample depth, and 6-month freshness decay.",
            },
        },
        "raw_inputs": raw_inputs,
    }


def compute_market_score(
    *,
    node_id: str,
    growth_score: float,
    competition_score: float,
    salary_score: float,
    resilience_score: float,
    confidence_score: float,
    source_url: str,
    collected_at: date | str,
    is_mock: bool,
    raw_inputs: dict[str, Any] | None = None,
    pivot_node_ids: Sequence[str] | None = None,
) -> MarketScoreRecord:
    """Compute weighted Market Momentum score and build a strict MarketScoreRecord."""
    if not isinstance(node_id, str) or not node_id.strip():
        raise ScoringError("node_id must be a non-empty string.")
    clean_url, clean_date, clean_mock = _validate_provenance(source_url, collected_at, is_mock)

    g_val = _validate_sub_score(growth_score, "growth_score")
    c_val = _validate_sub_score(competition_score, "competition_score")
    s_val = _validate_sub_score(salary_score, "salary_score")
    a_val = _validate_sub_score(resilience_score, "resilience_score")
    d_val = _validate_sub_score(confidence_score, "confidence_score")

    composite = round(
        WEIGHT_GROWTH * g_val
        + WEIGHT_COMPETITION * c_val
        + WEIGHT_SALARY * s_val
        + WEIGHT_RESILIENCE * a_val
        + WEIGHT_CONFIDENCE * d_val,
        2,
    )
    tier, tier_label = classify_tier(composite, g_val)
    explanation = _build_explanation_payload(
        growth_score=g_val,
        competition_score=c_val,
        salary_score=s_val,
        resilience_score=a_val,
        confidence_score=d_val,
        composite_score=composite,
        tier=tier,
        tier_label=tier_label,
        raw_inputs=dict(raw_inputs or {}),
    )
    return MarketScoreRecord(
        node_id=node_id.strip(),
        formula_version=FORMULA_VERSION,
        growth_score=g_val,
        competition_score=c_val,
        salary_score=s_val,
        resilience_score=a_val,
        confidence_score=d_val,
        momentum_score=composite,
        tier=tier,
        pivot_node_ids=list(pivot_node_ids or []),
        raw_inputs=explanation,
        source_url=clean_url,
        collected_at=clean_date,
        is_mock=clean_mock,
    )


def _score_node_dataframe(
    node_id: str,
    group: pd.DataFrame,
    pivot_node_ids: Sequence[str],
    reference_date: date | None,
) -> MarketScoreRecord:
    ordered = group.sort_values("period_year")
    years = [int(y) for y in ordered["period_year"].tolist()]
    demand_obs = list(zip(years, [float(v) for v in ordered["demand_index"].tolist()], strict=True))
    supply_obs = list(
        zip(years, [float(v) for v in ordered["supply_volume_index"].tolist()], strict=True)
    )
    salary_obs = list(
        zip(years, [float(v) for v in ordered["median_salary_inr"].tolist()], strict=True)
    )

    latest = ordered.iloc[-1]
    latest_date = date.fromisoformat(str(latest["collected_at"]))
    g_score, g_meta = compute_growth_score(demand_obs)
    c_score, c_meta = compute_competition_score(demand_obs, supply_obs)
    s_score, s_meta = compute_salary_score(salary_obs)
    a_score, a_meta = compute_resilience_score(latest["automation_resilience_pct"])
    d_score, d_meta = compute_confidence_score(
        source_count=int(latest["source_count"]),
        sample_size=len(ordered),
        collected_at=latest_date,
        reference_date=reference_date,
    )

    return compute_market_score(
        node_id=node_id,
        growth_score=g_score,
        competition_score=c_score,
        salary_score=s_score,
        resilience_score=a_score,
        confidence_score=d_score,
        source_url=str(latest["source_url"]),
        collected_at=latest_date,
        is_mock=bool(ordered["is_mock"].astype(bool).any()),
        raw_inputs={"G": g_meta, "C": c_meta, "S": s_meta, "A": a_meta, "D": d_meta},
        pivot_node_ids=pivot_node_ids,
    )


def _load_pivot_map(edges_path: Path) -> dict[str, list[str]]:
    if not edges_path.exists():
        return {}
    edges = json.loads(edges_path.read_text(encoding="utf-8"))
    pivots: dict[str, list[str]] = {}
    for edge in edges:
        if edge.get("edge_type") == "pivot":
            src = str(edge["source_node_id"])
            tgt = str(edge["target_node_id"])
            pivots.setdefault(src, []).append(tgt)
    return pivots


def score_raw_directory(
    raw_dir: Path = DEFAULT_RAW_DIR,
    reference_date: date | None = None,
) -> list[MarketScoreRecord]:
    """Validate raw datasets and compute Market Momentum scores for all demand-history nodes."""
    validate_raw_directory(raw_dir=raw_dir, reference_date=reference_date)
    demand_df = pd.read_csv(raw_dir / "demand_history.csv", keep_default_na=True)
    pivot_map = _load_pivot_map(raw_dir / "edges.json")

    records: list[MarketScoreRecord] = []
    for raw_node_id, group in demand_df.groupby("node_id", sort=True):
        node_id = str(raw_node_id)
        records.append(
            _score_node_dataframe(
                node_id=node_id,
                group=group,
                pivot_node_ids=pivot_map.get(node_id, []),
                reference_date=reference_date,
            )
        )
    return records


def _format_score_report(record: MarketScoreRecord) -> str:
    return (
        f"[{record.node_id}] {record.composite_score:.2f} | "
        f"tier={record.tier} ({record.tier_label}) | "
        f"G={record.growth_score:.2f} C={record.competition_score:.2f} "
        f"S={record.salary_score:.2f} A={record.resilience_score:.2f} "
        f"D={record.confidence_score:.2f} | "
        f"formula={record.formula_version} | is_mock={record.is_mock} | "
        f"source={record.source_url}"
    )


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint for Market Momentum v1.0 scoring."""
    parser = argparse.ArgumentParser(
        description="Compute deterministic Market Momentum v1.0 scores from validated raw data."
    )
    parser.add_argument(
        "--raw-dir",
        type=Path,
        default=DEFAULT_RAW_DIR,
        help="Path to raw datasets directory (default: pipeline/raw).",
    )
    args = parser.parse_args(list(argv) if argv is not None else None)
    try:
        scores = score_raw_directory(raw_dir=args.raw_dir)
    except (ValidationError, ScoringError) as exc:
        print(f"SCORING FAILED:\n{exc}", file=sys.stderr)
        return 1

    for record in scores:
        print(_format_score_report(record))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
