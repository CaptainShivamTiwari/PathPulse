"""Offline unit and FastAPI integration tests for `/api/v1` endpoints."""

from __future__ import annotations

import json
from collections.abc import Iterator, Mapping
from datetime import UTC, date, datetime
from decimal import Decimal
from difflib import SequenceMatcher
from typing import Any
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app.core.db import get_db
from app.core.rate_limit import flags_rate_limiter
from app.main import app


class FakeMappingsResult:
    """Minimal stand-in for SQLAlchemy `MappingResult`."""

    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self._rows = rows

    def all(self) -> list[dict[str, Any]]:
        return list(self._rows)

    def first(self) -> dict[str, Any] | None:
        return self._rows[0] if self._rows else None

    def one(self) -> dict[str, Any]:
        assert len(self._rows) == 1
        return self._rows[0]


class FakeExecuteResult:
    """Minimal stand-in for SQLAlchemy `CursorResult`."""

    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self._rows = rows

    def mappings(self) -> FakeMappingsResult:
        return FakeMappingsResult(self._rows)

    def first(self) -> tuple[Any, ...] | None:
        if not self._rows:
            return None
        return tuple(self._rows[0].values())


class FakeConnection:
    """In-memory query dispatcher simulating PostgreSQL rows for offline tests."""

    def __init__(
        self,
        *,
        nodes: list[dict[str, Any]] | None = None,
        edges: list[dict[str, Any]] | None = None,
        market_scores: list[dict[str, Any]] | None = None,
        roi_profiles: list[dict[str, Any]] | None = None,
        demand_timeseries: list[dict[str, Any]] | None = None,
    ) -> None:
        self.nodes = {row["node_id"]: row for row in (nodes or [])}
        self.edges = list(edges or [])
        self.market_scores = list(market_scores or [])
        self.roi_profiles = list(roi_profiles or [])
        self.demand_timeseries = list(demand_timeseries or [])
        self.inserted_flags: list[dict[str, Any]] = []
        self.search_params_history: list[dict[str, Any]] = []
        self.committed = False

    def _latest_score(self, node_id: str) -> dict[str, Any] | None:
        matching = [row for row in self.market_scores if row["node_id"] == node_id]
        if not matching:
            return None
        return max(matching, key=lambda row: row["computed_at"])

    def execute(self, statement: Any, params: Mapping[str, Any] | None = None) -> FakeExecuteResult:
        sql = str(statement)
        bound = dict(params or {})

        if "INSERT INTO content_flags" in sql:
            flag_row = {
                "flag_id": len(self.inserted_flags) + 1,
                "node_id": bound["node_id"],
                "reason": bound["reason"],
                "details": bound["details"],
                "suggested_source_url": bound["suggested_source_url"],
                "reporter_ip_hash": bound["reporter_ip_hash"],
                "status": "open",
                "created_at": datetime(2026, 2, 10, 10, 15, tzinfo=UTC),
            }
            self.inserted_flags.append(flag_row)
            return FakeExecuteResult([flag_row])

        if "SELECT 1\n    FROM nodes" in sql:
            exists = bound["node_id"] in self.nodes
            return FakeExecuteResult([{"ok": 1}] if exists else [])

        if "FROM nodes AS n" in sql and "WHERE n.mode = :mode" in sql:
            mode = bound["mode"]
            rows: list[dict[str, Any]] = []
            for node in sorted(self.nodes.values(), key=lambda item: item["node_id"]):
                if node["mode"] != mode:
                    continue
                score = self._latest_score(node["node_id"])
                rows.append(
                    {
                        **node,
                        "momentum_score": score["momentum_score"] if score else None,
                        "tier": score["tier"] if score else None,
                        "formula_version": score["formula_version"] if score else None,
                        "confidence_score": score["confidence_score"] if score else None,
                        "score_is_mock": score["is_mock"] if score else None,
                    }
                )
            return FakeExecuteResult(rows)

        if "FROM edges AS e" in sql and "WHERE src.mode = :mode AND tgt.mode = :mode" in sql:
            mode = bound["mode"]
            rows = [
                edge
                for edge in sorted(self.edges, key=lambda item: item["edge_id"])
                if self.nodes.get(edge["source_node_id"], {}).get("mode") == mode
                and self.nodes.get(edge["target_node_id"], {}).get("mode") == mode
            ]
            return FakeExecuteResult(rows)

        if "FROM nodes\n    WHERE node_id = :node_id" in sql:
            node = self.nodes.get(bound["node_id"])
            return FakeExecuteResult([node] if node is not None else [])

        if "FROM market_scores\n    WHERE node_id = :node_id" in sql:
            score = self._latest_score(bound["node_id"])
            return FakeExecuteResult([score] if score is not None else [])

        if "FROM roi_profiles\n    WHERE node_id = :node_id AND tier_key = :tier_key" in sql:
            rows = [
                row
                for row in self.roi_profiles
                if row["node_id"] == bound["node_id"] and row["tier_key"] == bound["tier_key"]
            ]
            return FakeExecuteResult(rows[:1])

        if "FROM roi_profiles\n    WHERE node_id = :node_id" in sql:
            rows = [
                row
                for row in sorted(self.roi_profiles, key=lambda item: item["tier_key"])
                if row["node_id"] == bound["node_id"]
            ]
            return FakeExecuteResult(rows)

        if "e.edge_type = 'pivot'" in sql:
            node_id = bound["node_id"]
            rows = []
            for edge in self.edges:
                if edge["source_node_id"] == node_id and edge["edge_type"] == "pivot":
                    target = self.nodes[edge["target_node_id"]]
                    score = self._latest_score(target["node_id"])
                    rows.append(
                        {
                            "node_id": target["node_id"],
                            "slug": target["slug"],
                            "title": target["title"],
                            "mode": target["mode"],
                            "node_type": target["node_type"],
                            "condition_label": edge["condition_label"],
                            "tier": score["tier"] if score else None,
                            "momentum_score": score["momentum_score"] if score else None,
                        }
                    )
            return FakeExecuteResult(rows)

        if "WHERE n.node_id = ANY(:node_ids)" in sql:
            requested = set(bound["node_ids"])
            rows = []
            for node_id in sorted(requested):
                target = self.nodes.get(node_id)
                if target is None:
                    continue
                score = self._latest_score(node_id)
                rows.append(
                    {
                        "node_id": target["node_id"],
                        "slug": target["slug"],
                        "title": target["title"],
                        "mode": target["mode"],
                        "node_type": target["node_type"],
                        "tier": score["tier"] if score else None,
                        "momentum_score": score["momentum_score"] if score else None,
                    }
                )
            return FakeExecuteResult(rows)

        if "e.edge_type = 'requires'" in sql and "n.node_type IN ('skill', 'tool')" in sql:
            target_role_id = bound["target_role_id"]
            matched: list[tuple[Decimal, str, dict[str, Any]]] = []
            for edge in self.edges:
                if edge["source_node_id"] == target_role_id and edge["edge_type"] == "requires":
                    target = self.nodes.get(edge["target_node_id"])
                    if target is not None and target["node_type"] in {"skill", "tool"}:
                        matched.append(
                            (
                                Decimal(str(edge["weight"])),
                                str(target["node_id"]),
                                {
                                    "node_id": target["node_id"],
                                    "node_type": target["node_type"],
                                    "metadata": target["metadata"],
                                    "is_mock": target["is_mock"],
                                    "edge_is_mock": edge["is_mock"],
                                },
                            )
                        )
            matched.sort(key=lambda item: (-item[0], item[1]))
            return FakeExecuteResult([item[2] for item in matched])

        if "e.edge_type IN ('builds_to', 'requires')" in sql and "n.node_type = 'project'" in sql:
            target_role_id = bound["target_role_id"]
            matched_projects: list[tuple[Decimal, str, dict[str, Any]]] = []
            for edge in self.edges:
                if edge["source_node_id"] == target_role_id and edge["edge_type"] in {
                    "builds_to",
                    "requires",
                }:
                    target = self.nodes.get(edge["target_node_id"])
                    if target is not None and target["node_type"] == "project":
                        matched_projects.append(
                            (
                                Decimal(str(edge["weight"])),
                                str(target["node_id"]),
                                {
                                    "node_id": target["node_id"],
                                    "is_mock": target["is_mock"],
                                    "edge_is_mock": edge["is_mock"],
                                },
                            )
                        )
            matched_projects.sort(key=lambda item: (-item[0], item[1]))
            return FakeExecuteResult([item[2] for item in matched_projects])

        if "n.node_type = 'project'" in sql:
            node_id = bound["node_id"]
            rows = []
            for edge in self.edges:
                if edge["source_node_id"] == node_id:
                    target = self.nodes.get(edge["target_node_id"])
                    if target is not None and target["node_type"] == "project":
                        rows.append(
                            {
                                "node_id": target["node_id"],
                                "title": target["title"],
                                "summary": target["summary"],
                                "source_url": target["source_url"],
                            }
                        )
            return FakeExecuteResult(rows)

        if "FROM demand_timeseries\n    WHERE node_id = :node_id" in sql:
            rows = [
                row
                for row in sorted(
                    self.demand_timeseries,
                    key=lambda item: (item["period_year"], item["is_forecast"]),
                )
                if row["node_id"] == bound["node_id"]
            ]
            return FakeExecuteResult(rows)

        if "similarity(n.title, CAST(:query AS TEXT))" in sql:
            self.search_params_history.append(bound)
            raw_query = str(bound["query"]).casefold()
            mode_filter = bound["mode"]
            tier_filter = bound["tier"]
            limit = int(bound["limit"])
            candidates: list[tuple[float, str, str, dict[str, Any]]] = []

            for node in self.nodes.values():
                if mode_filter is not None and node["mode"] != mode_filter:
                    continue
                score = self._latest_score(node["node_id"])
                tier_val = score["tier"] if score else None
                if tier_filter is not None and tier_val != tier_filter:
                    continue

                title_cf = str(node["title"]).casefold()
                summary_cf = str(node["summary"]).casefold()
                slug_cf = str(node["slug"]).casefold()
                meta_cf = json.dumps(node.get("metadata", {})).casefold()
                ratio = SequenceMatcher(None, raw_query, title_cf).ratio()
                word_ratio = max(
                    (SequenceMatcher(None, raw_query, tok).ratio() for tok in title_cf.split()),
                    default=0.0,
                )
                matched = (
                    raw_query in title_cf
                    or raw_query in summary_cf
                    or raw_query in slug_cf
                    or raw_query in meta_cf
                    or ratio >= 0.55
                    or word_ratio >= 0.65
                )
                if not matched:
                    continue

                rank = 0.0
                if title_cf == raw_query:
                    rank += 100.0
                elif title_cf.startswith(raw_query):
                    rank += 50.0
                elif raw_query in title_cf:
                    rank += 25.0
                rank += max(ratio, word_ratio) * 20.0
                candidates.append(
                    (
                        rank,
                        str(node["title"]),
                        str(node["node_id"]),
                        {
                            "node_id": node["node_id"],
                            "title": node["title"],
                            "mode": node["mode"],
                            "node_type": node["node_type"],
                            "last_verified": node["last_verified"],
                            "is_mock": node["is_mock"],
                            "tier": tier_val,
                            "momentum_score": score["momentum_score"] if score else None,
                            "score_is_mock": score["is_mock"] if score else None,
                        },
                    )
                )

            candidates.sort(key=lambda item: (-item[0], item[1], item[2]))
            return FakeExecuteResult([item[3] for item in candidates[:limit]])

        raise AssertionError(f"Unhandled SQL query in FakeConnection: {sql}")

    def commit(self) -> None:
        self.committed = True


def _sample_dataset() -> FakeConnection:
    verified_date = date(2026, 2, 1)
    nodes = [
        {
            "node_id": "stage_class_12_pcm",
            "slug": "class-12-pcm",
            "title": "Class 12 PCM",
            "mode": "student",
            "node_type": "stage",
            "summary": "PCM foundation",
            "metadata": {},
            "last_verified": verified_date,
            "source_url": "https://ncert.nic.in/",
            "collected_at": verified_date,
            "is_mock": False,
        },
        {
            "node_id": "degree_btech_be",
            "slug": "btech-be",
            "title": "B.Tech / B.E.",
            "mode": "student",
            "node_type": "degree",
            "summary": "Engineering degree",
            "metadata": {},
            "last_verified": verified_date,
            "source_url": "https://www.aicte-india.org/",
            "collected_at": verified_date,
            "is_mock": False,
        },
        {
            "node_id": "role_data_analyst",
            "slug": "data-analyst",
            "title": "Data Analyst",
            "mode": "graduate",
            "node_type": "role",
            "summary": "SQL, Python, BI analytics role.",
            "metadata": {
                "hub_cities": ["Bengaluru", "Pune"],
                "starter_projects": [
                    "UPI Cohort Retention Dashboard",
                    "E-Commerce Funnel SQL Audit",
                ],
            },
            "last_verified": verified_date,
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": verified_date,
            "is_mock": False,
        },
        {
            "node_id": "role_bi_engineer",
            "slug": "bi-engineer",
            "title": "BI Engineer",
            "mode": "graduate",
            "node_type": "role",
            "summary": "Semantic BI and warehouse modeling role.",
            "metadata": {},
            "last_verified": verified_date,
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": verified_date,
            "is_mock": False,
        },
        {
            "node_id": "role_analytics_engineer",
            "slug": "analytics-engineer",
            "title": "Analytics Engineer",
            "mode": "graduate",
            "node_type": "role",
            "summary": "dbt and SQL transformation engineering role.",
            "metadata": {},
            "last_verified": verified_date,
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": verified_date,
            "is_mock": False,
        },
        {
            "node_id": "skill_sql",
            "slug": "sql",
            "title": "SQL",
            "mode": "graduate",
            "node_type": "skill",
            "summary": "Relational querying.",
            "metadata": {},
            "last_verified": verified_date,
            "source_url": "https://www.postgresql.org/docs/",
            "collected_at": verified_date,
            "is_mock": False,
        },
        {
            "node_id": "proj_upi_cohort_dashboard",
            "slug": "upi-cohort-dashboard",
            "title": "UPI Cohort Retention Dashboard",
            "mode": "graduate",
            "node_type": "project",
            "summary": "Cohort retention analysis over synthetic UPI transactions.",
            "metadata": {},
            "last_verified": verified_date,
            "source_url": "https://www.postgresql.org/docs/",
            "collected_at": verified_date,
            "is_mock": False,
        },
        {
            "node_id": "role_legacy_support",
            "slug": "legacy-support",
            "title": "Legacy Support",
            "mode": "graduate",
            "node_type": "role",
            "summary": "Low-coverage legacy role.",
            "metadata": {},
            "last_verified": verified_date,
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": verified_date,
            "is_mock": False,
        },
    ]
    edges = [
        {
            "edge_id": "e_pcm_btech",
            "source_node_id": "stage_class_12_pcm",
            "target_node_id": "degree_btech_be",
            "edge_type": "pathway",
            "weight": Decimal("1.00"),
            "condition_label": "PCM",
            "is_mock": False,
        },
        {
            "edge_id": "e_btech_da",
            "source_node_id": "degree_btech_be",
            "target_node_id": "role_data_analyst",
            "edge_type": "pathway",
            "weight": Decimal("1.00"),
            "condition_label": "Cross-mode",
            "is_mock": False,
        },
        {
            "edge_id": "e_da_sql",
            "source_node_id": "role_data_analyst",
            "target_node_id": "skill_sql",
            "edge_type": "requires",
            "weight": Decimal("1.00"),
            "condition_label": "Core",
            "is_mock": False,
        },
        {
            "edge_id": "e_da_proj",
            "source_node_id": "role_data_analyst",
            "target_node_id": "proj_upi_cohort_dashboard",
            "edge_type": "builds_to",
            "weight": Decimal("1.00"),
            "condition_label": "Portfolio",
            "is_mock": False,
        },
        {
            "edge_id": "e_da_pivot_bi",
            "source_node_id": "role_data_analyst",
            "target_node_id": "role_bi_engineer",
            "edge_type": "pivot",
            "weight": Decimal("0.90"),
            "condition_label": "BI Track",
            "is_mock": False,
        },
    ]
    market_scores = [
        {
            "node_id": "role_data_analyst",
            "formula_version": "v1.0",
            "growth_score": Decimal("74.00"),
            "competition_score": Decimal("61.50"),
            "salary_score": Decimal("70.00"),
            "resilience_score": Decimal("78.00"),
            "confidence_score": Decimal("82.00"),
            "momentum_score": Decimal("71.45"),
            "tier": "green",
            "pivot_node_ids": ["role_bi_engineer", "role_analytics_engineer"],
            "raw_inputs": {"weights": {"G": 0.30}, "demand_cagr_3y": 0.16},
            "computed_at": datetime(2026, 2, 2, 8, 0, tzinfo=UTC),
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": verified_date,
            "is_mock": True,
        },
        {
            "node_id": "role_legacy_support",
            "formula_version": "v1.0",
            "growth_score": Decimal("25.00"),
            "competition_score": Decimal("35.00"),
            "salary_score": Decimal("40.00"),
            "resilience_score": Decimal("30.00"),
            "confidence_score": Decimal("30.00"),
            "momentum_score": Decimal("31.75"),
            "tier": "red",
            "pivot_node_ids": ["role_data_analyst"],
            "raw_inputs": {"note": "low coverage"},
            "computed_at": datetime(2026, 2, 2, 8, 0, tzinfo=UTC),
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": verified_date,
            "is_mock": False,
        },
    ]
    roi_profiles = [
        {
            "node_id": "role_data_analyst",
            "tier_key": "self_paced",
            "tier_label": "Self-Paced / Public MOOCs",
            "tuition_min_inr": 0,
            "tuition_max_inr": 15000,
            "duration_months": 6,
            "entry_salary_p25_inr": 350000,
            "entry_salary_median_inr": 500000,
            "entry_salary_p75_inr": 720000,
            "hub_cities": ["Bengaluru", "Pune"],
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": verified_date,
            "is_mock": True,
        },
        {
            "node_id": "degree_btech_be",
            "tier_key": "govt",
            "tier_label": "Government Engineering Institute (NIT / State Govt)",
            "tuition_min_inr": 200000,
            "tuition_max_inr": 650000,
            "duration_months": 48,
            "entry_salary_p25_inr": 500000,
            "entry_salary_median_inr": 780000,
            "entry_salary_p75_inr": 1250000,
            "hub_cities": ["Bengaluru", "Hyderabad", "Pune"],
            "source_url": "https://www.nirfindia.org/",
            "collected_at": verified_date,
            "is_mock": False,
        },
    ]
    demand_timeseries = [
        {
            "node_id": "role_data_analyst",
            "period_year": 2022,
            "is_forecast": False,
            "demand_index": Decimal("108.00"),
            "ci_lower": None,
            "ci_upper": None,
            "model_type": None,
            "backtest_mape": None,
            "sample_size": None,
            "unit": "index_base_100",
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": verified_date,
            "is_mock": False,
        },
        {
            "node_id": "role_data_analyst",
            "period_year": 2023,
            "is_forecast": False,
            "demand_index": Decimal("116.50"),
            "ci_lower": None,
            "ci_upper": None,
            "model_type": None,
            "backtest_mape": None,
            "sample_size": None,
            "unit": "index_base_100",
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": verified_date,
            "is_mock": False,
        },
        {
            "node_id": "role_data_analyst",
            "period_year": 2024,
            "is_forecast": False,
            "demand_index": Decimal("124.00"),
            "ci_lower": None,
            "ci_upper": None,
            "model_type": None,
            "backtest_mape": None,
            "sample_size": None,
            "unit": "index_base_100",
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": verified_date,
            "is_mock": False,
        },
        {
            "node_id": "role_data_analyst",
            "period_year": 2025,
            "is_forecast": False,
            "demand_index": Decimal("133.20"),
            "ci_lower": None,
            "ci_upper": None,
            "model_type": None,
            "backtest_mape": None,
            "sample_size": None,
            "unit": "index_base_100",
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": verified_date,
            "is_mock": True,
        },
        {
            "node_id": "role_data_analyst",
            "period_year": 2026,
            "is_forecast": True,
            "demand_index": Decimal("141.50"),
            "ci_lower": Decimal("135.10"),
            "ci_upper": Decimal("147.90"),
            "model_type": "ridge_linear_v1",
            "backtest_mape": Decimal("0.53"),
            "sample_size": 4,
            "unit": "index_base_100",
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": verified_date,
            "is_mock": True,
        },
        {
            "node_id": "role_legacy_support",
            "period_year": 2024,
            "is_forecast": False,
            "demand_index": Decimal("92.00"),
            "ci_lower": None,
            "ci_upper": None,
            "model_type": None,
            "backtest_mape": None,
            "sample_size": None,
            "unit": "index_base_100",
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": verified_date,
            "is_mock": False,
        },
    ]
    return FakeConnection(
        nodes=nodes,
        edges=edges,
        market_scores=market_scores,
        roi_profiles=roi_profiles,
        demand_timeseries=demand_timeseries,
    )


@pytest.fixture(autouse=True)
def reset_dependency_overrides() -> Iterator[None]:
    """Ensure FastAPI dependency overrides and rate limiters do not leak across tests."""
    flags_rate_limiter.reset()
    yield
    app.dependency_overrides.clear()
    flags_rate_limiter.reset()


def test_roadmaps_student_and_graduate_filtering() -> None:
    """Filter nodes by mode, strip cross-mode edges, and propagate has_mock_data."""
    fake_conn = _sample_dataset()
    app.dependency_overrides[get_db] = lambda: fake_conn
    client = TestClient(app)

    student_resp = client.get("/api/v1/roadmaps?mode=student")
    assert student_resp.status_code == 200
    student_data = student_resp.json()
    assert student_data["mode"] == "student"
    assert student_data["has_mock_data"] is False
    assert [n["node_id"] for n in student_data["nodes"]] == [
        "degree_btech_be",
        "stage_class_12_pcm",
    ]
    assert [e["edge_id"] for e in student_data["edges"]] == ["e_pcm_btech"]

    grad_resp = client.get("/api/v1/roadmaps?mode=graduate")
    assert grad_resp.status_code == 200
    grad_data = grad_resp.json()
    assert grad_data["mode"] == "graduate"
    assert grad_data["has_mock_data"] is True
    da_node = next(n for n in grad_data["nodes"] if n["node_id"] == "role_data_analyst")
    assert da_node["momentum"]["tier"] == "green"
    assert da_node["momentum"]["low_confidence_warning"] is False
    legacy_node = next(n for n in grad_data["nodes"] if n["node_id"] == "role_legacy_support")
    assert legacy_node["momentum"]["low_confidence_warning"] is True
    assert all(e["edge_id"] != "e_btech_da" for e in grad_data["edges"])


def test_roadmaps_root_id_and_validation_errors() -> None:
    """Support optional root_id subgraph filtering and reject invalid mode with 422."""
    fake_conn = _sample_dataset()
    app.dependency_overrides[get_db] = lambda: fake_conn
    client = TestClient(app)

    sub_resp = client.get("/api/v1/roadmaps?mode=graduate&root_id=role_data_analyst")
    assert sub_resp.status_code == 200
    sub_data = sub_resp.json()
    assert sub_data["root_id"] == "role_data_analyst"
    returned_ids = {node["node_id"] for node in sub_data["nodes"]}
    assert returned_ids == {
        "proj_upi_cohort_dashboard",
        "role_bi_engineer",
        "role_data_analyst",
        "skill_sql",
    }
    assert "role_legacy_support" not in returned_ids

    missing_root = client.get("/api/v1/roadmaps?mode=graduate&root_id=nonexistent")
    assert missing_root.status_code == 404

    invalid_mode = client.get("/api/v1/roadmaps?mode=shared")
    assert invalid_mode.status_code == 422


def test_node_detail_found_and_not_found() -> None:
    """Return full score breakdown, ROI, pivots, and starter projects; 404 if missing."""
    fake_conn = _sample_dataset()
    app.dependency_overrides[get_db] = lambda: fake_conn
    client = TestClient(app)

    resp = client.get("/api/v1/nodes/role_data_analyst")
    assert resp.status_code == 200
    data = resp.json()
    assert data["node_id"] == "role_data_analyst"
    assert data["has_mock_data"] is True
    assert data["market_score"]["momentum_score"] == 71.45
    assert data["market_score"]["explanation_json"] == {
        "weights": {"G": 0.3},
        "demand_cagr_3y": 0.16,
    }
    assert len(data["roi_profiles"]) == 1
    assert data["roi_profiles"][0]["tier_key"] == "self_paced"
    assert {p["node_id"] for p in data["pivot_suggestions"]} == {
        "role_bi_engineer",
        "role_analytics_engineer",
    }
    assert [p["title"] for p in data["starter_projects"]] == [
        "UPI Cohort Retention Dashboard",
        "E-Commerce Funnel SQL Audit",
    ]

    missing = client.get("/api/v1/nodes/unknown_node")
    assert missing.status_code == 404


def test_node_forecast_ordered_insufficient_and_not_found() -> None:
    """Return ordered demand points with 95% CI, insufficient-sample fallback, and 404."""
    fake_conn = _sample_dataset()
    app.dependency_overrides[get_db] = lambda: fake_conn
    client = TestClient(app)

    resp = client.get("/api/v1/nodes/role_data_analyst/forecast")
    assert resp.status_code == 200
    data = resp.json()
    assert data["forecast_available"] is True
    assert data["model_type"] == "ridge_linear_v1"
    assert data["horizon_years"] == 1
    assert data["sample_size"] == 4
    assert data["backtest_mape"] == 0.53
    assert data["has_mock_data"] is True
    assert [pt["period_year"] for pt in data["points"]] == [2022, 2023, 2024, 2025, 2026]
    assert data["points"][0]["is_forecast"] is False
    assert data["points"][0]["ci_lower"] is None
    assert data["points"][-1]["is_forecast"] is True
    assert data["points"][-1]["ci_lower"] == 135.1
    assert data["points"][-1]["ci_upper"] == 147.9

    short_resp = client.get("/api/v1/nodes/role_legacy_support/forecast")
    assert short_resp.status_code == 200
    short_data = short_resp.json()
    assert short_data["forecast_available"] is False
    assert short_data["has_mock_data"] is False
    assert "fewer than 4" in short_data["limitation_note"]

    no_series = client.get("/api/v1/nodes/skill_sql/forecast")
    assert no_series.status_code == 404

    missing_node = client.get("/api/v1/nodes/unknown_node/forecast")
    assert missing_node.status_code == 404


def test_submit_content_flag_created_not_found_and_validation() -> None:
    """Create content_flags row (201), return 404 for missing node, and 422 for blank inputs."""
    fake_conn = _sample_dataset()
    app.dependency_overrides[get_db] = lambda: fake_conn
    client = TestClient(app)

    resp = client.post(
        "/api/v1/flags",
        json={
            "node_id": "  role_data_analyst  ",
            "reason": "stale_salary",
            "details": "  2026 median entry salary band updated in NCS report.  ",
            "suggested_source_url": "https://www.ncs.gov.in/",
        },
        headers={"X-Forwarded-For": "203.0.113.10, 10.0.0.1"},
    )
    assert resp.status_code == 201
    payload = resp.json()
    assert payload["flag_id"] == 1
    assert payload["node_id"] == "role_data_analyst"
    assert payload["status"] == "open"
    assert fake_conn.committed is True
    assert fake_conn.inserted_flags[0]["reporter_ip_hash"] is not None

    missing_resp = client.post(
        "/api/v1/flags",
        json={
            "node_id": "missing_node",
            "reason": "other",
            "details": "Node missing from catalog.",
        },
    )
    assert missing_resp.status_code == 404

    blank_details = client.post(
        "/api/v1/flags",
        json={
            "node_id": "role_data_analyst",
            "reason": "other",
            "details": "   ",
        },
    )
    assert blank_details.status_code == 422

    bad_url = client.post(
        "/api/v1/flags",
        json={
            "node_id": "role_data_analyst",
            "reason": "broken_link",
            "details": "Broken citation link.",
            "suggested_source_url": "ftp://invalid.example.com",
        },
    )
    assert bad_url.status_code == 422


def test_v1_cache_control_and_flags_rate_limit() -> None:
    """Verify public Cache-Control on read GETs, no-store on POST/flags, and 429 on 11th flag."""
    fake_conn = _sample_dataset()
    app.dependency_overrides[get_db] = lambda: fake_conn
    client = TestClient(app)

    expected_public = "public, max-age=60, stale-while-revalidate=300"
    assert (
        client.get("/api/v1/roadmaps", params={"mode": "graduate"}).headers.get("cache-control")
        == expected_public
    )
    assert (
        client.get("/api/v1/nodes/role_data_analyst").headers.get("cache-control")
        == expected_public
    )
    assert (
        client.get("/api/v1/nodes/role_data_analyst/forecast").headers.get("cache-control")
        == expected_public
    )

    payload = {
        "node_id": "role_data_analyst",
        "reason": "stale_salary",
        "details": "Rate-limit verification flag submission.",
    }
    headers = {"X-Forwarded-For": "203.0.113.55"}
    for _ in range(10):
        resp = client.post("/api/v1/flags", json=payload, headers=headers)
        assert resp.status_code == 201
        assert resp.headers.get("cache-control") == "no-store"

    blocked = client.post("/api/v1/flags", json=payload, headers=headers)
    assert blocked.status_code == 429
    assert int(blocked.headers.get("retry-after", "0")) >= 1
    assert blocked.headers.get("cache-control") == "no-store"

    # Separate IP retains an independent bucket
    other_ip = client.post(
        "/api/v1/flags",
        json=payload,
        headers={"X-Forwarded-For": "203.0.113.56"},
    )
    assert other_ip.status_code == 201


def test_get_db_dependency_lifecycle(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify get_db yields, commits transactions, handles 503s, and passes through 404s."""
    monkeypatch.setattr("app.core.db.get_engine", lambda: None)
    gen = get_db()
    with pytest.raises(HTTPException) as exc_info:
        next(gen)
    assert exc_info.value.status_code == 503

    mock_conn = MagicMock()
    mock_conn.in_transaction.return_value = True
    mock_engine = MagicMock()
    mock_engine.connect.return_value.__enter__.return_value = mock_conn
    monkeypatch.setattr("app.core.db.get_engine", lambda: mock_engine)

    ok_gen = get_db()
    yielded = next(ok_gen)
    assert yielded is mock_conn
    with pytest.raises(StopIteration):
        next(ok_gen)
    mock_conn.commit.assert_called_once()

    failing_engine = MagicMock()
    failing_engine.connect.side_effect = OperationalError("SELECT 1", {}, Exception("down"))
    monkeypatch.setattr("app.core.db.get_engine", lambda: failing_engine)
    err_gen = get_db()
    with pytest.raises(HTTPException) as db_exc:
        next(err_gen)
    assert db_exc.value.status_code == 503

    monkeypatch.setattr("app.core.db.get_engine", lambda: mock_engine)
    http_gen = get_db()
    next(http_gen)
    with pytest.raises(HTTPException) as not_found_exc:
        http_gen.throw(HTTPException(status_code=404, detail="missing"))
    assert not_found_exc.value.status_code == 404


def test_calculate_roi_payback_success_zero_tuition_and_guards() -> None:
    """Verify ROI math, custom_tuition_inr=0 handling, and 404/422 validation guards."""
    fake_conn = _sample_dataset()
    app.dependency_overrides[get_db] = lambda: fake_conn
    client = TestClient(app)

    # 1. Default midpoint tuition on verified govt profile (`is_mock=False`)
    govt_resp = client.post(
        "/api/v1/roi/calculate",
        json={
            "node_id": "degree_btech_be",
            "tier_key": "govt",
            "custom_tuition_inr": None,
            "monthly_living_cost_inr": 8000,
            "savings_rate_pct": 30,
        },
    )
    assert govt_resp.status_code == 200
    govt = govt_resp.json()
    assert govt["node_id"] == "degree_btech_be"
    assert govt["tier_key"] == "govt"
    assert govt["duration_months"] == 48
    assert govt["tuition_used_inr"] == 425000
    assert govt["total_outlay_inr"] == 809000
    assert govt["entry_salary_median_inr"] == 780000
    assert govt["estimated_monthly_savings_inr"] == 19500
    assert govt["payback_months_p25"] == 65
    assert govt["payback_months_median"] == 42
    assert govt["payback_months_p75"] == 26
    assert govt["payback_months_p25"] >= govt["payback_months_median"] >= govt["payback_months_p75"]
    assert govt["source_url"] == "https://www.nirfindia.org/"
    assert govt["collected_at"] == "2026-02-01"
    assert govt["is_mock"] is False
    assert govt["has_mock_data"] is False

    # 2. Explicit 0 INR tuition (100% scholarship) must NOT fall back to midpoint
    scholarship_resp = client.post(
        "/api/v1/roi/calculate",
        json={
            "node_id": "degree_btech_be",
            "tier_key": "govt",
            "custom_tuition_inr": 0,
            "monthly_living_cost_inr": 5000,
            "savings_rate_pct": 25,
        },
    )
    assert scholarship_resp.status_code == 200
    scholarship = scholarship_resp.json()
    assert scholarship["tuition_used_inr"] == 0
    assert scholarship["total_outlay_inr"] == 240000
    assert scholarship["estimated_monthly_savings_inr"] == 16250
    assert (
        scholarship["payback_months_p25"]
        >= scholarship["payback_months_median"]
        >= scholarship["payback_months_p75"]
    )

    # 3. Zero total outlay (0 tuition + 0 living cost) returns 0 payback + mock flag
    zero_outlay_resp = client.post(
        "/api/v1/roi/calculate",
        json={
            "node_id": "role_data_analyst",
            "tier_key": "self_paced",
            "custom_tuition_inr": 0,
            "monthly_living_cost_inr": 0,
            "savings_rate_pct": 1,
        },
    )
    assert zero_outlay_resp.status_code == 200
    zero_outlay = zero_outlay_resp.json()
    assert zero_outlay["tuition_used_inr"] == 0
    assert zero_outlay["total_outlay_inr"] == 0
    assert zero_outlay["payback_months_p25"] == 0
    assert zero_outlay["payback_months_median"] == 0
    assert zero_outlay["payback_months_p75"] == 0
    assert zero_outlay["is_mock"] is True
    assert zero_outlay["has_mock_data"] is True

    # 4. 404 when node or tier_key does not exist
    missing_node = client.post(
        "/api/v1/roi/calculate",
        json={"node_id": "unknown_node", "tier_key": "govt"},
    )
    assert missing_node.status_code == 404

    missing_tier = client.post(
        "/api/v1/roi/calculate",
        json={"node_id": "role_data_analyst", "tier_key": "govt"},
    )
    assert missing_tier.status_code == 404

    # 5. 422 validation bounds (1 <= savings_rate_pct <= 100, non-negative costs, non-blank node_id)
    for bad_payload in [
        {"node_id": "degree_btech_be", "tier_key": "govt", "savings_rate_pct": 0},
        {"node_id": "degree_btech_be", "tier_key": "govt", "savings_rate_pct": 0.5},
        {"node_id": "degree_btech_be", "tier_key": "govt", "savings_rate_pct": 101},
        {"node_id": "degree_btech_be", "tier_key": "govt", "custom_tuition_inr": -1},
        {"node_id": "degree_btech_be", "tier_key": "govt", "monthly_living_cost_inr": -500},
        {"node_id": "   ", "tier_key": "govt"},
    ]:
        bad_resp = client.post("/api/v1/roi/calculate", json=bad_payload)
        assert bad_resp.status_code == 422

    # 6. Zero entry salary with positive outlay raises ValueError -> 422
    fake_conn.roi_profiles.append(
        {
            "node_id": "skill_sql",
            "tier_key": "self_paced",
            "tier_label": "Zero Salary Edge Case",
            "tuition_min_inr": 10000,
            "tuition_max_inr": 10000,
            "duration_months": 3,
            "entry_salary_p25_inr": 0,
            "entry_salary_median_inr": 0,
            "entry_salary_p75_inr": 0,
            "hub_cities": [],
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": date(2026, 2, 1),
            "is_mock": False,
        }
    )
    zero_salary_resp = client.post(
        "/api/v1/roi/calculate",
        json={"node_id": "skill_sql", "tier_key": "self_paced"},
    )
    assert zero_salary_resp.status_code == 422


def test_simulate_skill_gap_matching_dedup_and_guards() -> None:
    """Verify Skill-Gap deduplication, 0-skill safety, prep weeks, mock propagation, and errors."""
    fake_conn = _sample_dataset()
    verified_date = date(2026, 2, 1)
    # Add additional skills/tools & project to exercise multi-skill readiness & weight ordering.
    fake_conn.nodes["skill_python"] = {
        "node_id": "skill_python",
        "slug": "python",
        "title": "Python",
        "mode": "graduate",
        "node_type": "skill",
        "summary": "Python for data analysis.",
        "metadata": {"estimated_weeks": 4},
        "last_verified": verified_date,
        "source_url": "https://docs.python.org/3/",
        "collected_at": verified_date,
        "is_mock": False,
    }
    fake_conn.nodes["skill_power_bi"] = {
        "node_id": "skill_power_bi",
        "slug": "power-bi",
        "title": "Power BI",
        "mode": "graduate",
        "node_type": "tool",
        "summary": "BI dashboards.",
        "metadata": {"estimated_weeks": 3},
        "last_verified": verified_date,
        "source_url": "https://learn.microsoft.com/en-us/power-bi/",
        "collected_at": verified_date,
        "is_mock": False,
    }
    fake_conn.nodes["skill_statistics_excel"] = {
        "node_id": "skill_statistics_excel",
        "slug": "statistics-and-excel",
        "title": "Statistics & Excel",
        "mode": "graduate",
        "node_type": "skill",
        "summary": "Hypothesis testing & Excel.",
        "metadata": {},  # exercises fallback DEFAULT_SKILL_PREP_WEEKS = 3
        "last_verified": verified_date,
        "source_url": "https://survey.stackoverflow.co/2024/",
        "collected_at": verified_date,
        "is_mock": False,
    }
    fake_conn.edges.extend(
        [
            {
                "edge_id": "e_da_python",
                "source_node_id": "role_data_analyst",
                "target_node_id": "skill_python",
                "edge_type": "requires",
                "weight": Decimal("1.00"),
                "condition_label": "Core",
                "is_mock": False,
            },
            {
                "edge_id": "e_da_power_bi",
                "source_node_id": "role_data_analyst",
                "target_node_id": "skill_power_bi",
                "edge_type": "requires",
                "weight": Decimal("0.95"),
                "condition_label": "Core",
                "is_mock": False,
            },
            {
                "edge_id": "e_da_stats",
                "source_node_id": "role_data_analyst",
                "target_node_id": "skill_statistics_excel",
                "edge_type": "requires",
                "weight": Decimal("0.90"),
                "condition_label": "Core",
                "is_mock": False,
            },
        ]
    )
    # Give skill_sql explicit estimated_weeks=3 so missing math is exact
    fake_conn.nodes["skill_sql"]["metadata"] = {"estimated_weeks": 3}

    app.dependency_overrides[get_db] = lambda: fake_conn
    client = TestClient(app)

    # 1. Partial match with duplicate + irrelevant skill IDs -> never > 100%, deterministic order
    partial_resp = client.post(
        "/api/v1/simulator/skill-gap",
        json={
            "current_background": "  B.E. ECE  ",
            "known_skill_ids": [
                "skill_python",
                "skill_python",
                "  skill_git_unrelated  ",
                "   ",
            ],
            "target_role_id": "role_data_analyst",
        },
    )
    assert partial_resp.status_code == 200
    partial = partial_resp.json()
    assert partial == {
        "target_role_id": "role_data_analyst",
        "readiness_pct": 25.0,
        "completed_skill_ids": ["skill_python"],
        "missing_bridge_skill_ids": [
            "skill_sql",
            "skill_power_bi",
            "skill_statistics_excel",
        ],
        "recommended_project_ids": ["proj_upi_cohort_dashboard"],
        "estimated_prep_weeks": 9,
        "has_mock_data": False,
    }

    # 2. Empty known_skill_ids -> 0% readiness
    empty_resp = client.post(
        "/api/v1/simulator/skill-gap",
        json={
            "current_background": "B.Sc Physics",
            "known_skill_ids": [],
            "target_role_id": "role_data_analyst",
        },
    )
    assert empty_resp.status_code == 200
    empty_data = empty_resp.json()
    assert empty_data["readiness_pct"] == 0.0
    assert empty_data["completed_skill_ids"] == []
    assert len(empty_data["missing_bridge_skill_ids"]) == 4
    assert empty_data["estimated_prep_weeks"] == 13

    # 3. Full match -> 100% readiness and estimated_prep_weeks = 0
    full_resp = client.post(
        "/api/v1/simulator/skill-gap",
        json={
            "current_background": "B.Tech CSE",
            "known_skill_ids": [
                "skill_sql",
                "skill_python",
                "skill_power_bi",
                "skill_statistics_excel",
                "skill_extra_ignored",
            ],
            "target_role_id": "role_data_analyst",
        },
    )
    assert full_resp.status_code == 200
    full_data = full_resp.json()
    assert full_data["readiness_pct"] == 100.0
    assert full_data["missing_bridge_skill_ids"] == []
    assert full_data["estimated_prep_weeks"] == 0

    # 4. Role with 0 required skills -> safe 0.0 readiness, 0 prep weeks (no divide-by-zero)
    zero_req_resp = client.post(
        "/api/v1/simulator/skill-gap",
        json={
            "current_background": "B.E. ECE",
            "known_skill_ids": ["skill_python"],
            "target_role_id": "role_bi_engineer",
        },
    )
    assert zero_req_resp.status_code == 200
    assert zero_req_resp.json() == {
        "target_role_id": "role_bi_engineer",
        "readiness_pct": 0.0,
        "completed_skill_ids": [],
        "missing_bridge_skill_ids": [],
        "recommended_project_ids": [],
        "estimated_prep_weeks": 0,
        "has_mock_data": False,
    }

    # 5. Mock provenance propagation from linked skill/edge
    fake_conn.nodes["skill_power_bi"]["is_mock"] = True
    mock_resp = client.post(
        "/api/v1/simulator/skill-gap",
        json={
            "current_background": "B.E. ECE",
            "known_skill_ids": [],
            "target_role_id": "role_data_analyst",
        },
    )
    assert mock_resp.status_code == 200
    assert mock_resp.json()["has_mock_data"] is True

    # 6. 404 unknown target_role_id, 422 non-role target or blank inputs
    missing_role = client.post(
        "/api/v1/simulator/skill-gap",
        json={
            "current_background": "B.E. ECE",
            "known_skill_ids": [],
            "target_role_id": "role_unknown",
        },
    )
    assert missing_role.status_code == 404

    non_role = client.post(
        "/api/v1/simulator/skill-gap",
        json={
            "current_background": "B.E. ECE",
            "known_skill_ids": [],
            "target_role_id": "skill_sql",
        },
    )
    assert non_role.status_code == 422

    blank_bg = client.post(
        "/api/v1/simulator/skill-gap",
        json={
            "current_background": "   ",
            "known_skill_ids": [],
            "target_role_id": "role_data_analyst",
        },
    )
    assert blank_bg.status_code == 422


def test_search_nodes_fuzzy_filters_escaping_and_mock_guardrail() -> None:
    """`GET /api/v1/search` supports fuzzy lookup, filters, escaping, and mock propagation."""
    from app.services.roadmap_service import SEARCH_NODES_SQL

    sql_text = str(SEARCH_NODES_SQL)
    assert "CAST(:mode AS TEXT)" in sql_text
    assert "CAST(:tier AS TEXT)" in sql_text
    assert "ESCAPE '\\'" in sql_text
    assert "ORDER BY relevance_score DESC, n.title ASC, n.node_id ASC" in sql_text

    fake_conn = _sample_dataset()
    # Start with verified (non-mock) score to assert clean False -> True transition.
    fake_conn.market_scores[0]["is_mock"] = False
    app.dependency_overrides[get_db] = lambda: fake_conn
    client = TestClient(app)

    # 1. Cross-mode query across student & graduate nodes (including metadata hub_cities)
    all_resp = client.get("/api/v1/search", params={"q": "data"})
    assert all_resp.status_code == 200
    all_data = all_resp.json()
    assert all_data["query"] == "data"
    assert all_data["has_mock_data"] is False
    result_ids = [item["node_id"] for item in all_data["results"]]
    assert "role_data_analyst" in result_ids

    hub_resp = client.get("/api/v1/search", params={"q": "Bengaluru"})
    assert hub_resp.status_code == 200
    assert [item["node_id"] for item in hub_resp.json()["results"]] == ["role_data_analyst"]

    # 2. Mode filter + fuzzy typo matching ("Analist" -> "Data Analyst")
    fuzzy_resp = client.get(
        "/api/v1/search",
        params={"q": "Analist", "mode": "graduate", "tier": "green"},
    )
    assert fuzzy_resp.status_code == 200
    fuzzy_data = fuzzy_resp.json()
    assert [item["node_id"] for item in fuzzy_data["results"]] == ["role_data_analyst"]
    assert fuzzy_data["results"][0]["tier"] == "green"
    assert fuzzy_data["results"][0]["momentum_score"] == 71.45

    # 3. Student mode lookup
    student_resp = client.get("/api/v1/search", params={"q": "B.Tech", "mode": "student"})
    assert student_resp.status_code == 200
    student_ids = [item["node_id"] for item in student_resp.json()["results"]]
    assert student_ids == ["degree_btech_be"]

    # 4. Limit enforcement
    limited_resp = client.get("/api/v1/search", params={"q": "SQL", "limit": 1})
    assert limited_resp.status_code == 200
    assert len(limited_resp.json()["results"]) == 1

    # 5. Wildcard escaping on `%` and `_`
    wildcard_resp = client.get("/api/v1/search", params={"q": "100%_test"})
    assert wildcard_resp.status_code == 200
    assert wildcard_resp.json()["results"] == []
    assert fake_conn.search_params_history[-1]["like_pattern"] == "%100\\%\\_test%"
    assert fake_conn.search_params_history[-1]["prefix_pattern"] == "100\\%\\_test%"

    # 6. Mock guardrail propagation from market_scores.is_mock
    fake_conn.market_scores[0]["is_mock"] = True
    mock_resp = client.get("/api/v1/search", params={"q": "Data Analyst"})
    assert mock_resp.status_code == 200
    assert mock_resp.json()["has_mock_data"] is True

    # 7. Validation errors on blank query or invalid limit/mode/tier
    assert client.get("/api/v1/search", params={"q": "   "}).status_code == 422
    assert client.get("/api/v1/search", params={"q": ""}).status_code == 422
    assert client.get("/api/v1/search", params={"q": "data", "limit": 51}).status_code == 422
    assert client.get("/api/v1/search", params={"q": "data", "mode": "invalid"}).status_code == 422
    assert client.get("/api/v1/search", params={"q": "data", "tier": "blue"}).status_code == 422
