"""Offline unit tests for PathPulse RAG chunking, embeddings, and pgvector upsert loader."""

from __future__ import annotations

import json
import math
from typing import Any
from unittest.mock import MagicMock

import httpx
import pytest

from pipeline.scripts import embed_chunks
from pipeline.scripts.embed_chunks import (
    EMBEDDING_DIMENSION,
    DeterministicHashEmbeddingProvider,
    GeminiEmbeddingProvider,
    build_knowledge_chunks,
    chunk_text,
    embed_and_load,
    format_pgvector_literal,
    main,
    upsert_knowledge_chunks,
    validate_embedding_vector,
)
from pipeline.scripts.load_db import LoadError
from pipeline.scripts.validate import DEFAULT_RAW_DIR


def test_chunk_text_and_vector_validation_guards() -> None:
    """Verify word-boundary chunking, 768-d validation, and finite vector literal formatting."""
    assert chunk_text("   ") == []
    assert chunk_text("Short factual text.") == ["Short factual text."]

    long_text = " ".join([f"token{i}" for i in range(180)])
    parts = chunk_text(long_text, max_chars=250, overlap_chars=40)
    assert len(parts) >= 4
    assert all(len(part) <= 250 for part in parts)

    with pytest.raises(ValueError, match="max_chars"):
        chunk_text("abc", max_chars=0)
    with pytest.raises(ValueError, match="overlap_chars"):
        chunk_text("abc", max_chars=100, overlap_chars=100)

    valid_vec = [0.01] * EMBEDDING_DIMENSION
    literal = format_pgvector_literal(valid_vec)
    assert literal.startswith("[0.01000000,") and literal.endswith("]")

    with pytest.raises(ValueError, match="768-d"):
        validate_embedding_vector([0.1, 0.2])
    with pytest.raises(ValueError, match="non-finite"):
        validate_embedding_vector([math.nan] + [0.0] * (EMBEDDING_DIMENSION - 1))


def test_deterministic_and_gemini_embedding_providers(caplog: pytest.LogCaptureFixture) -> None:
    """Verify offline deterministic embeddings, Gemini L2 normalization, headers, and retries."""
    offline_provider = DeterministicHashEmbeddingProvider()
    vec1 = offline_provider.embed_text("Data Analyst SQL salary", task_type="RETRIEVAL_DOCUMENT")
    vec2 = offline_provider.embed_text("Data Analyst SQL salary", task_type="RETRIEVAL_QUERY")
    assert len(vec1) == EMBEDDING_DIMENSION
    assert vec1 == vec2
    norm = math.sqrt(sum(val * val for val in vec1))
    assert abs(norm - 1.0) < 1e-4

    with pytest.raises(LoadError, match="LLM_API_KEY"):
        GeminiEmbeddingProvider(api_key="your-llm-api-key-here")

    captured_requests: list[tuple[str, dict[str, str], dict[str, Any]]] = []

    def _mock_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        captured_requests.append((str(request.url), dict(request.headers), body))
        return httpx.Response(
            200,
            json={"embedding": {"values": [0.25] * EMBEDDING_DIMENSION}},
        )

    provider = GeminiEmbeddingProvider(
        api_key="test-secret-key",
        transport=httpx.MockTransport(_mock_handler),
    )
    vec = provider.embed_text("B.Tech CSE fees", task_type="RETRIEVAL_DOCUMENT")
    assert len(vec) == EMBEDDING_DIMENSION
    vec_norm = math.sqrt(sum(val * val for val in vec))
    assert abs(vec_norm - 1.0) < 1e-6
    assert len(captured_requests) == 1
    url, headers, body = captured_requests[0]
    assert "gemini-embedding-001:embedContent" in url
    assert "key=" not in url
    assert "test-secret-key" not in url
    assert headers["x-goog-api-key"] == "test-secret-key"
    assert body["taskType"] == "RETRIEVAL_DOCUMENT"
    assert body["outputDimensionality"] == 768

    # Zero-norm vector from API must be rejected cleanly
    zero_provider = GeminiEmbeddingProvider(
        api_key="test-secret-key",
        transport=httpx.MockTransport(
            lambda _req: httpx.Response(200, json={"embedding": {"values": [0.0] * 768}})
        ),
    )
    with pytest.raises(LoadError, match="zero-norm"):
        zero_provider.embed_text("zero vector", task_type="RETRIEVAL_DOCUMENT")

    # Retry with exponential backoff on 429 (honoring Retry-After), 503, and 500
    sleeps: list[float] = []
    attempts = [0]

    def _flaky_handler(_request: httpx.Request) -> httpx.Response:
        attempts[0] += 1
        if attempts[0] == 1:
            return httpx.Response(429, headers={"Retry-After": "2"}, json={"error": "quota"})
        if attempts[0] == 2:
            return httpx.Response(503, json={"error": "busy"})
        if attempts[0] == 3:
            return httpx.Response(500, json={"error": "transient"})
        return httpx.Response(200, json={"embedding": {"values": [0.5] * EMBEDDING_DIMENSION}})

    retrying_provider = GeminiEmbeddingProvider(
        api_key="test-secret-key",
        max_retries=3,
        base_backoff_seconds=1.0,
        sleep_fn=sleeps.append,
        transport=httpx.MockTransport(_flaky_handler),
    )
    caplog.clear()
    with caplog.at_level("WARNING"):
        retried_vec = retrying_provider.embed_text("retry query", task_type="RETRIEVAL_DOCUMENT")
    assert attempts[0] == 4
    assert sleeps == [2.0, 2.0, 4.0]
    assert abs(math.sqrt(sum(val * val for val in retried_vec)) - 1.0) < 1e-6
    assert "test-secret-key" not in caplog.text
    assert "gemini-embedding-001" in caplog.text

    # Non-retryable 404 fails immediately without sleeping and logs model + status safely
    not_found_sleeps: list[float] = []
    failing_provider = GeminiEmbeddingProvider(
        api_key="test-secret-key",
        sleep_fn=not_found_sleeps.append,
        transport=httpx.MockTransport(lambda _req: httpx.Response(404, json={"error": "missing"})),
    )
    caplog.clear()
    with caplog.at_level("WARNING"), pytest.raises(LoadError, match="HTTP 404"):
        failing_provider.embed_text("query", task_type="RETRIEVAL_QUERY")
    assert not_found_sleeps == []
    assert "gemini-embedding-001" in caplog.text
    assert "status=404" in caplog.text
    assert "test-secret-key" not in caplog.text


def test_build_chunks_dry_run_and_upsert_with_cache_purge(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Verify chunk provenance, --dry-run --offline CLI, and parameterized SQL + cache purge."""
    provider = DeterministicHashEmbeddingProvider()
    chunks = build_knowledge_chunks(raw_dir=DEFAULT_RAW_DIR, provider=provider)
    assert len(chunks) >= 18
    assert any(chunk.chunk_id == "chunk_role_data_analyst_overview" for chunk in chunks)
    assert any(chunk.chunk_id == "chunk_role_data_analyst_momentum" for chunk in chunks)
    assert all(chunk.source_url.startswith("https://") for chunk in chunks)
    assert all(chunk.is_mock is False for chunk in chunks)
    assert all(len(chunk.embedding) == EMBEDDING_DIMENSION for chunk in chunks)

    create_engine_mock = MagicMock()
    monkeypatch.setattr(embed_chunks, "create_engine", create_engine_mock)

    summary = embed_and_load(raw_dir=DEFAULT_RAW_DIR, dry_run=True, offline=True)
    assert summary.dry_run is True
    assert summary.chunk_count == len(chunks)
    assert summary.cache_purged is False
    create_engine_mock.assert_not_called()

    exit_code = main(["--raw-dir", str(DEFAULT_RAW_DIR), "--dry-run", "--offline"])
    out = capsys.readouterr().out
    assert exit_code == 0
    assert "DRY RUN PASSED:" in out

    executed: list[tuple[str, Any]] = []
    mock_conn = MagicMock()

    def _record_execute(stmt: Any, params: Any = None) -> None:
        executed.append((str(stmt), params))

    mock_conn.execute.side_effect = _record_execute
    pruned_default = upsert_knowledge_chunks(mock_conn, chunks, purge_cache=True)
    assert pruned_default == 0
    assert len(executed) == 2
    assert "INSERT INTO knowledge_chunks" in executed[0][0]
    assert "CAST(:embedding AS vector)" in executed[0][0]
    assert ":embedding::vector" not in executed[0][0]
    assert "DELETE FROM rag_cache" in executed[1][0]

    # Full-corpus prune_stale=True deletes superseded un-split IDs and reports pruned count
    pruned_executed: list[tuple[str, Any]] = []
    prune_conn = MagicMock()

    def _record_prune_execute(stmt: Any, params: Any = None) -> MagicMock:
        pruned_executed.append((str(stmt), params))
        result = MagicMock()
        result.rowcount = 1 if "DELETE FROM knowledge_chunks" in str(stmt) else 0
        return result

    prune_conn.execute.side_effect = _record_prune_execute
    pruned_count = upsert_knowledge_chunks(prune_conn, chunks, purge_cache=True, prune_stale=True)
    assert pruned_count == 1
    assert len(pruned_executed) == 3
    assert "INSERT INTO knowledge_chunks" in pruned_executed[0][0]
    assert (
        "DELETE FROM knowledge_chunks WHERE NOT (chunk_id = ANY(:chunk_ids))"
        in pruned_executed[1][0]
    )
    assert pruned_executed[1][1] == {"chunk_ids": [chunk.chunk_id for chunk in chunks]}
    assert "DELETE FROM rag_cache" in pruned_executed[2][0]

    # Empty chunk list with prune_stale=True must be rejected safely without touching DB
    empty_conn = MagicMock()
    with pytest.raises(ValueError, match="empty chunk list"):
        upsert_knowledge_chunks(empty_conn, [], purge_cache=True, prune_stale=True)
    empty_conn.execute.assert_not_called()


def test_embed_chunks_edge_cases_and_cli_error_paths(
    tmp_path: Any,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Cover uncovered validation, retry, env-resolution, live-engine, and CLI error branches."""
    from datetime import date

    from pydantic import ValidationError as PydanticValidationError

    from pipeline.scripts.embed_chunks import (
        KnowledgeChunkRecord,
        _compute_retry_delay,
        _l2_normalize,
        _load_json_array,
        resolve_embedding_provider,
    )

    # 1. KnowledgeChunkRecord rejects blank strings
    with pytest.raises(PydanticValidationError, match="non-empty"):
        KnowledgeChunkRecord(
            chunk_id="   ",
            node_id=None,
            title="Valid Title",
            content="Valid content.",
            embedding=[0.01] * EMBEDDING_DIMENSION,
            source_url="https://example.com",
            collected_at=date(2026, 2, 1),
            is_mock=False,
        )

    # 2. _compute_retry_delay falls back on non-numeric or negative Retry-After
    bad_date_resp = httpx.Response(429, headers={"Retry-After": "Wed, 21 Oct 2026 07:28:00 GMT"})
    assert _compute_retry_delay(bad_date_resp, attempt=1, base_backoff_seconds=1.0) == 2.0
    neg_resp = httpx.Response(429, headers={"Retry-After": "-5"})
    assert _compute_retry_delay(neg_resp, attempt=0, base_backoff_seconds=1.5) == 1.5

    # 3. Zero-norm helper and punctuation-only deterministic hash fallback
    unit = _l2_normalize([0.0] * EMBEDDING_DIMENSION)
    assert unit[0] == 1.0 and sum(unit[1:]) == 0.0
    empty_vec = DeterministicHashEmbeddingProvider().embed_text(
        "!!! ???", task_type="RETRIEVAL_QUERY"
    )
    assert len(empty_vec) == EMBEDDING_DIMENSION
    assert abs(math.sqrt(sum(v * v for v in empty_vec)) - 1.0) < 1e-6

    # 4. Constructor parameter guards
    with pytest.raises(ValueError, match="max_retries"):
        GeminiEmbeddingProvider(api_key="valid-key", max_retries=-1)
    with pytest.raises(ValueError, match="base_backoff_seconds"):
        GeminiEmbeddingProvider(api_key="valid-key", base_backoff_seconds=-0.5)

    # 5. Network ConnectError raises LoadError without leaking API key
    def _network_fail(_request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused")

    net_provider = GeminiEmbeddingProvider(
        api_key="super-secret-net-key",
        transport=httpx.MockTransport(_network_fail),
    )
    caplog.clear()
    with caplog.at_level("WARNING"), pytest.raises(LoadError, match="ConnectError"):
        net_provider.embed_text("network test", task_type="RETRIEVAL_DOCUMENT")
    assert "super-secret-net-key" not in caplog.text

    # 6. Missing embedding.values in JSON payload raises LoadError
    bad_payload_provider = GeminiEmbeddingProvider(
        api_key="valid-key",
        transport=httpx.MockTransport(lambda _req: httpx.Response(200, json={"embedding": {}})),
    )
    with pytest.raises(LoadError, match="missing `embedding.values`"):
        bad_payload_provider.embed_text("bad json", task_type="RETRIEVAL_DOCUMENT")

    # 7. _load_json_array rejects non-array JSON files
    bad_json_file = tmp_path / "not_array.json"
    bad_json_file.write_text('{"key": "value"}', encoding="utf-8")
    with pytest.raises(LoadError, match="Expected JSON array"):
        _load_json_array(bad_json_file)

    # 8. resolve_embedding_provider loads key & model from env_file
    env_file = tmp_path / ".env"
    env_file.write_text(
        "LLM_API_KEY=env-test-key\nLLM_EMBEDDING_MODEL=gemini-embedding-001\n",
        encoding="utf-8",
    )
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    monkeypatch.delenv("LLM_EMBEDDING_MODEL", raising=False)
    resolved = resolve_embedding_provider(offline=False, env_file=env_file)
    assert isinstance(resolved, GeminiEmbeddingProvider)

    # 9. embed_and_load live-engine path commits, prunes, purges cache, and disposes engine
    mock_conn = MagicMock()
    exec_result = MagicMock()
    exec_result.rowcount = 2
    mock_conn.execute.return_value = exec_result

    mock_engine = MagicMock()
    mock_engine.begin.return_value.__enter__.return_value = mock_conn
    monkeypatch.setattr(embed_chunks, "resolve_database_url", lambda _url: "postgresql+psycopg://x")
    monkeypatch.setattr(embed_chunks, "create_engine", lambda *_a, **_kw: mock_engine)

    live_summary = embed_and_load(
        raw_dir=DEFAULT_RAW_DIR,
        dry_run=False,
        offline=True,
    )
    assert live_summary.dry_run is False
    assert live_summary.cache_purged is True
    assert live_summary.pruned_chunks == 2
    mock_engine.dispose.assert_called_once()

    # 10. CLI returns exit code 1 cleanly when embed_and_load raises LoadError
    def _boom(**_kwargs: Any) -> Any:
        raise LoadError("simulated failure")

    monkeypatch.setattr(embed_chunks, "embed_and_load", _boom)
    assert main(["--dry-run", "--offline"]) == 1
    assert "EMBED CHUNKS FAILED" in capsys.readouterr().err
