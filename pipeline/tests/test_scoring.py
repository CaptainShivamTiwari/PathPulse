"""Unit and integration tests for PathPulse Market Momentum v1.0 scoring."""

from __future__ import annotations

import json
import math
import shutil
from datetime import date, datetime
from pathlib import Path
from typing import Any

import pytest

from pipeline.scripts.scoring import (
    FORMULA_VERSION,
    MarketScoreRecord,
    ScoringError,
    classify_tier,
    compute_competition_score,
    compute_confidence_score,
    compute_growth_score,
    compute_market_score,
    compute_resilience_score,
    compute_salary_score,
    main,
    normalize_cagr_to_growth_score,
    score_raw_directory,
)
from pipeline.scripts.validate import DEFAULT_RAW_DIR

EXPECTED_DB_COLUMNS = {
    "node_id",
    "formula_version",
    "growth_score",
    "competition_score",
    "salary_score",
    "resilience_score",
    "confidence_score",
    "momentum_score",
    "tier",
    "pivot_node_ids",
    "raw_inputs",
    "computed_at",
    "source_url",
    "collected_at",
    "is_mock",
}


def _score_with_defaults(**overrides: Any) -> MarketScoreRecord:
    base: dict[str, Any] = {
        "node_id": "role_test",
        "growth_score": 70.0,
        "competition_score": 70.0,
        "salary_score": 70.0,
        "resilience_score": 70.0,
        "confidence_score": 70.0,
        "source_url": "https://www.ncs.gov.in/",
        "collected_at": date(2026, 2, 1),
        "is_mock": False,
    }
    base.update(overrides)
    return compute_market_score(**base)


def test_standard_green_orange_red_scenarios() -> None:
    """Standard high, mid, and low factor combinations map to green, orange, and red."""
    green = _score_with_defaults(
        node_id="role_ai_engineer",
        growth_score=85.0,
        competition_score=72.0,
        salary_score=80.0,
        resilience_score=82.0,
        confidence_score=90.0,
    )
    assert green.composite_score == 80.8
    assert green.momentum_score == 80.8
    assert green.tier == "green"
    assert green.tier_label == "High Growth & Resilient"
    assert green.formula_version == FORMULA_VERSION

    orange = _score_with_defaults(
        node_id="role_qa_engineer",
        growth_score=50.0,
        competition_score=55.0,
        salary_score=58.0,
        resilience_score=60.0,
        confidence_score=80.0,
    )
    assert orange.composite_score == 57.35
    assert orange.tier == "orange"
    assert orange.tier_label == "Volatile / Skill-Dependent"

    red = _score_with_defaults(
        node_id="role_legacy_support",
        growth_score=20.0,
        competition_score=25.0,
        salary_score=35.0,
        resilience_score=30.0,
        confidence_score=80.0,
        pivot_node_ids=["role_data_analyst"],
    )
    assert red.composite_score == 31.75
    assert red.tier == "red"
    assert red.tier_label == "Contracting / Pivot Recommended"
    assert red.pivot_node_ids == ["role_data_analyst"]


def test_exact_tier_boundary_and_growth_guardrail() -> None:
    """Verify exact 70.0/55.0 green gate, G<55 guardrail, 45.0 orange, and 44.99 red."""
    green_edge = _score_with_defaults(
        growth_score=55.0,
        competition_score=80.0,
        salary_score=75.0,
        resilience_score=80.0,
        confidence_score=65.0,
    )
    assert green_edge.composite_score == 70.0
    assert green_edge.tier == "green"

    guardrail_orange = _score_with_defaults(
        growth_score=54.9,
        competition_score=85.0,
        salary_score=85.0,
        resilience_score=85.0,
        confidence_score=85.0,
    )
    assert guardrail_orange.composite_score == 75.97
    assert guardrail_orange.tier == "orange"

    orange_edge = _score_with_defaults(
        growth_score=45.0,
        competition_score=45.0,
        salary_score=45.0,
        resilience_score=45.0,
        confidence_score=45.0,
    )
    assert orange_edge.composite_score == 45.0
    assert orange_edge.tier == "orange"

    red_edge = _score_with_defaults(
        growth_score=45.0,
        competition_score=45.0,
        salary_score=45.0,
        resilience_score=45.0,
        confidence_score=44.9,
    )
    assert red_edge.composite_score == 44.99
    assert red_edge.tier == "red"

    assert classify_tier(70.0, 55.0) == ("green", "High Growth & Resilient")
    assert classify_tier(88.0, 54.9) == ("orange", "Volatile / Skill-Dependent")
    assert classify_tier(45.0, 10.0) == ("orange", "Volatile / Skill-Dependent")
    assert classify_tier(44.99, 90.0) == ("red", "Contracting / Pivot Recommended")


def test_cagr_normalization_and_clipping() -> None:
    """3-year CAGR linearly scales [-10%, +25%] -> [0, 100] and clips extremes."""
    assert normalize_cagr_to_growth_score(-0.20) == 0.0
    assert normalize_cagr_to_growth_score(-0.10) == 0.0
    assert normalize_cagr_to_growth_score(0.075) == 50.0
    assert normalize_cagr_to_growth_score(0.25) == 100.0
    assert normalize_cagr_to_growth_score(0.45) == 100.0

    # +25% annual growth over 3 years -> 100.0; -15% annual contraction -> clipped to 0.0
    high_obs = [(2022, 100.0), (2023, 125.0), (2024, 156.25), (2025, 195.3125)]
    high_g, high_meta = compute_growth_score(high_obs)
    assert high_g == 100.0
    assert high_meta["window"] == "2022-2025"

    low_obs = [(2022, 100.0), (2025, 100.0 * (0.85**3))]
    low_g, _ = compute_growth_score(low_obs)
    assert low_g == 0.0

    # Sparse 4-point series falls back to 4th-last observation when end_year - 3 is absent
    sparse_obs = [(2018, 80.0), (2020, 90.0), (2023, 110.0), (2025, 125.0)]
    sparse_g, sparse_meta = compute_growth_score(sparse_obs)
    assert sparse_meta["window"] == "2018-2025"
    assert 0.0 < sparse_g < 100.0


def test_subscore_helpers_and_low_confidence_flag() -> None:
    """Verify competition, salary, resilience, confidence, and schema serialization."""
    c_score, c_meta = compute_competition_score(
        [(2022, 100.0), (2025, 125.0)],
        [(2022, 100.0), (2025, 110.0)],
    )
    assert 50.0 < c_score <= 100.0
    assert c_meta["demand_to_supply_ratio"] > 1.0

    s_score, s_meta = compute_salary_score([(2022, 400_000.0), (2025, 600_000.0)])
    assert 0.0 < s_score <= 100.0
    assert s_meta["latest_salary_inr"] == 600_000.0

    a_score, a_meta = compute_resilience_score(78.5)
    assert a_score == 78.5
    assert a_meta == {"automation_resilience_pct": 78.5}

    d_fresh, _ = compute_confidence_score(
        source_count=3,
        sample_size=6,
        collected_at=date(2026, 2, 1),
        reference_date=date(2026, 2, 1),
    )
    assert d_fresh == 100.0

    d_stale, d_stale_meta = compute_confidence_score(
        source_count=1,
        sample_size=3,
        collected_at=date(2025, 1, 1),
        reference_date=date(2026, 2, 1),
    )
    assert d_stale < 40.0
    assert d_stale_meta["freshness_penalty_pts"] == 30.0

    record = _score_with_defaults(
        confidence_score=d_stale,
        collected_at=datetime(2026, 2, 1, 12, 0),
        raw_inputs={"custom": "value"},
    )
    assert record.explanation_json["low_confidence_warning"] is True
    assert record.explanation_json["weights"]["G"] == 0.30
    assert record.explanation_json["raw_inputs"] == {"custom": "value"}
    assert set(record.to_db_dict().keys()) == EXPECTED_DB_COLUMNS


@pytest.mark.parametrize("bad_score", [math.nan, math.inf, -math.inf, None, -0.01, 100.01, True])
def test_rejects_invalid_or_out_of_range_subscores(bad_score: Any) -> None:
    """NaN, inf, null, booleans, and out-of-range sub-scores must raise ScoringError."""
    with pytest.raises(ScoringError):
        _score_with_defaults(competition_score=bad_score)


@pytest.mark.parametrize(
    "bad_url",
    ["", "   ", "ftp://example.com/data.csv", "not-a-url"],
)
def test_rejects_invalid_provenance_and_bad_series(bad_url: str) -> None:
    """Empty/non-HTTP source_url, invalid dates, non-bool is_mock, and bad series fail."""
    with pytest.raises(ScoringError, match="source_url"):
        _score_with_defaults(source_url=bad_url)

    with pytest.raises(ScoringError, match="node_id"):
        _score_with_defaults(node_id="   ")

    with pytest.raises(ScoringError, match="collected_at"):
        _score_with_defaults(collected_at="2026-02-30")

    with pytest.raises(ScoringError, match="collected_at"):
        _score_with_defaults(collected_at=12345)

    with pytest.raises(ScoringError, match="is_mock"):
        _score_with_defaults(is_mock="false")

    with pytest.raises(ScoringError, match="at least 2"):
        compute_growth_score([(2025, 100.0)])

    with pytest.raises(ScoringError, match="Duplicate year"):
        compute_growth_score([(2024, 100.0), (2024, 110.0)])

    with pytest.raises(ScoringError, match="> 0"):
        compute_growth_score([(2024, 0.0), (2025, 110.0)])

    with pytest.raises(ScoringError, match="integer"):
        compute_growth_score([(True, 100.0), (2025, 110.0)])  # type: ignore[list-item]

    with pytest.raises(ScoringError, match="source_count"):
        compute_confidence_score(0, 5, date(2026, 2, 1))

    with pytest.raises(ScoringError, match="sample_size"):
        compute_confidence_score(3, 0, date(2026, 2, 1))


def test_pydantic_model_direct_validation_guards() -> None:
    """Direct MarketScoreRecord instantiation rejects blank strings, bad URLs, and NaN."""
    with pytest.raises(ValueError):
        MarketScoreRecord(
            node_id="   ",
            growth_score=50.0,
            competition_score=50.0,
            salary_score=50.0,
            resilience_score=50.0,
            confidence_score=50.0,
            momentum_score=50.0,
            tier="orange",
            raw_inputs={},
            source_url="https://www.ncs.gov.in/",
            collected_at=date(2026, 2, 1),
            is_mock=False,
        )

    with pytest.raises(ValueError):
        MarketScoreRecord(
            node_id="role_data_analyst",
            growth_score=math.nan,
            competition_score=50.0,
            salary_score=50.0,
            resilience_score=50.0,
            confidence_score=50.0,
            momentum_score=50.0,
            tier="orange",
            raw_inputs={},
            source_url="ftp://invalid.local",
            collected_at=date(2026, 2, 1),
            is_mock=False,
        )


def test_end_to_end_real_raw_data_and_cli(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """End-to-end scoring on pipeline/raw/ computes verified roles across all tiers."""
    records = score_raw_directory(DEFAULT_RAW_DIR, reference_date=date(2026, 12, 15))
    assert 15 <= len(records) <= 20
    assert all(rec.is_mock is False for rec in records)

    by_id = {rec.node_id: rec for rec in records}
    da = by_id["role_data_analyst"]
    assert da.formula_version == "v1.0"
    assert da.growth_score == 41.39
    assert da.resilience_score == 78.5
    assert da.confidence_score == 85.0
    assert da.composite_score == 51.51
    assert da.tier == "orange"
    assert da.tier_label == "Volatile / Skill-Dependent"
    assert set(da.to_db_dict().keys()) == EXPECTED_DB_COLUMNS

    tiers = {rec.tier for rec in records}
    assert {"green", "orange", "red"}.issubset(tiers)
    for rec in records:
        if rec.tier == "red":
            assert len(rec.pivot_node_ids) >= 1
            assert all(by_id[pid].tier in {"green", "orange"} for pid in rec.pivot_node_ids)

    exit_ok = main(["--raw-dir", str(DEFAULT_RAW_DIR)])
    captured_ok = capsys.readouterr()
    assert exit_ok == 0
    assert "[role_data_analyst]" in captured_ok.out
    assert "formula=v1.0" in captured_ok.out

    # Pivot edges from edges.json populate pivot_node_ids cleanly
    raw_copy = tmp_path / "raw"
    shutil.copytree(DEFAULT_RAW_DIR, raw_copy)
    edges_path = raw_copy / "edges.json"
    edges = json.loads(edges_path.read_text(encoding="utf-8"))
    edges.append(
        {
            "edge_id": "edge_da_pivot_btech",
            "source_node_id": "role_data_analyst",
            "target_node_id": "skill_sql",
            "edge_type": "pivot",
            "weight": 1.0,
            "condition_label": "Pivot",
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": "2026-02-01",
            "is_mock": False,
        }
    )
    edges_path.write_text(json.dumps(edges, indent=2), encoding="utf-8")
    pivot_records = {
        rec.node_id: rec for rec in score_raw_directory(raw_copy, reference_date=date(2026, 12, 15))
    }
    assert pivot_records["role_data_analyst"].pivot_node_ids == ["skill_sql"]

    # Missing raw file causes CLI to exit 1
    (raw_copy / "demand_history.csv").unlink()
    exit_fail = main(["--raw-dir", str(raw_copy)])
    captured_fail = capsys.readouterr()
    assert exit_fail == 1
    assert "SCORING FAILED:" in captured_fail.err
