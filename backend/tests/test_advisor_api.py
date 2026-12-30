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
    USER_FALLBACK_RATE_LIMITED,
    USER_FALLBACK_UNAVAILABLE,
    AdvisorUnavailableError,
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

    model_name = "stub-gemini-3.5-flash-lite"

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


def test_advisor_strict_refusal_on_low_similarity_and_bad_citations(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Refuse when similarity < 0.65 (without caching gate refusal) or bad citations."""
    assert SIMILARITY_THRESHOLD == 0.65
    fake_conn = FakeRagConnection(_sample_rag_chunks())
    limiter = AdvisorRateLimiter()
    stub_llm = StubLlmProvider("Unverified claim without bracket citation.")

    app.dependency_overrides[get_db] = lambda: fake_conn
    app.dependency_overrides[get_advisor_rate_limiter] = lambda: limiter
    app.dependency_overrides[get_advisor_embedder] = lambda: StubEmbeddingProvider()
    app.dependency_overrides[get_advisor_llm] = lambda: stub_llm
    client = TestClient(app)

    # 1. Unanswerable topic -> zero chunks >= 0.65 -> refuses without calling LLM or caching
    caplog.clear()
    with caplog.at_level("INFO"):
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
    assert fake_conn.rag_cache == {}
    assert "RAG retrieval telemetry:" in caplog.text
    assert "top_similarity=none" in caplog.text
    assert "threshold=0.65" in caplog.text
    assert "cached=false" in caplog.text
    assert "MBBS cutoff" not in caplog.text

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


def test_advisor_missing_key_and_transient_llm_failure_return_503_without_caching(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Missing LLM_API_KEY or transient HTTP failures return 503 with safe fallback & logs."""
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

    # Query embedder sends x-goog-api-key header, L2-normalizes 768-d output, uses RETRIEVAL_QUERY
    captured_embed_requests: list[tuple[str, dict[str, str], dict[str, Any]]] = []

    def _ok_embed(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        captured_embed_requests.append((str(request.url), dict(request.headers), body))
        return httpx.Response(200, json={"embedding": {"values": [0.25] * EMBEDDING_DIMENSION}})

    ok_embedder = GeminiQueryEmbeddingProvider(
        api_key="live-embed-key",
        transport=httpx.MockTransport(_ok_embed),
    )
    embed_vec = ok_embedder.embed_text("salary question")
    assert len(embed_vec) == EMBEDDING_DIMENSION
    assert abs(math.sqrt(sum(val * val for val in embed_vec)) - 1.0) < 1e-6
    embed_url, embed_headers, embed_body = captured_embed_requests[0]
    assert "gemini-embedding-001:embedContent" in embed_url
    assert "key=" not in embed_url
    assert "live-embed-key" not in embed_url
    assert embed_headers["x-goog-api-key"] == "live-embed-key"
    assert embed_body["taskType"] == "RETRIEVAL_QUERY"
    assert embed_body["outputDimensionality"] == 768

    # Query embedder HTTP 404 logs model + status without leaking API key
    failing_embedder = GeminiQueryEmbeddingProvider(
        api_key="live-embed-key",
        transport=httpx.MockTransport(lambda _req: httpx.Response(404, json={"error": "gone"})),
    )
    caplog.clear()
    with (
        caplog.at_level("WARNING"),
        pytest.raises(AdvisorUnavailableError, match=USER_FALLBACK_UNAVAILABLE),
    ):
        failing_embedder.embed_text("salary question")
    assert "gemini-embedding-001" in caplog.text
    assert "status=404" in caplog.text
    assert "live-embed-key" not in caplog.text

    # Transient Gemini HTTP 500 during synthesis -> 503 with user-friendly fallback, not cached
    failing_llm = GeminiAdvisorProvider(
        api_key="live-key-value",
        transport=httpx.MockTransport(lambda _req: httpx.Response(500, json={"error": "upstream"})),
    )
    app.dependency_overrides[get_advisor_embedder] = lambda: StubEmbeddingProvider()
    app.dependency_overrides[get_advisor_llm] = lambda: failing_llm

    caplog.clear()
    with caplog.at_level("WARNING"):
        transient = client.post(
            "/api/v1/advisor/query",
            json={"question": "What is the Data Analyst entry salary?"},
        )
    assert transient.status_code == 503
    assert transient.json()["detail"] == USER_FALLBACK_UNAVAILABLE
    assert "gemini-3.5-flash-lite" in caplog.text
    assert "status=500" in caplog.text
    assert "live-key-value" not in caplog.text
    assert fake_conn.rag_cache == {}

    # Upstream HTTP 429 returns rate-limit fallback message safely
    rate_limited_llm = GeminiAdvisorProvider(
        api_key="live-key-value",
        transport=httpx.MockTransport(lambda _req: httpx.Response(429, json={"error": "quota"})),
    )
    app.dependency_overrides[get_advisor_llm] = lambda: rate_limited_llm
    caplog.clear()
    with caplog.at_level("WARNING"):
        limited_resp = client.post(
            "/api/v1/advisor/query",
            json={"question": "What is the Data Analyst entry salary?"},
        )
    assert limited_resp.status_code == 503
    assert limited_resp.json()["detail"] == USER_FALLBACK_RATE_LIMITED
    assert "status=429" in caplog.text
    assert "live-key-value" not in caplog.text

    # Valid Gemini 3.5 REST payload: header auth, no deprecated params, thought parts filtered
    captured_requests: list[tuple[str, dict[str, str], dict[str, Any]]] = []

    def _ok_gemini(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        captured_requests.append((str(request.url), dict(request.headers), body))
        assert "live-key-value" not in str(request.url)
        assert "key=" not in str(request.url)
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"text": "internal thought trace", "thought": True},
                                {"text": "Median salary is 5.0 LPA [chunk_da_roi_self]."},
                            ]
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
    caplog.clear()
    secret_question = "UNIQUE_PRIVATE_USER_QUESTION_SALARY?"
    with caplog.at_level("INFO"):
        ok_resp = client.post(
            "/api/v1/advisor/query",
            json={"question": secret_question},
        )
    assert ok_resp.status_code == 200
    assert ok_resp.json()["refused"] is False
    assert ok_resp.json()["answer"] == "Median salary is 5.0 LPA [chunk_da_roi_self]."
    assert "internal thought trace" not in ok_resp.json()["answer"]

    gen_url, gen_headers, gen_body = captured_requests[0]
    assert "gemini-3.5-flash-lite:generateContent" in gen_url
    assert gen_headers["x-goog-api-key"] == "live-key-value"
    gen_config = gen_body["generationConfig"]
    assert gen_config["maxOutputTokens"] >= 1024
    for deprecated_key in ("temperature", "topP", "topK", "presencePenalty", "frequencyPenalty"):
        assert deprecated_key not in gen_config
    assert gen_body["contents"][-1]["role"] == "user"

    # Safe telemetry logged without user question text or API keys
    assert "RAG retrieval telemetry:" in caplog.text
    assert "top_similarity=" in caplog.text
    assert "threshold=0.65" in caplog.text
    assert "chunks_matched=1" in caplog.text
    assert "refused=false" in caplog.text
    assert "cached=false" in caplog.text
    assert secret_question not in caplog.text
    assert "live-key-value" not in caplog.text

    # Repeat normalized query logs cache hit without leaking question text
    caplog.clear()
    with caplog.at_level("INFO"):
        cached_resp = client.post(
            "/api/v1/advisor/query",
            json={"question": secret_question.lower()},
        )
    assert cached_resp.status_code == 200
    assert cached_resp.json()["cached"] is True
    assert "RAG cache hit:" in caplog.text
    assert "cached=true" in caplog.text
    assert secret_question.lower() not in caplog.text
