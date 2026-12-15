"""Pandera schema and provenance validation for PathPulse raw datasets."""

from __future__ import annotations

import argparse
import json
import math
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import pandas as pd
import pandera.pandas as pa

VALID_MODES: frozenset[str] = frozenset({"student", "graduate"})
VALID_NODE_TYPES: frozenset[str] = frozenset(
    {"stage", "exam", "degree", "specialization", "role", "skill", "tool", "project"}
)
VALID_EDGE_TYPES: frozenset[str] = frozenset({"pathway", "requires", "builds_to", "pivot"})
VALID_ROI_TIERS: frozenset[str] = frozenset({"govt", "private", "self_paced"})
DEFAULT_RAW_DIR = Path(__file__).resolve().parents[1] / "raw"


class ValidationError(Exception):
    """Raised when a raw dataset fails schema, provenance, or integrity validation."""


@dataclass(frozen=True)
class ValidationSummary:
    """Summary counts produced by a successful raw dataset validation run."""

    sources_count: int
    nodes_count: int
    edges_count: int
    roi_profiles_count: int
    demand_rows_count: int


def _is_non_empty_str(value: object) -> bool:
    return isinstance(value, str) and len(value.strip()) > 0


def _is_valid_http_url(value: object) -> bool:
    if not _is_non_empty_str(value):
        return False
    assert isinstance(value, str)
    parsed = urlparse(value.strip())
    return parsed.scheme in {"http", "https"} and bool(parsed.netloc)


def _is_valid_iso_date(value: object, max_date: date) -> bool:
    if not _is_non_empty_str(value):
        return False
    assert isinstance(value, str)
    try:
        parsed = date.fromisoformat(value.strip())
    except ValueError:
        return False
    return parsed <= max_date


def _is_real_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_real_number(value: object) -> bool:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    return math.isfinite(float(value))


def _check_non_empty_str(name: str = "non_empty_str") -> pa.Check:
    return pa.Check(
        lambda series: series.map(_is_non_empty_str).all(),
        name=name,
        error=f"Expected non-empty string values for {name}.",
    )


def _check_valid_url(registered_urls: set[str] | None = None) -> list[pa.Check]:
    checks = [
        pa.Check(
            lambda series: series.map(_is_valid_http_url).all(),
            name="valid_http_url",
            error="source_url must be a non-empty http:// or https:// URL.",
        )
    ]
    if registered_urls is not None:
        checks.append(
            pa.Check(
                lambda series: series.isin(registered_urls).all(),
                name="registered_source_url",
                error="source_url must be registered in sources_manifest.json.",
            )
        )
    return checks


def _check_iso_date(max_date: date, field_name: str) -> pa.Check:
    return pa.Check(
        lambda series: series.map(lambda val: _is_valid_iso_date(val, max_date)).all(),
        name=f"valid_iso_date_{field_name}",
        error=f"{field_name} must be a valid YYYY-MM-DD date on or before {max_date.isoformat()}.",
    )


def _check_real_bool(field_name: str) -> pa.Check:
    return pa.Check(
        lambda series: series.map(lambda val: isinstance(val, bool)).all(),
        name=f"strict_bool_{field_name}",
        error=f"{field_name} must be a strict boolean.",
    )


def _require_columns(df: pd.DataFrame, required: Sequence[str], dataset_name: str) -> None:
    missing = [col for col in required if col not in df.columns]
    if missing:
        raise ValidationError(f"{dataset_name} is missing required columns: {missing}")


def _load_json_records(path: Path, dataset_name: str) -> list[dict[str, Any]]:
    if not path.exists():
        raise ValidationError(f"Missing required dataset file: {path}")
    try:
        payload: Any = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ValidationError(f"{dataset_name} contains invalid JSON: {exc}") from exc
    if not isinstance(payload, list) or len(payload) == 0:
        raise ValidationError(f"{dataset_name} must be a non-empty JSON array.")
    if not all(isinstance(item, dict) for item in payload):
        raise ValidationError(f"{dataset_name} entries must all be JSON objects.")
    return payload


def _run_pandera_schema(
    df: pd.DataFrame,
    schema: pa.DataFrameSchema,
    dataset_name: str,
) -> pd.DataFrame:
    try:
        return schema.validate(df, lazy=True)
    except (pa.errors.SchemaError, pa.errors.SchemaErrors) as exc:
        raise ValidationError(f"{dataset_name} failed Pandera validation:\n{exc}") from exc


def validate_manifest(path: Path, reference_date: date | None = None) -> tuple[set[str], int]:
    """Validate sources_manifest.json and return registered source URLs and count."""
    max_date = reference_date or date.today()
    if not path.exists():
        raise ValidationError(f"Missing required manifest file: {path}")
    try:
        payload: Any = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ValidationError(f"sources_manifest.json contains invalid JSON: {exc}") from exc
    if not isinstance(payload, dict):
        raise ValidationError("sources_manifest.json must be a JSON object.")
    if not _is_non_empty_str(payload.get("manifest_version")):
        raise ValidationError("sources_manifest.json must define a non-empty manifest_version.")
    sources = payload.get("sources")
    if not isinstance(sources, list) or len(sources) == 0:
        raise ValidationError("sources_manifest.json 'sources' must be a non-empty list.")
    if not all(isinstance(item, dict) for item in sources):
        raise ValidationError("sources_manifest.json entries must all be JSON objects.")

    df = pd.DataFrame(sources)
    required = ("source_id", "title", "source_url", "collected_at", "license_or_type", "notes")
    _require_columns(df, required, "sources_manifest.json")

    schema = pa.DataFrameSchema(
        columns={
            "source_id": pa.Column(
                str, checks=_check_non_empty_str("source_id"), unique=True, nullable=False
            ),
            "title": pa.Column(str, checks=_check_non_empty_str("title"), nullable=False),
            "source_url": pa.Column(str, checks=_check_valid_url(), unique=True, nullable=False),
            "collected_at": pa.Column(
                str, checks=_check_iso_date(max_date, "collected_at"), nullable=False
            ),
            "license_or_type": pa.Column(
                str, checks=_check_non_empty_str("license_or_type"), nullable=False
            ),
            "notes": pa.Column(str, checks=_check_non_empty_str("notes"), nullable=False),
        },
        strict=False,
    )
    validated = _run_pandera_schema(df, schema, "sources_manifest.json")
    return set(validated["source_url"].astype(str)), len(validated)


def validate_nodes(
    path: Path,
    registered_urls: set[str],
    reference_date: date | None = None,
) -> tuple[set[str], int]:
    """Validate nodes.json against schema and manifest URLs, returning valid node_ids."""
    max_date = reference_date or date.today()
    records = _load_json_records(path, "nodes.json")
    df = pd.DataFrame(records)
    required = (
        "node_id",
        "slug",
        "title",
        "mode",
        "node_type",
        "summary",
        "metadata",
        "last_verified",
        "source_url",
        "collected_at",
        "is_mock",
    )
    _require_columns(df, required, "nodes.json")

    schema = pa.DataFrameSchema(
        columns={
            "node_id": pa.Column(
                str, checks=_check_non_empty_str("node_id"), unique=True, nullable=False
            ),
            "slug": pa.Column(
                str, checks=_check_non_empty_str("slug"), unique=True, nullable=False
            ),
            "title": pa.Column(str, checks=_check_non_empty_str("title"), nullable=False),
            "mode": pa.Column(str, checks=pa.Check.isin(sorted(VALID_MODES)), nullable=False),
            "node_type": pa.Column(
                str, checks=pa.Check.isin(sorted(VALID_NODE_TYPES)), nullable=False
            ),
            "summary": pa.Column(str, checks=_check_non_empty_str("summary"), nullable=False),
            "metadata": pa.Column(
                object,
                checks=pa.Check(
                    lambda s: s.map(lambda v: isinstance(v, dict)).all(),
                    name="metadata_dict",
                    error="metadata must be a JSON object.",
                ),
                nullable=False,
            ),
            "last_verified": pa.Column(
                str, checks=_check_iso_date(max_date, "last_verified"), nullable=False
            ),
            "source_url": pa.Column(str, checks=_check_valid_url(registered_urls), nullable=False),
            "collected_at": pa.Column(
                str, checks=_check_iso_date(max_date, "collected_at"), nullable=False
            ),
            "is_mock": pa.Column(bool, checks=_check_real_bool("is_mock"), nullable=False),
        },
        strict=False,
    )
    validated = _run_pandera_schema(df, schema, "nodes.json")
    return set(validated["node_id"].astype(str)), len(validated)


def validate_edges(
    path: Path,
    valid_node_ids: set[str],
    registered_urls: set[str],
    reference_date: date | None = None,
) -> int:
    """Validate edges.json schema, provenance, and node foreign keys."""
    max_date = reference_date or date.today()
    records = _load_json_records(path, "edges.json")
    df = pd.DataFrame(records)
    required = (
        "edge_id",
        "source_node_id",
        "target_node_id",
        "edge_type",
        "weight",
        "condition_label",
        "source_url",
        "collected_at",
        "is_mock",
    )
    _require_columns(df, required, "edges.json")

    schema = pa.DataFrameSchema(
        columns={
            "edge_id": pa.Column(
                str, checks=_check_non_empty_str("edge_id"), unique=True, nullable=False
            ),
            "source_node_id": pa.Column(
                str,
                checks=[_check_non_empty_str("source_node_id"), pa.Check.isin(valid_node_ids)],
                nullable=False,
            ),
            "target_node_id": pa.Column(
                str,
                checks=[_check_non_empty_str("target_node_id"), pa.Check.isin(valid_node_ids)],
                nullable=False,
            ),
            "edge_type": pa.Column(
                str, checks=pa.Check.isin(sorted(VALID_EDGE_TYPES)), nullable=False
            ),
            "weight": pa.Column(
                None,
                checks=pa.Check(
                    lambda s: s.map(lambda v: _is_real_number(v) and float(v) > 0.0).all(),
                    name="positive_weight",
                    error="weight must be a positive number.",
                ),
                nullable=False,
            ),
            "condition_label": pa.Column(
                str,
                checks=pa.Check(
                    lambda s: s.map(
                        lambda v: v is None or bool(pd.isna(v)) or _is_non_empty_str(v)
                    ).all(),
                    name="optional_condition_label",
                    error="condition_label must be null or a non-empty string.",
                ),
                nullable=True,
            ),
            "source_url": pa.Column(str, checks=_check_valid_url(registered_urls), nullable=False),
            "collected_at": pa.Column(
                str, checks=_check_iso_date(max_date, "collected_at"), nullable=False
            ),
            "is_mock": pa.Column(bool, checks=_check_real_bool("is_mock"), nullable=False),
        },
        checks=[
            pa.Check(
                lambda frame: bool((frame["source_node_id"] != frame["target_node_id"]).all()),
                name="no_self_loops",
                error="Edges cannot have source_node_id == target_node_id.",
            ),
            pa.Check(
                lambda frame: bool(
                    ~frame.duplicated(
                        subset=["source_node_id", "target_node_id", "edge_type"]
                    ).any()
                ),
                name="unique_edge_triplet",
                error="Duplicate (source_node_id, target_node_id, edge_type) edge found.",
            ),
        ],
        strict=False,
    )
    validated = _run_pandera_schema(df, schema, "edges.json")
    return len(validated)


def validate_roi_profiles(
    path: Path,
    valid_node_ids: set[str],
    registered_urls: set[str],
    reference_date: date | None = None,
) -> int:
    """Validate roi_profiles.json tuition/salary bounds, tiers, and node FKs."""
    max_date = reference_date or date.today()
    records = _load_json_records(path, "roi_profiles.json")
    df = pd.DataFrame(records)
    required = (
        "node_id",
        "tier_key",
        "tier_label",
        "tuition_min_inr",
        "tuition_max_inr",
        "duration_months",
        "entry_salary_p25_inr",
        "entry_salary_median_inr",
        "entry_salary_p75_inr",
        "hub_cities",
        "source_url",
        "collected_at",
        "is_mock",
    )
    _require_columns(df, required, "roi_profiles.json")

    def _non_negative_int(name: str) -> pa.Check:
        return pa.Check(
            lambda s: s.map(lambda v: _is_real_int(v) and int(v) >= 0).all(),
            name=f"non_negative_int_{name}",
            error=f"{name} must be an integer >= 0.",
        )

    schema = pa.DataFrameSchema(
        columns={
            "node_id": pa.Column(
                str,
                checks=[_check_non_empty_str("node_id"), pa.Check.isin(valid_node_ids)],
                nullable=False,
            ),
            "tier_key": pa.Column(
                str, checks=pa.Check.isin(sorted(VALID_ROI_TIERS)), nullable=False
            ),
            "tier_label": pa.Column(str, checks=_check_non_empty_str("tier_label"), nullable=False),
            "tuition_min_inr": pa.Column(
                int, checks=_non_negative_int("tuition_min_inr"), nullable=False
            ),
            "tuition_max_inr": pa.Column(
                int, checks=_non_negative_int("tuition_max_inr"), nullable=False
            ),
            "duration_months": pa.Column(
                int,
                checks=pa.Check(
                    lambda s: s.map(lambda v: _is_real_int(v) and int(v) > 0).all(),
                    name="positive_duration_months",
                    error="duration_months must be an integer > 0.",
                ),
                nullable=False,
            ),
            "entry_salary_p25_inr": pa.Column(
                int, checks=_non_negative_int("entry_salary_p25_inr"), nullable=False
            ),
            "entry_salary_median_inr": pa.Column(
                int, checks=_non_negative_int("entry_salary_median_inr"), nullable=False
            ),
            "entry_salary_p75_inr": pa.Column(
                int, checks=_non_negative_int("entry_salary_p75_inr"), nullable=False
            ),
            "hub_cities": pa.Column(
                object,
                checks=pa.Check(
                    lambda s: s.map(
                        lambda v: isinstance(v, list) and all(_is_non_empty_str(c) for c in v)
                    ).all(),
                    name="valid_hub_cities",
                    error="hub_cities must be a list of non-empty strings.",
                ),
                nullable=False,
            ),
            "source_url": pa.Column(str, checks=_check_valid_url(registered_urls), nullable=False),
            "collected_at": pa.Column(
                str, checks=_check_iso_date(max_date, "collected_at"), nullable=False
            ),
            "is_mock": pa.Column(bool, checks=_check_real_bool("is_mock"), nullable=False),
        },
        checks=[
            pa.Check(
                lambda frame: bool((frame["tuition_max_inr"] >= frame["tuition_min_inr"]).all()),
                name="tuition_range_order",
                error="tuition_max_inr must be >= tuition_min_inr.",
            ),
            pa.Check(
                lambda frame: bool(
                    (frame["entry_salary_median_inr"] >= frame["entry_salary_p25_inr"]).all()
                    and (frame["entry_salary_p75_inr"] >= frame["entry_salary_median_inr"]).all()
                ),
                name="salary_band_order",
                error="Salary quantiles must satisfy p25 <= median <= p75.",
            ),
            pa.Check(
                lambda frame: bool(~frame.duplicated(subset=["node_id", "tier_key"]).any()),
                name="unique_roi_node_tier",
                error="Duplicate (node_id, tier_key) in roi_profiles.json.",
            ),
        ],
        strict=False,
    )
    validated = _run_pandera_schema(df, schema, "roi_profiles.json")
    return len(validated)


def validate_demand_history(
    path: Path,
    valid_node_ids: set[str],
    registered_urls: set[str],
    reference_date: date | None = None,
) -> int:
    """Validate demand_history.csv historical series, bounds, and provenance."""
    max_date = reference_date or date.today()
    if not path.exists():
        raise ValidationError(f"Missing required dataset file: {path}")
    try:
        df = pd.read_csv(path, keep_default_na=True)
    except Exception as exc:
        raise ValidationError(f"demand_history.csv could not be parsed as CSV: {exc}") from exc
    if df.empty:
        raise ValidationError("demand_history.csv must not be empty.")

    required = (
        "node_id",
        "period_year",
        "demand_index",
        "unit",
        "median_salary_inr",
        "supply_volume_index",
        "automation_resilience_pct",
        "source_count",
        "source_url",
        "collected_at",
        "is_mock",
    )
    _require_columns(df, required, "demand_history.csv")

    schema = pa.DataFrameSchema(
        columns={
            "node_id": pa.Column(
                str,
                checks=[_check_non_empty_str("node_id"), pa.Check.isin(valid_node_ids)],
                nullable=False,
            ),
            "period_year": pa.Column(
                int,
                checks=pa.Check.between(2010, max_date.year),
                nullable=False,
            ),
            "demand_index": pa.Column(
                None,
                checks=pa.Check(
                    lambda s: s.map(lambda v: _is_real_number(v) and float(v) >= 0.0).all(),
                    name="non_negative_demand_index",
                    error="demand_index must be a finite number >= 0.",
                ),
                nullable=False,
            ),
            "unit": pa.Column(str, checks=_check_non_empty_str("unit"), nullable=False),
            "median_salary_inr": pa.Column(
                None,
                checks=pa.Check(
                    lambda s: s.map(lambda v: _is_real_number(v) and float(v) >= 0.0).all(),
                    name="non_negative_median_salary",
                    error="median_salary_inr must be a number >= 0.",
                ),
                nullable=False,
            ),
            "supply_volume_index": pa.Column(
                None,
                checks=pa.Check(
                    lambda s: s.map(lambda v: _is_real_number(v) and float(v) >= 0.0).all(),
                    name="non_negative_supply_volume",
                    error="supply_volume_index must be a number >= 0.",
                ),
                nullable=False,
            ),
            "automation_resilience_pct": pa.Column(
                None,
                checks=pa.Check(
                    lambda s: s.map(
                        lambda v: _is_real_number(v) and 0.0 <= float(v) <= 100.0
                    ).all(),
                    name="resilience_pct_bounds",
                    error="automation_resilience_pct must be between 0 and 100.",
                ),
                nullable=False,
            ),
            "source_count": pa.Column(
                int,
                checks=pa.Check.ge(1),
                nullable=False,
            ),
            "source_url": pa.Column(str, checks=_check_valid_url(registered_urls), nullable=False),
            "collected_at": pa.Column(
                str, checks=_check_iso_date(max_date, "collected_at"), nullable=False
            ),
            "is_mock": pa.Column(bool, checks=_check_real_bool("is_mock"), nullable=False),
        },
        checks=[
            pa.Check(
                lambda frame: bool(~frame.duplicated(subset=["node_id", "period_year"]).any()),
                name="unique_node_year",
                error="Duplicate (node_id, period_year) row in demand_history.csv.",
            ),
        ],
        strict=False,
    )
    validated = _run_pandera_schema(df, schema, "demand_history.csv")
    return len(validated)


def validate_raw_directory(
    raw_dir: Path = DEFAULT_RAW_DIR,
    reference_date: date | None = None,
) -> ValidationSummary:
    """Validate all raw seed datasets in raw_dir and return record counts."""
    registered_urls, sources_count = validate_manifest(
        raw_dir / "sources_manifest.json",
        reference_date=reference_date,
    )
    valid_node_ids, nodes_count = validate_nodes(
        raw_dir / "nodes.json",
        registered_urls=registered_urls,
        reference_date=reference_date,
    )
    edges_count = validate_edges(
        raw_dir / "edges.json",
        valid_node_ids=valid_node_ids,
        registered_urls=registered_urls,
        reference_date=reference_date,
    )
    roi_count = validate_roi_profiles(
        raw_dir / "roi_profiles.json",
        valid_node_ids=valid_node_ids,
        registered_urls=registered_urls,
        reference_date=reference_date,
    )
    demand_count = validate_demand_history(
        raw_dir / "demand_history.csv",
        valid_node_ids=valid_node_ids,
        registered_urls=registered_urls,
        reference_date=reference_date,
    )
    return ValidationSummary(
        sources_count=sources_count,
        nodes_count=nodes_count,
        edges_count=edges_count,
        roi_profiles_count=roi_count,
        demand_rows_count=demand_count,
    )


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint for validating PathPulse raw datasets."""
    parser = argparse.ArgumentParser(
        description="Validate PathPulse raw datasets with Pandera and provenance checks."
    )
    parser.add_argument(
        "--raw-dir",
        type=Path,
        default=DEFAULT_RAW_DIR,
        help="Path to raw datasets directory (default: pipeline/raw).",
    )
    args = parser.parse_args(list(argv) if argv is not None else None)
    try:
        summary = validate_raw_directory(raw_dir=args.raw_dir)
    except ValidationError as exc:
        print(f"VALIDATION FAILED:\n{exc}", file=sys.stderr)
        return 1

    print(
        "VALIDATION PASSED: "
        f"sources={summary.sources_count}, "
        f"nodes={summary.nodes_count}, "
        f"edges={summary.edges_count}, "
        f"roi_profiles={summary.roi_profiles_count}, "
        f"demand_rows={summary.demand_rows_count}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
