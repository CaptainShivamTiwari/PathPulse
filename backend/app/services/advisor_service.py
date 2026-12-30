"""Citation-locked RAG Career Advisor service with pgvector retrieval and rag_cache TTL."""

from __future__ import annotations

import hashlib
import json
import logging
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Protocol, cast

import httpx
from pipeline.scripts.embed_chunks import (
    DEFAULT_GEMINI_EMBEDDING_MODEL,
    EMBEDDING_DIMENSION,
    GEMINI_API_BASE,
    EmbeddingProvider,
    TaskType,
    format_pgvector_literal,
    l2_normalize_embedding,
)
from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.config import Settings, is_configured_api_key
from app.core.rate_limit import AdvisorRateLimiter, advisor_rate_limiter
from app.models.schemas import (
    AdvisorCitationItem,
    AdvisorQueryRequest,
    AdvisorQueryResponse,
)

SIMILARITY_THRESHOLD = 0.65
TOP_K_CHUNKS = 5
CACHE_TTL_DAYS = 7
DEFAULT_LLM_MODEL = "gemini-3.5-flash-lite"
MIN_MAX_OUTPUT_TOKENS = 1024

REFUSAL_MESSAGE = (
    "This specific information is not yet verified in the PathPulse database, "
    "so I cannot provide an estimate without guessing."
)
USER_FALLBACK_RATE_LIMITED = (
    "The AI Advisor is temporarily rate-limited by the upstream AI service. "
    "Please try again in a few moments."
)
USER_FALLBACK_UNAVAILABLE = (
    "The AI Advisor is temporarily unavailable due to an upstream AI service issue. "
    "Please try again later."
)

logger = logging.getLogger(__name__)

_CITATION_PATTERN = re.compile(r"\[([A-Za-z0-9_.:-]+)\]")

FETCH_RAG_CACHE_SQL = text("""
    SELECT cache_key, answer, citations, refused, model_name, expires_at
    FROM rag_cache
    WHERE cache_key = :cache_key AND expires_at > now()
    LIMIT 1
""")

UPSERT_RAG_CACHE_SQL = text("""
    INSERT INTO rag_cache (
        cache_key, normalized_query, answer, citations, refused, model_name, expires_at
    )
    VALUES (
        :cache_key,
        :normalized_query,
        :answer,
        CAST(:citations AS jsonb),
        :refused,
        :model_name,
        :expires_at
    )
    ON CONFLICT (cache_key) DO UPDATE SET
        normalized_query = EXCLUDED.normalized_query,
        answer = EXCLUDED.answer,
        citations = EXCLUDED.citations,
        refused = EXCLUDED.refused,
        model_name = EXCLUDED.model_name,
        created_at = now(),
        expires_at = EXCLUDED.expires_at
""")

SEARCH_KNOWLEDGE_CHUNKS_SQL = text("""
    SELECT
        chunk_id,
        node_id,
        title,
        content,
        source_url,
        collected_at,
        is_mock,
        1 - (embedding <=> CAST(:embedding AS vector)) AS similarity
    FROM knowledge_chunks
    WHERE (CAST(:node_id AS TEXT) IS NULL OR node_id = :node_id)
      AND (1 - (embedding <=> CAST(:embedding AS vector))) >= :min_similarity
    ORDER BY embedding <=> CAST(:embedding AS vector) ASC, chunk_id ASC
    LIMIT :limit
""")

FETCH_CHUNKS_MOCK_STATUS_SQL = text("""
    SELECT chunk_id, is_mock
    FROM knowledge_chunks
    WHERE chunk_id = ANY(:chunk_ids)
""")


class AdvisorUnavailableError(RuntimeError):
    """Raised when live LLM embedding or generation cannot run (mapped to HTTP 503)."""


@dataclass(frozen=True, slots=True)
class RetrievedChunk:
    """Verified knowledge chunk retrieved above cosine similarity threshold."""

    chunk_id: str
    node_id: str | None
    title: str
    content: str
    source_url: str
    collected_at: date
    is_mock: bool
    similarity: float


class AdvisorLlmProvider(Protocol):
    """Protocol for citation-locked text synthesis providers."""

    @property
    def model_name(self) -> str:
        """Identifier of the backing LLM model."""

    def generate_answer(
        self,
        *,
        question: str,
        chunks: Sequence[RetrievedChunk],
    ) -> str:
        """Generate an answer strictly grounded in `chunks` citing `[chunk_id]`."""


def _handle_gemini_http_error(
    exc: httpx.HTTPError,
    *,
    operation: str,
    model: str,
) -> AdvisorUnavailableError:
    if isinstance(exc, httpx.HTTPStatusError):
        status_code = exc.response.status_code
        logger.warning(
            "Gemini %s request failed: model=%s status=%s error=HTTPStatusError",
            operation,
            model,
            status_code,
        )
        message = USER_FALLBACK_RATE_LIMITED if status_code == 429 else USER_FALLBACK_UNAVAILABLE
        return AdvisorUnavailableError(message)
    logger.warning(
        "Gemini %s request failed: model=%s status=none error=%s",
        operation,
        model,
        type(exc).__name__,
    )
    return AdvisorUnavailableError(USER_FALLBACK_UNAVAILABLE)


class GeminiQueryEmbeddingProvider:
    """Query-time 768-d Gemini embedding client raising HTTP 503-mapped error if unconfigured."""

    def __init__(
        self,
        *,
        api_key: str,
        model: str = DEFAULT_GEMINI_EMBEDDING_MODEL,
        timeout_seconds: float = 15.0,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._api_key = api_key.strip()
        self._model = model.strip() or DEFAULT_GEMINI_EMBEDDING_MODEL
        self._timeout_seconds = timeout_seconds
        self._transport = transport

    def embed_text(
        self, text_value: str, *, task_type: TaskType = "RETRIEVAL_QUERY"
    ) -> list[float]:
        """Embed a user query into 768-d space using `x-goog-api-key` header."""
        if not is_configured_api_key(self._api_key):
            raise AdvisorUnavailableError(
                "AI Advisor embeddings are unavailable because LLM_API_KEY is not configured."
            )
        endpoint = f"{GEMINI_API_BASE}/models/{self._model}:embedContent"
        payload = {
            "content": {"parts": [{"text": text_value}]},
            "taskType": task_type,
            "outputDimensionality": EMBEDDING_DIMENSION,
        }
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": self._api_key,
        }
        try:
            with httpx.Client(timeout=self._timeout_seconds, transport=self._transport) as client:
                response = client.post(endpoint, json=payload, headers=headers)
            response.raise_for_status()
            data = response.json()
        except httpx.HTTPError as exc:
            raise _handle_gemini_http_error(exc, operation="embedding", model=self._model) from exc

        embedding_obj = data.get("embedding") if isinstance(data, Mapping) else None
        values = embedding_obj.get("values") if isinstance(embedding_obj, Mapping) else None
        if not isinstance(values, list):
            logger.warning(
                "Gemini embedding response missing values: model=%s",
                self._model,
            )
            raise AdvisorUnavailableError(USER_FALLBACK_UNAVAILABLE)
        try:
            return l2_normalize_embedding([float(val) for val in values])
        except ValueError as exc:
            logger.warning(
                "Invalid Gemini embedding vector: model=%s error=%s",
                self._model,
                type(exc).__name__,
            )
            raise AdvisorUnavailableError(USER_FALLBACK_UNAVAILABLE) from exc


class GeminiAdvisorProvider:
    """Google Gemini text generation client with strict grounding system prompt."""

    def __init__(
        self,
        *,
        api_key: str,
        model: str = DEFAULT_LLM_MODEL,
        timeout_seconds: float = 20.0,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._api_key = api_key.strip()
        self._model = model.strip() or DEFAULT_LLM_MODEL
        self._timeout_seconds = timeout_seconds
        self._transport = transport

    @property
    def model_name(self) -> str:
        """Return configured Gemini model identifier."""
        return self._model

    def generate_answer(
        self,
        *,
        question: str,
        chunks: Sequence[RetrievedChunk],
    ) -> str:
        """Synthesize a citation-locked answer from retrieved chunks via Gemini REST API."""
        if not is_configured_api_key(self._api_key):
            raise AdvisorUnavailableError(
                "AI Advisor synthesis is unavailable because LLM_API_KEY is not configured."
            )

        context_blocks = "\n\n".join(
            f"[{chunk.chunk_id}] (title={chunk.title}, node_id={chunk.node_id or 'none'}, "
            f"source_url={chunk.source_url}, collected_at={chunk.collected_at.isoformat()}):\n"
            f"{chunk.content}"
            for chunk in chunks
        )
        system_prompt = (
            "You are the PathPulse Career Intelligence Advisor.\n"
            "Rules (non-negotiable):\n"
            "1. Answer ONLY using facts explicitly stated in the Verified Database Chunks below.\n"
            "2. Cite every factual claim inline using exact bracketed IDs such as [chunk_id].\n"
            "3. Never invent fees, salaries, cutoffs, exam dates, or citations.\n"
            "4. If the chunks do not answer the question, respond verbatim with: "
            f'"{REFUSAL_MESSAGE}"'
        )
        user_prompt = f"Verified Database Chunks:\n{context_blocks}\n\nUser Question: {question}"

        endpoint = f"{GEMINI_API_BASE}/models/{self._model}:generateContent"
        payload = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {"maxOutputTokens": MIN_MAX_OUTPUT_TOKENS},
        }
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": self._api_key,
        }
        try:
            with httpx.Client(timeout=self._timeout_seconds, transport=self._transport) as client:
                response = client.post(endpoint, json=payload, headers=headers)
            response.raise_for_status()
            data = response.json()
        except httpx.HTTPError as exc:
            raise _handle_gemini_http_error(exc, operation="generation", model=self._model) from exc

        return _extract_gemini_text(data)


def _extract_gemini_text(data: object) -> str:
    if not isinstance(data, Mapping):
        raise AdvisorUnavailableError(USER_FALLBACK_UNAVAILABLE)
    candidates = data.get("candidates")
    if not isinstance(candidates, list) or not candidates:
        raise AdvisorUnavailableError(USER_FALLBACK_UNAVAILABLE)
    first = candidates[0]
    content = first.get("content") if isinstance(first, Mapping) else None
    parts = content.get("parts") if isinstance(content, Mapping) else None
    if not isinstance(parts, list):
        raise AdvisorUnavailableError(USER_FALLBACK_UNAVAILABLE)
    texts = [
        str(part["text"])
        for part in parts
        if isinstance(part, Mapping)
        and part.get("thought") is not True
        and isinstance(part.get("text"), str)
    ]
    joined = "\n".join(texts).strip()
    if not joined:
        raise AdvisorUnavailableError(USER_FALLBACK_UNAVAILABLE)
    return joined


def normalize_question(question: str) -> str:
    """Normalize advisor question text for deterministic `rag_cache` keys."""
    return re.sub(r"\s+", " ", question).strip().lower()


def build_cache_key(normalized_question: str, node_id: str | None) -> str:
    """Compute SHA-256 `rag_cache` key scoped by normalized question and optional `node_id`."""
    raw_key = f"{node_id or '*'}::{normalized_question}"
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


def verify_and_lock_citations(
    raw_answer: str,
    retrieved_chunks: Sequence[RetrievedChunk],
) -> tuple[str, list[AdvisorCitationItem], bool, bool]:
    """Enforce strict citation locking against retrieved chunks (>= 0.65 similarity)."""
    cleaned = raw_answer.strip()
    if not cleaned or REFUSAL_MESSAGE in cleaned:
        return REFUSAL_MESSAGE, [], True, False

    retrieved_by_id = {chunk.chunk_id: chunk for chunk in retrieved_chunks}
    cited_tokens = _CITATION_PATTERN.findall(cleaned)
    if not cited_tokens:
        return REFUSAL_MESSAGE, [], True, False

    if any(token not in retrieved_by_id for token in cited_tokens):
        return REFUSAL_MESSAGE, [], True, False

    ordered_ids = list(dict.fromkeys(cited_tokens))
    citations = [
        AdvisorCitationItem(
            chunk_id=retrieved_by_id[cid].chunk_id,
            node_id=retrieved_by_id[cid].node_id,
            title=retrieved_by_id[cid].title,
            source_url=retrieved_by_id[cid].source_url,
            collected_at=retrieved_by_id[cid].collected_at,
        )
        for cid in ordered_ids
    ]
    has_mock = any(retrieved_by_id[cid].is_mock for cid in ordered_ids)
    return cleaned, citations, False, has_mock


def _parse_cached_citations(raw_citations: object) -> list[AdvisorCitationItem]:
    if isinstance(raw_citations, str):
        raw_citations = json.loads(raw_citations)
    if not isinstance(raw_citations, list):
        return []
    parsed: list[AdvisorCitationItem] = []
    for item in raw_citations:
        if isinstance(item, Mapping):
            parsed.append(AdvisorCitationItem.model_validate(dict(item)))
    return parsed


def _resolve_cached_mock_flag(
    conn: Connection,
    citations: Sequence[AdvisorCitationItem],
    refused: bool,
) -> bool:
    if refused or not citations:
        return False
    chunk_ids = [item.chunk_id for item in citations]
    rows = conn.execute(FETCH_CHUNKS_MOCK_STATUS_SQL, {"chunk_ids": chunk_ids}).mappings().all()
    return any(bool(row["is_mock"]) for row in rows)


def _persist_rag_cache(
    conn: Connection,
    *,
    cache_key: str,
    normalized_query: str,
    answer: str,
    citations: Sequence[AdvisorCitationItem],
    refused: bool,
    model_name: str,
) -> None:
    expires_at = datetime.now(UTC) + timedelta(days=CACHE_TTL_DAYS)
    serialized_citations = [
        {
            "chunk_id": item.chunk_id,
            "node_id": item.node_id,
            "title": item.title,
            "source_url": item.source_url,
            "collected_at": item.collected_at.isoformat(),
        }
        for item in citations
    ]
    conn.execute(
        UPSERT_RAG_CACHE_SQL,
        {
            "cache_key": cache_key,
            "normalized_query": normalized_query,
            "answer": answer,
            "citations": json.dumps(serialized_citations),
            "refused": refused,
            "model_name": model_name,
            "expires_at": expires_at,
        },
    )
    conn.commit()


def _retrieve_matching_chunks(
    conn: Connection,
    *,
    query_vector: Sequence[float],
    node_id: str | None,
    min_similarity: float = SIMILARITY_THRESHOLD,
) -> list[RetrievedChunk]:
    vector_literal = format_pgvector_literal(query_vector)
    rows = (
        conn.execute(
            SEARCH_KNOWLEDGE_CHUNKS_SQL,
            {
                "embedding": vector_literal,
                "node_id": node_id,
                "min_similarity": min_similarity,
                "limit": TOP_K_CHUNKS,
            },
        )
        .mappings()
        .all()
    )
    return [
        RetrievedChunk(
            chunk_id=str(row["chunk_id"]),
            node_id=str(row["node_id"]) if row["node_id"] is not None else None,
            title=str(row["title"]),
            content=str(row["content"]),
            source_url=str(row["source_url"]),
            collected_at=cast(date, row["collected_at"]),
            is_mock=bool(row["is_mock"]),
            similarity=float(cast(float | int | str, row["similarity"])),
        )
        for row in rows
    ]


def query_advisor(
    conn: Connection,
    payload: AdvisorQueryRequest,
    *,
    embedding_provider: EmbeddingProvider,
    llm_provider: AdvisorLlmProvider,
    rate_limiter: AdvisorRateLimiter = advisor_rate_limiter,
    similarity_threshold: float = SIMILARITY_THRESHOLD,
) -> AdvisorQueryResponse:
    """Execute cache lookup, pgvector retrieval, citation-locked synthesis, and TTL caching."""
    normalized = normalize_question(payload.question)
    cache_key = build_cache_key(normalized, payload.node_id)

    cached_row = conn.execute(FETCH_RAG_CACHE_SQL, {"cache_key": cache_key}).mappings().first()
    if cached_row is not None:
        cached_refused = bool(cached_row["refused"])
        cached_citations = _parse_cached_citations(cached_row["citations"])
        cached_mock = _resolve_cached_mock_flag(conn, cached_citations, cached_refused)
        logger.info(
            "RAG cache hit: model=%s citations=%d refused=%s cached=true",
            str(cached_row["model_name"]),
            len(cached_citations),
            str(cached_refused).lower(),
        )
        return AdvisorQueryResponse(
            answer=str(cached_row["answer"]),
            refused=cached_refused,
            cached=True,
            citations=cached_citations,
            has_mock_data=cached_mock,
        )

    query_vector = embedding_provider.embed_text(payload.question, task_type="RETRIEVAL_QUERY")
    retrieved = _retrieve_matching_chunks(
        conn,
        query_vector=query_vector,
        node_id=payload.node_id,
        min_similarity=similarity_threshold,
    )

    if not retrieved:
        logger.info(
            "RAG retrieval telemetry: top_similarity=none threshold=%.2f "
            "chunks_matched=0 refused=true cached=false",
            similarity_threshold,
        )
        return AdvisorQueryResponse(
            answer=REFUSAL_MESSAGE,
            refused=True,
            cached=False,
            citations=[],
            has_mock_data=False,
        )

    top_similarity = round(max(chunk.similarity for chunk in retrieved), 4)
    rate_limiter.check_global_daily_budget()
    raw_answer = llm_provider.generate_answer(question=payload.question, chunks=retrieved)
    rate_limiter.record_global_llm_call()

    final_answer, citations, refused, has_mock = verify_and_lock_citations(raw_answer, retrieved)
    logger.info(
        "RAG retrieval telemetry: top_similarity=%.4f threshold=%.2f "
        "chunks_matched=%d refused=%s cached=false",
        top_similarity,
        similarity_threshold,
        len(retrieved),
        str(refused).lower(),
    )
    _persist_rag_cache(
        conn,
        cache_key=cache_key,
        normalized_query=normalized,
        answer=final_answer,
        citations=citations,
        refused=refused,
        model_name=llm_provider.model_name,
    )
    return AdvisorQueryResponse(
        answer=final_answer,
        refused=refused,
        cached=False,
        citations=citations,
        has_mock_data=has_mock,
    )


def get_query_embedding_provider(settings: Settings) -> EmbeddingProvider:
    """Build default query-time Gemini embedding provider from app settings."""
    return GeminiQueryEmbeddingProvider(
        api_key=settings.llm_api_key,
        model=settings.llm_embedding_model,
    )


def get_advisor_llm_provider(settings: Settings) -> AdvisorLlmProvider:
    """Build default Gemini advisor LLM provider from app settings."""
    return GeminiAdvisorProvider(
        api_key=settings.llm_api_key,
        model=settings.llm_model,
    )
