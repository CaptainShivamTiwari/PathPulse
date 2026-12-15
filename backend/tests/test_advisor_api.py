"""Offline tests for citation-locked RAG advisor, rag_cache TTL, and IP/daily rate limiting."""

from __future__ import annotations

import json
import math
from collections.abc import Iterator, Mapping, Sequence
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from pipeline.scripts.embed_chunks import EMBEDDING_DIMENSION, TaskType

from app.api.v1 import (
    get_advisor_embedder,
    get_advisor_llm,
    get_advisor_rate_limiter,
)
from app.core.db import get_db
from app.core.rate_limit import AdvisorRateLimiter
from app.main import app
from app.services.advisor_service import (
    REFUSAL_MESSAGE,
    SIMILARITY_THRESHOLD,
    GeminiAdvisorProvider,
    GeminiQueryEmbeddingProvider,
    RetrievedChunk,
)


class FakeRagMappingsResult:
    """Minimal SQLAlchemy MappingResult stand-in for RAG tests."""

    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self._rows = rows

    def all(self) -> list[dict[str, Any]]:
        return list(self._rows)

    def first(self) -> dict[str, Any] | None:
        return self._rows[0] if self._rows else None


class FakeRagExecuteResult:
    """Minimal SQLAlchemy Result stand-in for RAG tests."""

    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self._rows = rows

    def mappings(self) -> FakeRagMappingsResult:
        return FakeRagMappingsResult(self._rows)


def _cosine_similarity(vec_a: Sequence[float], vec_b: Sequence[float]) -> float:
    dot = sum(a * b for a, b in zip(vec_a, vec_b, strict=True))
    norm_a = math.sqrt(sum(a * a for a in vec_a))
    norm_b = math.sqrt(sum(b * b for b in vec_b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


class FakeRagConnection:
    """In-memory pgvector + rag_cache simulator for offline FastAPI RAG integration tests."""

    def __init__(self, chunks: list[dict[str, Any]] | None = None) -> None:
        self.chunks = list(chunks or [])
        self.rag_cache: dict[str, dict[str, Any]] = {}
        self.committed = False

    def execute(
        self, statement: Any, params: Mapping[str, Any] | None = None
    ) -> FakeRagExecuteResult:
        sql = str(statement)
        bound = dict(params or {})

        if "FROM rag_cache" in sql and "WHERE cache_key = :cache_key" in sql:
            row = self.rag_cache.get(str(bound["cache_key"]))
            if row is not None and row["expires_at"] > datetime.now(UTC):
                return FakeRagExecuteResult([row])
            return FakeRagExecuteResult([])

        if "INSERT INTO rag_cache" in sql:
            key = str(bound["cache_key"])
            self.rag_cache[key] = {
                "cache_key": key,
                "normalized_query": bound["normalized_query"],
                "answer": bound["answer"],
                "citations": bound["citations"],
                "refused": bound["refused"],
                "model_name": bound["model_name"],
                "expires_at": bound["expires_at"],
            }
            return FakeRagExecuteResult([])

        if "FROM knowledge_chunks" in sql and "CAST(:embedding AS vector)" in sql:
            assert ":embedding::vector" not in sql
            raw_vec = json.loads(str(bound["embedding"]))
            node_filter = bound["node_id"]
            min_sim = float(bound["min_similarity"])
            limit = int(bound["limit"])
            scored: list[tuple[float, str, dict[str, Any]]] = []
            for chunk in self.chunks:
                if node_filter is not None and chunk["node_id"] != node_filter:
                    continue
                sim = _cosine_similarity(raw_vec, chunk["embedding"])
                if sim >= min_sim:
                    scored.append(
                        (
                            sim,
                            str(chunk["chunk_id"]),
                            {
                                "chunk_id": chunk["chunk_id"],
                                "node_id": chunk["node_id"],
                                "title": chunk["title"],
                                "content": chunk["content"],
                                "source_url": chunk["source_url"],
                                "collected_at": chunk["collected_at"],
                                "is_mock": chunk["is_mock"],
                                "similarity": sim,
                            },
                        )
                    )
            scored.sort(key=lambda item: (-item[0], item[1]))
            return FakeRagExecuteResult([item[2] for item in scored[:limit]])

        if "FROM knowledge_chunks" in sql and "WHERE chunk_id = ANY(:chunk_ids)" in sql:
            requested = set(bound["chunk_ids"])
            rows = [
                {"chunk_id": c["chunk_id"], "is_mock": c["is_mock"]}
                for c in self.chunks
                if c["chunk_id"] in requested
            ]
            return FakeRagExecuteResult(rows)

        raise AssertionError(f"Unhandled SQL in FakeRagConnection: {sql}")

    def commit(self) -> None:
        self.committed = True


class StubEmbeddingProvider:
    """Deterministic stub embedder mapping keywords to orthogonal 768-d basis vectors."""

    def embed_text(self, text_value: str, *, task_type: TaskType) -> list[float]:  # noqa: ARG002
        lowered = text_value.lower()
        vec = [0.0] * EMBEDDING_DIMENSION
        if "analyst" in lowered or "salary" in lowered:
            vec[0] = 1.0
        elif "jee" in lowered or "b.tech" in lowered:
            vec[1] = 1.0
        else:
            vec[2] = 1.0
        return vec


class StubLlmProvider:
    """Controllable LLM stub tracking invocation counts."""

    model_name = "stub-gemini-2.0-flash"

    def __init__(self, response_text: str) -> None:
        self.response_text = response_text
        self.call_count = 0

    def generate_answer(
        self,
        *,
        question: str,  # noqa: ARG002
        chunks: Sequence[RetrievedChunk],  # noqa: ARG002
    ) -> str:
        self.call_count += 1
        return self.response_text


def _sample_rag_chunks() -> list[dict[str, Any]]:
    vec_da = [0.0] * EMBEDDING_DIMENSION
    vec_da[0] = 1.0
    vec_jee = [0.0] * EMBEDDING_DIMENSION
    vec_jee[1] = 1.0
    return [
        {
            "chunk_id": "chunk_da_roi_self",
            "node_id": "role_data_analyst",
            "title": "Data Analyst ROI & Salary",
            "content": "Median entry salary is INR 500,000 (5.0 LPA).",
            "source_url": "https://www.ncs.gov.in/",
            "collected_at": date(2026, 2, 1),
            "is_mock": True,
            "embedding": vec_da,
        },
        {
            "chunk_id": "chunk_jee_overview",
            "node_id": "exam_jee_main",
            "title": "JEE Main Overview",
            "content": "Conducted by NTA in January & April windows.",
            "source_url": "https://jeemain.nta.nic.in/",
            "collected_at": date(2026, 2, 1),
            "is_mock": False,
            "embedding": vec_jee,
        },
    ]


@pytest.fixture(autouse=True)
def reset_overrides_and_limits() -> Iterator[None]:
    """Reset FastAPI DI overrides and rate limiters cleanly between tests."""
    yield
    app.dependency_overrides.clear()


def test_advisor_grounded_response_cache_hit_and_expiry() -> None:
    """Verify grounded citation response, 7-day rag_cache hit, and expired cache refresh."""
    fake_conn = FakeRagConnection(_sample_rag_chunks())
    limiter = AdvisorRateLimiter()
    stub_llm = StubLlmProvider(
        "Entry-level Data Analyst median salary is INR 500,000 [chunk_da_roi_self]."
    )

    app.dependency_overrides[get_db] = lambda: fake_conn
    app.dependency_overrides[get_advisor_rate_limiter] = lambda: limiter
    app.dependency_overrides[get_advisor_embedder] = lambda: StubEmbeddingProvider()
    app.dependency_overrides[get_advisor_llm] = lambda: stub_llm
    client = TestClient(app)

    resp1 = client.post(
        "/api/v1/advisor/query",
        json={
            "question": "What is the Data Analyst entry salary?",
            "node_id": "role_data_analyst",
        },
        headers={"X-Forwarded-For": "198.51.100.1"},
    )
    assert resp1.status_code == 200
    data1 = resp1.json()
    assert data1["refused"] is False
    assert data1["cached"] is False
    assert data1["has_mock_data"] is True
    assert len(data1["citations"]) == 1
    assert data1["citations"][0]["chunk_id"] == "chunk_da_roi_self"
    assert data1["citations"][0]["source_url"] == "https://www.ncs.gov.in/"
    assert stub_llm.call_count == 1

    # Normalized repeat query from another IP hits rag_cache without invoking LLM
    resp2 = client.post(
        "/api/v1/advisor/query",
        json={
            "question": "  what   is the data analyst entry salary?  ",
            "node_id": "role_data_analyst",
        },
        headers={"X-Forwarded-For": "198.51.100.2"},
    )
    assert resp2.status_code == 200
    data2 = resp2.json()
    assert data2["cached"] is True
    assert data2["refused"] is False
    assert data2["has_mock_data"] is True
    assert stub_llm.call_count == 1

    # Force cache expiration -> must miss cache and invoke LLM again
    for entry in fake_conn.rag_cache.values():
        entry["expires_at"] = datetime.now(UTC) - timedelta(seconds=5)

    resp3 = client.post(
        "/api/v1/advisor/query",
        json={
            "question": "What is the Data Analyst entry salary?",
            "node_id": "role_data_analyst",
        },
        headers={"X-Forwarded-For": "198.51.100.3"},
    )
    assert resp3.status_code == 200
    assert resp3.json()["cached"] is False
    assert stub_llm.call_count == 2


def test_advisor_strict_refusal_on_low_similarity_and_bad_citations() -> None:
    """Refuse when similarity < 0.72 or when LLM omits/invents citations."""
    assert SIMILARITY_THRESHOLD == 0.72
    fake_conn = FakeRagConnection(_sample_rag_chunks())
    limiter = AdvisorRateLimiter()
    stub_llm = StubLlmProvider("Unverified claim without bracket citation.")

    app.dependency_overrides[get_db] = lambda: fake_conn
    app.dependency_overrides[get_advisor_rate_limiter] = lambda: limiter
    app.dependency_overrides[get_advisor_embedder] = lambda: StubEmbeddingProvider()
    app.dependency_overrides[get_advisor_llm] = lambda: stub_llm
    client = TestClient(app)

    # 1. Unanswerable topic -> zero chunks >= 0.72 -> refuses before calling LLM
    unanswerable = client.post(
        "/api/v1/advisor/query",
        json={"question": "What is the MBBS cutoff for AIIMS Delhi?"},
    )
    assert unanswerable.status_code == 200
    payload1 = unanswerable.json()
    assert payload1 == {
        "answer": REFUSAL_MESSAGE,
        "refused": True,
        "cached": False,
        "citations": [],
        "has_mock_data": False,
    }
    assert stub_llm.call_count == 0

    # 2. LLM omits citation -> strict citation lock forces refusal
    missing_cite = client.post(
        "/api/v1/advisor/query",
        json={"question": "When is JEE Main held?"},
    )
    assert missing_cite.status_code == 200
    assert missing_cite.json()["refused"] is True
    assert missing_cite.json()["citations"] == []
    assert missing_cite.json()["has_mock_data"] is False

    # 3. LLM cites hallucinated chunk_id not in retrieved set -> forces refusal
    fake_conn.rag_cache.clear()
    stub_llm.response_text = "JEE Main is in May [chunk_invented_999]."
    hallucinated_cite = client.post(
        "/api/v1/advisor/query",
        json={"question": "When is JEE Main held?"},
    )
    assert hallucinated_cite.status_code == 200
    assert hallucinated_cite.json()["refused"] is True
    assert hallucinated_cite.json()["citations"] == []
    assert hallucinated_cite.json()["answer"] == REFUSAL_MESSAGE


def test_advisor_ip_rate_limit_and_global_daily_circuit_breaker() -> None:
    """Enforce 10/hr/IP limit, 100/day uncached circuit breaker, and reset() isolation."""
    fake_conn = FakeRagConnection(_sample_rag_chunks())
    now_clock = [1000.0]
    today_clock = [date(2026, 2, 10)]
    limiter = AdvisorRateLimiter(
        per_ip_limit=10,
        per_ip_window_seconds=3600,
        global_daily_limit=100,
        clock=lambda: now_clock[0],
        day_clock=lambda: today_clock[0],
    )
    stub_llm = StubLlmProvider("JEE Main is held in January and April [chunk_jee_overview].")

    app.dependency_overrides[get_db] = lambda: fake_conn
    app.dependency_overrides[get_advisor_rate_limiter] = lambda: limiter
    app.dependency_overrides[get_advisor_embedder] = lambda: StubEmbeddingProvider()
    app.dependency_overrides[get_advisor_llm] = lambda: stub_llm
    client = TestClient(app)

    # 10 requests from same IP succeed; 11th returns 429 with Retry-After
    for idx in range(10):
        resp = client.post(
            "/api/v1/advisor/query",
            json={"question": f"JEE Main window question {idx}?"},
            headers={"X-Forwarded-For": "203.0.113.55"},
        )
        assert resp.status_code == 200

    blocked = client.post(
        "/api/v1/advisor/query",
        json={"question": "JEE Main window question 10?"},
        headers={"X-Forwarded-For": "203.0.113.55"},
    )
    assert blocked.status_code == 429
    assert int(blocked.headers["Retry-After"]) >= 1

    # Advancing clock past 1 hour frees the IP window; reset() clears everything
    now_clock[0] += 3601.0
    unblocked = client.post(
        "/api/v1/advisor/query",
        json={"question": "JEE Main window question 11?"},
        headers={"X-Forwarded-For": "203.0.113.55"},
    )
    assert unblocked.status_code == 200

    limiter.reset()
    # Burn 100 global uncached LLM calls across distinct IPs
    for idx in range(100):
        ok = client.post(
            "/api/v1/advisor/query",
            json={"question": f"JEE global budget probe {idx}?"},
            headers={"X-Forwarded-For": f"10.0.{idx // 250}.{idx % 250}"},
        )
        assert ok.status_code == 200

    # Cached query STILL succeeds even when 100/day uncached budget is exhausted
    cached_ok = client.post(
        "/api/v1/advisor/query",
        json={"question": "JEE global budget probe 0?"},
        headers={"X-Forwarded-For": "10.1.0.1"},
    )
    assert cached_ok.status_code == 200
    assert cached_ok.json()["cached"] is True

    # 101st uncached LLM call hits global circuit breaker (429)
    circuit_tripped = client.post(
        "/api/v1/advisor/query",
        json={"question": "JEE uncached question over daily limit?"},
        headers={"X-Forwarded-For": "10.1.0.2"},
    )
    assert circuit_tripped.status_code == 429
    assert "100 uncached queries/day" in circuit_tripped.json()["detail"]

    # Day rollover resets global circuit breaker
    today_clock[0] = date(2026, 2, 11)
    next_day_ok = client.post(
        "/api/v1/advisor/query",
        json={"question": "JEE uncached question next day?"},
        headers={"X-Forwarded-For": "10.1.0.3"},
    )
    assert next_day_ok.status_code == 200


def test_advisor_missing_key_and_transient_llm_failure_return_503_without_caching() -> None:
    """Missing LLM_API_KEY or transient HTTP failures return 503 and are never cached."""
    fake_conn = FakeRagConnection(_sample_rag_chunks())
    limiter = AdvisorRateLimiter()

    # Default providers with unset LLM_API_KEY -> 503 on uncached query
    app.dependency_overrides[get_db] = lambda: fake_conn
    app.dependency_overrides[get_advisor_rate_limiter] = lambda: limiter
    app.dependency_overrides[get_advisor_embedder] = lambda: GeminiQueryEmbeddingProvider(
        api_key=""
    )
    app.dependency_overrides[get_advisor_llm] = lambda: GeminiAdvisorProvider(api_key="")
    client = TestClient(app)

    unconfigured = client.post(
        "/api/v1/advisor/query",
        json={"question": "What is the Data Analyst entry salary?"},
    )
    assert unconfigured.status_code == 503
    assert fake_conn.rag_cache == {}

    # Transient Gemini HTTP 500 during synthesis -> 503, not cached
    failing_llm = GeminiAdvisorProvider(
        api_key="live-key-value",
        transport=httpx.MockTransport(lambda _req: httpx.Response(500, json={"error": "upstream"})),
    )
    app.dependency_overrides[get_advisor_embedder] = lambda: StubEmbeddingProvider()
    app.dependency_overrides[get_advisor_llm] = lambda: failing_llm

    transient = client.post(
        "/api/v1/advisor/query",
        json={"question": "What is the Data Analyst entry salary?"},
    )
    assert transient.status_code == 503
    assert fake_conn.rag_cache == {}

    # Valid Gemini REST payload verifies x-goog-api-key header + response extraction
    captured_headers: list[dict[str, str]] = []

    def _ok_gemini(request: httpx.Request) -> httpx.Response:
        captured_headers.append(dict(request.headers))
        assert "live-key-value" not in str(request.url)
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [{"text": "Median salary is 5.0 LPA [chunk_da_roi_self]."}]
                        }
                    }
                ]
            },
        )

    ok_llm = GeminiAdvisorProvider(
        api_key="live-key-value",
        transport=httpx.MockTransport(_ok_gemini),
    )
    app.dependency_overrides[get_advisor_llm] = lambda: ok_llm
    ok_resp = client.post(
        "/api/v1/advisor/query",
        json={"question": "What is the Data Analyst entry salary?"},
    )
    assert ok_resp.status_code == 200
    assert ok_resp.json()["refused"] is False
    assert captured_headers[0]["x-goog-api-key"] == "live-key-value"
