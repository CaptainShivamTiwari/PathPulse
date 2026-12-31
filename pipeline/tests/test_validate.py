"""Unit tests for Pandera schema, provenance, and integrity validation."""

from __future__ import annotations

import json
import shutil
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import pandas as pd
import pytest

from pipeline.scripts.validate import (
    DEFAULT_RAW_DIR,
    ValidationError,
    main,
    validate_raw_directory,
)


@pytest.fixture()
def raw_copy(tmp_path: Path) -> Path:
    """Copy curated pipeline/raw files into an isolated temporary directory."""
    target = tmp_path / "raw"
    shutil.copytree(DEFAULT_RAW_DIR, target)
    return target


def _mutate_json(path: Path, mutator: Any) -> None:
    payload = json.loads(path.read_text(encoding="utf-8"))
    mutated = mutator(payload)
    path.write_text(json.dumps(mutated, indent=2), encoding="utf-8")


def test_real_raw_datasets_pass_validation(capsys: pytest.CaptureFixture[str]) -> None:
    """The real curated pipeline/raw/ files must pass all Pandera, scale, and provenance checks."""
    summary = validate_raw_directory(DEFAULT_RAW_DIR)
    assert summary.sources_count >= 30
    assert summary.nodes_count >= 60
    assert summary.edges_count >= 120
    assert summary.roi_profiles_count >= 30
    assert summary.demand_rows_count >= 90

    nodes = json.loads((DEFAULT_RAW_DIR / "nodes.json").read_text(encoding="utf-8"))
    edges = json.loads((DEFAULT_RAW_DIR / "edges.json").read_text(encoding="utf-8"))
    rois = json.loads((DEFAULT_RAW_DIR / "roi_profiles.json").read_text(encoding="utf-8"))
    demand_df = pd.read_csv(DEFAULT_RAW_DIR / "demand_history.csv")

    assert all(row["is_mock"] is False for row in nodes)
    assert all(row["is_mock"] is False for row in edges)
    assert all(row["is_mock"] is False for row in rois)
    assert bool((~demand_df["is_mock"].astype(bool)).all())

    role_ids = [row["node_id"] for row in nodes if row["node_type"] == "role"]
    degree_ids = [row["node_id"] for row in nodes if row["node_type"] == "degree"]
    exam_ids = [row["node_id"] for row in nodes if row["node_type"] == "exam"]
    assert len(role_ids) >= 25
    assert len(degree_ids) >= 5
    assert {
        "exam_jee_main",
        "exam_jee_advanced",
        "exam_cuet_ug",
        "exam_state_cets",
        "exam_gate",
        "exam_nimcet",
    }.issubset(set(exam_ids))

    exit_code = main(["--raw-dir", str(DEFAULT_RAW_DIR)])
    captured = capsys.readouterr()
    assert exit_code == 0
    assert "VALIDATION PASSED:" in captured.out


def test_rejects_empty_source_url_in_nodes(raw_copy: Path) -> None:
    """Empty source_url on a node violates Rule 1.1 and must be rejected."""
    _mutate_json(
        raw_copy / "nodes.json",
        lambda rows: [{**rows[0], "source_url": "   "}, *rows[1:]],
    )
    with pytest.raises(ValidationError, match="nodes.json"):
        validate_raw_directory(raw_copy)


def test_rejects_unregistered_source_url(raw_copy: Path) -> None:
    """A source_url missing from sources_manifest.json must fail validation."""
    _mutate_json(
        raw_copy / "nodes.json",
        lambda rows: [{**rows[0], "source_url": "https://example.org/unregistered"}, *rows[1:]],
    )
    with pytest.raises(ValidationError, match="nodes.json"):
        validate_raw_directory(raw_copy)


@pytest.mark.parametrize(
    "bad_date",
    ["not-a-date", "2026-02-30", (date.today() + timedelta(days=5)).isoformat()],
)
def test_rejects_invalid_or_future_collected_at(raw_copy: Path, bad_date: str) -> None:
    """Invalid ISO dates or future collected_at dates must fail validation."""
    _mutate_json(
        raw_copy / "edges.json",
        lambda rows: [{**rows[0], "collected_at": bad_date}, *rows[1:]],
    )
    with pytest.raises(ValidationError, match="edges.json"):
        validate_raw_directory(raw_copy)


def test_rejects_invalid_mode_and_node_type(raw_copy: Path) -> None:
    """Invalid audience mode or node_type must fail Pandera domain checks."""
    _mutate_json(
        raw_copy / "nodes.json",
        lambda rows: [{**rows[0], "mode": "high_school"}, *rows[1:]],
    )
    with pytest.raises(ValidationError, match="nodes.json"):
        validate_raw_directory(raw_copy)

    shutil.copyfile(DEFAULT_RAW_DIR / "nodes.json", raw_copy / "nodes.json")
    _mutate_json(
        raw_copy / "nodes.json",
        lambda rows: [{**rows[0], "node_type": "certificate"}, *rows[1:]],
    )
    with pytest.raises(ValidationError, match="nodes.json"):
        validate_raw_directory(raw_copy)


def test_rejects_broken_edge_foreign_keys_and_invalid_edge_type(raw_copy: Path) -> None:
    """Dangling edge node IDs, self-loops, and invalid edge_type must fail."""
    _mutate_json(
        raw_copy / "edges.json",
        lambda rows: [{**rows[0], "target_node_id": "node_does_not_exist"}, *rows[1:]],
    )
    with pytest.raises(ValidationError, match="edges.json"):
        validate_raw_directory(raw_copy)

    shutil.copyfile(DEFAULT_RAW_DIR / "edges.json", raw_copy / "edges.json")
    _mutate_json(
        raw_copy / "edges.json",
        lambda rows: [{**rows[0], "target_node_id": rows[0]["source_node_id"]}, *rows[1:]],
    )
    with pytest.raises(ValidationError, match="edges.json"):
        validate_raw_directory(raw_copy)

    shutil.copyfile(DEFAULT_RAW_DIR / "edges.json", raw_copy / "edges.json")
    _mutate_json(
        raw_copy / "edges.json",
        lambda rows: [{**rows[0], "edge_type": "leads_to"}, *rows[1:]],
    )
    with pytest.raises(ValidationError, match="edges.json"):
        validate_raw_directory(raw_copy)


def test_rejects_negative_and_reversed_roi_ranges(raw_copy: Path) -> None:
    """Negative INR values or reversed min/max tuition and salary bands must fail."""
    _mutate_json(
        raw_copy / "roi_profiles.json",
        lambda rows: [{**rows[0], "entry_salary_p25_inr": -50000}, *rows[1:]],
    )
    with pytest.raises(ValidationError, match="roi_profiles.json"):
        validate_raw_directory(raw_copy)

    shutil.copyfile(DEFAULT_RAW_DIR / "roi_profiles.json", raw_copy / "roi_profiles.json")
    _mutate_json(
        raw_copy / "roi_profiles.json",
        lambda rows: [{**rows[0], "tuition_min_inr": 500000, "tuition_max_inr": 100000}, *rows[1:]],
    )
    with pytest.raises(ValidationError, match="roi_profiles.json"):
        validate_raw_directory(raw_copy)

    shutil.copyfile(DEFAULT_RAW_DIR / "roi_profiles.json", raw_copy / "roi_profiles.json")
    _mutate_json(
        raw_copy / "roi_profiles.json",
        lambda rows: [
            {**rows[0], "entry_salary_p25_inr": 600000, "entry_salary_median_inr": 500000},
            *rows[1:],
        ],
    )
    with pytest.raises(ValidationError, match="roi_profiles.json"):
        validate_raw_directory(raw_copy)


def test_rejects_future_historical_year_and_invalid_csv_values(raw_copy: Path) -> None:
    """Future period_year or empty source_url in demand_history.csv must fail."""
    csv_path = raw_copy / "demand_history.csv"
    df = pd.read_csv(csv_path)
    df.loc[0, "period_year"] = date.today().year + 1
    df.to_csv(csv_path, index=False)

    with pytest.raises(ValidationError, match="demand_history.csv"):
        validate_raw_directory(raw_copy)

    shutil.copyfile(DEFAULT_RAW_DIR / "demand_history.csv", csv_path)
    df_bad_url = pd.read_csv(csv_path)
    df_bad_url.loc[0, "source_url"] = ""
    df_bad_url.to_csv(csv_path, index=False)

    with pytest.raises(ValidationError, match="demand_history.csv"):
        validate_raw_directory(raw_copy)


def test_rejects_non_boolean_is_mock(raw_copy: Path) -> None:
    """Stringified or null is_mock values must be rejected."""
    _mutate_json(
        raw_copy / "nodes.json",
        lambda rows: [{**rows[0], "is_mock": "false"}, *rows[1:]],
    )
    with pytest.raises(ValidationError, match="nodes.json"):
        validate_raw_directory(raw_copy)


def test_cli_returns_nonzero_on_failure(
    raw_copy: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """CLI entrypoint must exit non-zero and print details to stderr on failure."""
    (raw_copy / "nodes.json").unlink()
    exit_code = main(["--raw-dir", str(raw_copy)])
    captured = capsys.readouterr()
    assert exit_code == 1
    assert "VALIDATION FAILED:" in captured.err
