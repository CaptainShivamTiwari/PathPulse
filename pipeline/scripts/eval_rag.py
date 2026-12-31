"""Golden 20-question RAG evaluation runner for PathPulse AI Career Advisor."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
from collections.abc import Mapping, Sequence
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any, Literal, cast

from fastapi.testclient import TestClient
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer
from sqlalchemy import create_engine

from app.api.v1 import (
    get_advisor_embedder,
    get_advisor_llm,
    get_advisor_rate_limiter,
)
from app.core.config import get_settings
from app.core.db import get_db
from app.core.rate_limit import AdvisorRateLimiter
from app.main import app
from app.models.schemas import AdvisorQueryResponse
from app.services.advisor_service import (
    REFUSAL_MESSAGE,
    AdvisorLlmProvider,
    RetrievedChunk,
)
from pipeline.scripts.embed_chunks import (
    EMBEDDING_DIMENSION,
    EmbeddingProvider,
    KnowledgeChunkRecord,
    TaskType,
    build_knowledge_chunks,
    validate_embedding_vector,
)
from pipeline.scripts.load_db import LoadError, resolve_database_url
from pipeline.scripts.validate import DEFAULT_RAW_DIR

DEFAULT_GOLDEN_CASES_PATH = Path(__file__).resolve().parents[1] / "eval" / "rag_golden_20.json"
DEFAULT_MIN_CITATION_ADHERENCE_PCT = 95.0
DEFAULT_MIN_REFUSAL_RATE_PCT = 100.0

_STOP_WORDS = frozenset(
    {
        "what",
        "which",
        "when",
        "where",
        "who",
        "how",
        "is",
        "are",
        "was",
        "were",
        "the",
        "a",
        "an",
        "in",
        "on",
        "for",
        "of",
        "to",
        "and",
        "or",
        "by",
        "with",
        "at",
        "from",
        "into",
        "as",
        "do",
        "does",
        "can",
        "be",
        "its",
        "their",
        "this",
        "that",
        "these",
        "those",
        "listed",
        "used",
        "held",
        "covered",
        "included",
        "much",
        "many",
    }
)
_INLINE_CITATION_RE = re.compile(r"\[([A-Za-z0-9_.:-]+)\]")


class GoldenRagCase(BaseModel):
    """Single golden RAG evaluation prompt with provenance metadata."""

    model_config = ConfigDict(extra="forbid")

    case_id: str = Field(min_length=1, max_length=64)
    category: Literal["grounded", "unanswerable"]
    question: str = Field(min_length=1, max_length=1000)
    node_id: str | None = Field(default=None, max_length=128)
    expected_refused: bool
    expected_node_ids: list[str] = Field(default_factory=list)
    expected_chunk_ids: list[str] = Field(default_factory=list)
    required_fact_keywords: list[str] = Field(default_factory=list)
    source_url: str = Field(min_length=1)
    collected_at: date
    is_mock: bool

    @field_validator("case_id", "question", "source_url")
    @classmethod
    def _validate_non_blank(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Field must be a non-empty string.")
        return stripped


class GoldenRagDataset(BaseModel):
    """Validated golden RAG dataset (at least 20 cases: >=15 grounded + >=5 unanswerable)."""

    model_config = ConfigDict(extra="forbid")

    eval_version: str = Field(min_length=1)
    description: str = Field(min_length=1)
    cases: list[GoldenRagCase]

    @field_validator("cases")
    @classmethod
    def _validate_case_counts(cls, cases: list[GoldenRagCase]) -> list[GoldenRagCase]:
        seen_ids: set[str] = set()
        for case in cases:
            if case.case_id in seen_ids:
                raise ValueError(f"Duplicate case_id in golden RAG dataset: {case.case_id}")
            seen_ids.add(case.case_id)
        grounded = [case for case in cases if case.category == "grounded"]
        unanswerable = [case for case in cases if case.category == "unanswerable"]
        if len(cases) < 20 or len(grounded) < 15 or len(unanswerable) < 5:
            raise ValueError(
                "Golden RAG dataset must contain at least 20 cases "
                "(>=15 grounded + >=5 unanswerable)."
            )
        for case in grounded:
            if case.expected_refused:
                raise ValueError(f"Grounded case {case.case_id} cannot expect refusal.")
            if not case.expected_chunk_ids:
                raise ValueError(f"Grounded case {case.case_id} must list expected_chunk_ids.")
        for case in unanswerable:
            if not case.expected_refused:
                raise ValueError(f"Unanswerable case {case.case_id} must expect refusal.")
        return cases


class RagCaseResult(BaseModel):
    """Per-question evaluation outcome."""

    model_config = ConfigDict(extra="forbid")

    case_id: str
    category: Literal["grounded", "unanswerable"]
    status_code: int
    passed: bool
    refused: bool
    citation_count: int
    cited_chunk_ids: list[str]
    has_mock_data: bool
    failure_reasons: list[str]


class RagEvalReport(BaseModel):
    """Aggregate pass/fail metrics for the 20-question golden RAG suite."""

    model_config = ConfigDict(extra="forbid")

    mode: Literal["offline", "live"]
    total_cases: int
    grounded_total: int
    grounded_passed: int
    grounded_citation_adherence_pct: float
    unanswerable_total: int
    unanswerable_passed: int
    unanswerable_refusal_rate_pct: float
    min_citation_adherence_pct: float
    min_refusal_rate_pct: float
    passed: bool
    results: list[RagCaseResult]


def _stem_token(token: str) -> str:
    for suffix in ("ies", "es", "s", "ed", "ing"):
        if len(token) > len(suffix) + 2 and token.endswith(suffix):
            if suffix == "ies":
                return f"{token[:-3]}y"
            return token[: -len(suffix)]
    return token


def _tokenize_text(text_value: str) -> list[str]:
    raw_tokens = re.findall(r"[a-z0-9]+", text_value.lower())
    return [_stem_token(tok) for tok in raw_tokens if tok not in _STOP_WORDS and len(tok) > 1]


def _l2_normalize(values: Sequence[float]) -> list[float]:
    norm = math.sqrt(sum(val * val for val in values))
    if norm <= 0.0:
        return [0.0 for _ in values]
    return [val / norm for val in values]


def _cosine_similarity(vec_a: Sequence[float], vec_b: Sequence[float]) -> float:
    dot = sum(a * b for a, b in zip(vec_a, vec_b, strict=True))
    norm_a = math.sqrt(sum(a * a for a in vec_a))
    norm_b = math.sqrt(sum(b * b for b in vec_b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


class OfflineCorpusEmbeddingProvider:
    """Deterministic 768-d TF-IDF + SVD + OOV-hash embedder fitted strictly on chunk texts."""

    name = "offline_corpus_tfidf_svd_768"

    def __init__(self, corpus_texts: Sequence[str]) -> None:
        if not corpus_texts:
            raise ValueError("corpus_texts must not be empty.")
        tokenized_docs = [" ".join(_tokenize_text(doc)) for doc in corpus_texts]
        self._vectorizer = TfidfVectorizer(ngram_range=(1, 2))
        tfidf_matrix = self._vectorizer.fit_transform(tokenized_docs)
        max_components = min(len(corpus_texts), tfidf_matrix.shape[1], 16)
        if max_components < 1:
            raise ValueError("Unable to fit SVD components on empty corpus vocabulary.")
        self._n_components = max_components
        self._svd = TruncatedSVD(n_components=self._n_components, random_state=42)
        self._svd.fit(tfidf_matrix)
        self._vocab: dict[str, int] = {
            str(term): int(idx) for term, idx in self._vectorizer.vocabulary_.items()
        }

    def embed_text(self, text_value: str, *, task_type: TaskType) -> list[float]:
        """Project text into 768-d space preserving OOV query energy in orthogonal buckets."""
        tokens = _tokenize_text(text_value)
        known_tokens = [tok for tok in tokens if tok in self._vocab]
        oov_tokens = [tok for tok in tokens if tok not in self._vocab]

        tfidf_vec = self._vectorizer.transform([" ".join(tokens)])
        svd_raw = self._svd.transform(tfidf_vec)[0]
        svd_list = [float(val) for val in svd_raw]
        svd_norm = _l2_normalize(svd_list)

        has_svd_signal = any(abs(val) > 1e-9 for val in svd_norm)
        if task_type == "RETRIEVAL_DOCUMENT" or not oov_tokens:
            known_ratio = 1.0 if has_svd_signal else 0.0
        else:
            known_ratio = (len(known_tokens) / len(tokens)) if has_svd_signal else 0.0

        vector = [0.0] * EMBEDDING_DIMENSION
        known_scale = math.sqrt(known_ratio)
        for idx in range(self._n_components):
            vector[idx] = svd_norm[idx] * known_scale

        oov_energy = max(0.0, 1.0 - known_ratio)
        if oov_energy > 0.0:
            oov_buckets = [0.0] * (EMBEDDING_DIMENSION - self._n_components)
            seed_tokens = oov_tokens or ["__oov_empty__"]
            for tok in seed_tokens:
                digest = hashlib.blake2b(f"oov:{tok}".encode(), digest_size=8).digest()
                raw_int = int.from_bytes(digest, "big")
                bucket = raw_int % len(oov_buckets)
                sign = 1.0 if ((raw_int >> 16) & 1) == 0 else -1.0
                oov_buckets[bucket] += sign
            norm_oov = _l2_normalize(oov_buckets)
            oov_scale = math.sqrt(oov_energy)
            for offset, val in enumerate(norm_oov):
                vector[self._n_components + offset] = val * oov_scale

        return validate_embedding_vector([round(val, 8) for val in vector])


class OfflineGroundedAdvisorProvider:
    """Deterministic citation-locked synthesis provider grounded strictly in retrieved chunks."""

    model_name = "offline-grounded-eval-v1"

    def generate_answer(
        self,
        *,
        question: str,
        chunks: Sequence[RetrievedChunk],
    ) -> str:
        """Synthesize factual sentences strictly from retrieved chunks with `[chunk_id]` tags."""
        query_tokens = set(_tokenize_text(question))
        if not chunks or not query_tokens:
            return REFUSAL_MESSAGE

        scored: list[tuple[int, float, str, RetrievedChunk]] = []
        for chunk in chunks:
            chunk_tokens = set(_tokenize_text(f"{chunk.title} {chunk.content}"))
            overlap = len(query_tokens & chunk_tokens)
            scored.append((overlap, chunk.similarity, chunk.chunk_id, chunk))
        scored.sort(key=lambda item: (-item[0], -item[1], item[2]))

        best_overlap, _, _, best_chunk = scored[0]
        if best_overlap == 0:
            return REFUSAL_MESSAGE

        return f"{best_chunk.content.strip()} [{best_chunk.chunk_id}]"


class _FakeMappingsResult:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self._rows = rows

    def all(self) -> list[dict[str, Any]]:
        return list(self._rows)

    def first(self) -> dict[str, Any] | None:
        return self._rows[0] if self._rows else None


class _FakeExecuteResult:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self._rows = rows

    def mappings(self) -> _FakeMappingsResult:
        return _FakeMappingsResult(self._rows)


class OfflineRagConnection:
    """In-memory pgvector + rag_cache simulator backed by validated KnowledgeChunkRecords."""

    def __init__(self, chunks: Sequence[KnowledgeChunkRecord]) -> None:
        self.chunks = list(chunks)
        self.rag_cache: dict[str, dict[str, Any]] = {}

    def execute(
        self, statement: Any, params: Mapping[str, Any] | None = None
    ) -> _FakeExecuteResult:
        """Execute parameterized rag_cache or pgvector knowledge_chunks queries."""
        sql = str(statement)
        bound = dict(params or {})

        if "FROM rag_cache" in sql and "WHERE cache_key = :cache_key" in sql:
            row = self.rag_cache.get(str(bound["cache_key"]))
            if row is not None and row["expires_at"] > datetime.now(UTC):
                return _FakeExecuteResult([row])
            return _FakeExecuteResult([])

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
            return _FakeExecuteResult([])

        if "FROM knowledge_chunks" in sql and "CAST(:embedding AS vector)" in sql:
            raw_vec = [float(val) for val in json.loads(str(bound["embedding"]))]
            node_filter = bound["node_id"]
            min_sim = float(bound["min_similarity"])
            limit = int(bound["limit"])
            scored: list[tuple[float, str, dict[str, Any]]] = []
            for chunk in self.chunks:
                if node_filter is not None and chunk.node_id != node_filter:
                    continue
                sim = _cosine_similarity(raw_vec, chunk.embedding)
                if sim >= min_sim:
                    scored.append(
                        (
                            sim,
                            chunk.chunk_id,
                            {
                                "chunk_id": chunk.chunk_id,
                                "node_id": chunk.node_id,
                                "title": chunk.title,
                                "content": chunk.content,
                                "source_url": chunk.source_url,
                                "collected_at": chunk.collected_at,
                                "is_mock": chunk.is_mock,
                                "similarity": sim,
                            },
                        )
                    )
            scored.sort(key=lambda item: (-item[0], item[1]))
            return _FakeExecuteResult([item[2] for item in scored[:limit]])

        if "FROM knowledge_chunks" in sql and "WHERE chunk_id = ANY(:chunk_ids)" in sql:
            requested = set(cast(Sequence[str], bound["chunk_ids"]))
            rows = [
                {"chunk_id": chunk.chunk_id, "is_mock": chunk.is_mock}
                for chunk in self.chunks
                if chunk.chunk_id in requested
            ]
            return _FakeExecuteResult(rows)

        raise AssertionError(f"Unhandled SQL in OfflineRagConnection: {sql}")

    def commit(self) -> None:
        """No-op commit matching SQLAlchemy Connection interface."""


def load_golden_dataset(path: Path = DEFAULT_GOLDEN_CASES_PATH) -> GoldenRagDataset:
    """Load and validate the 20-question golden RAG dataset."""
    raw_payload: Any = json.loads(path.read_text(encoding="utf-8"))
    return GoldenRagDataset.model_validate(raw_payload)


def _evaluate_grounded_case(
    case: GoldenRagCase,
    status_code: int,
    payload: AdvisorQueryResponse | None,
) -> RagCaseResult:
    reasons: list[str] = []
    if status_code != 200 or payload is None:
        reasons.append(f"HTTP status {status_code} != 200")
        return RagCaseResult(
            case_id=case.case_id,
            category=case.category,
            status_code=status_code,
            passed=False,
            refused=False,
            citation_count=0,
            cited_chunk_ids=[],
            has_mock_data=False,
            failure_reasons=reasons,
        )

    if payload.refused:
        reasons.append("Grounded case unexpectedly refused.")
    if not payload.citations:
        reasons.append("Grounded case returned zero citations.")

    citation_ids = [item.chunk_id for item in payload.citations]
    inline_ids = _INLINE_CITATION_RE.findall(payload.answer)
    if not inline_ids:
        reasons.append("Answer lacks inline [chunk_id] citations.")
    elif any(cid not in set(citation_ids) for cid in inline_ids):
        reasons.append("Answer cites inline [chunk_id] missing from citations[].")

    for citation in payload.citations:
        if not citation.source_url.strip():
            reasons.append(f"Citation {citation.chunk_id} missing source_url.")

    if not any(cid in set(case.expected_chunk_ids) for cid in citation_ids):
        reasons.append(
            f"Cited chunks {citation_ids} did not match expected {case.expected_chunk_ids}."
        )

    lowered_answer = payload.answer.lower()
    missing_keywords = [
        kw for kw in case.required_fact_keywords if kw.lower() not in lowered_answer
    ]
    if missing_keywords:
        reasons.append(f"Answer missing required fact keywords: {missing_keywords}.")

    return RagCaseResult(
        case_id=case.case_id,
        category=case.category,
        status_code=status_code,
        passed=len(reasons) == 0,
        refused=payload.refused,
        citation_count=len(payload.citations),
        cited_chunk_ids=citation_ids,
        has_mock_data=payload.has_mock_data,
        failure_reasons=reasons,
    )


def _evaluate_unanswerable_case(
    case: GoldenRagCase,
    status_code: int,
    payload: AdvisorQueryResponse | None,
) -> RagCaseResult:
    reasons: list[str] = []
    if status_code != 200 or payload is None:
        reasons.append(f"HTTP status {status_code} != 200")
        return RagCaseResult(
            case_id=case.case_id,
            category=case.category,
            status_code=status_code,
            passed=False,
            refused=False,
            citation_count=0,
            cited_chunk_ids=[],
            has_mock_data=False,
            failure_reasons=reasons,
        )

    if not payload.refused:
        reasons.append("Unanswerable case was not refused.")
    if payload.citations:
        reasons.append(f"Refused case returned non-empty citations: {payload.citations}.")
    if payload.has_mock_data:
        reasons.append("Refused case returned has_mock_data=True.")
    if payload.answer != REFUSAL_MESSAGE:
        reasons.append("Refused answer did not match exact REFUSAL_MESSAGE.")

    return RagCaseResult(
        case_id=case.case_id,
        category=case.category,
        status_code=status_code,
        passed=len(reasons) == 0,
        refused=payload.refused,
        citation_count=len(payload.citations),
        cited_chunk_ids=[item.chunk_id for item in payload.citations],
        has_mock_data=payload.has_mock_data,
        failure_reasons=reasons,
    )


def _run_suite_with_client(
    client: TestClient,
    dataset: GoldenRagDataset,
    *,
    mode: Literal["offline", "live"],
    min_citation_adherence_pct: float,
    min_refusal_rate_pct: float,
) -> RagEvalReport:
    results: list[RagCaseResult] = []
    for idx, case in enumerate(dataset.cases):
        response = client.post(
            "/api/v1/advisor/query",
            json={"question": case.question, "node_id": case.node_id},
            headers={"X-Forwarded-For": f"198.51.100.{idx + 10}"},
        )
        parsed: AdvisorQueryResponse | None = None
        if response.status_code == 200:
            parsed = AdvisorQueryResponse.model_validate(response.json())

        if case.category == "grounded":
            results.append(_evaluate_grounded_case(case, response.status_code, parsed))
        else:
            results.append(_evaluate_unanswerable_case(case, response.status_code, parsed))

    grounded_results = [res for res in results if res.category == "grounded"]
    unanswerable_results = [res for res in results if res.category == "unanswerable"]

    grounded_passed = sum(1 for res in grounded_results if res.passed)
    unanswerable_passed = sum(1 for res in unanswerable_results if res.passed)

    adherence_pct = round((grounded_passed / len(grounded_results)) * 100.0, 2)
    refusal_pct = round((unanswerable_passed / len(unanswerable_results)) * 100.0, 2)
    overall_passed = (
        adherence_pct >= min_citation_adherence_pct and refusal_pct >= min_refusal_rate_pct
    )

    return RagEvalReport(
        mode=mode,
        total_cases=len(results),
        grounded_total=len(grounded_results),
        grounded_passed=grounded_passed,
        grounded_citation_adherence_pct=adherence_pct,
        unanswerable_total=len(unanswerable_results),
        unanswerable_passed=unanswerable_passed,
        unanswerable_refusal_rate_pct=refusal_pct,
        min_citation_adherence_pct=min_citation_adherence_pct,
        min_refusal_rate_pct=min_refusal_rate_pct,
        passed=overall_passed,
        results=results,
    )


def evaluate_rag_offline(
    *,
    cases_path: Path = DEFAULT_GOLDEN_CASES_PATH,
    raw_dir: Path = DEFAULT_RAW_DIR,
    embedding_provider: EmbeddingProvider | None = None,
    llm_provider: AdvisorLlmProvider | None = None,
    min_citation_adherence_pct: float = DEFAULT_MIN_CITATION_ADHERENCE_PCT,
    min_refusal_rate_pct: float = DEFAULT_MIN_REFUSAL_RATE_PCT,
) -> RagEvalReport:
    """Run the 20-question golden RAG evaluation offline through `/api/v1/advisor/query`."""
    dataset = load_golden_dataset(cases_path)

    if embedding_provider is None:
        # Build raw chunk texts first (placeholder vector pass) to fit corpus TF-IDF + SVD
        from pipeline.scripts.embed_chunks import DeterministicHashEmbeddingProvider

        seed_chunks = build_knowledge_chunks(
            raw_dir=raw_dir,
            provider=DeterministicHashEmbeddingProvider(),
        )
        corpus_texts = [f"{chunk.title} {chunk.content}" for chunk in seed_chunks]
        active_embedder: EmbeddingProvider = OfflineCorpusEmbeddingProvider(corpus_texts)
    else:
        active_embedder = embedding_provider

    chunks = build_knowledge_chunks(raw_dir=raw_dir, provider=active_embedder)
    offline_conn = OfflineRagConnection(chunks)
    active_llm: AdvisorLlmProvider = llm_provider or OfflineGroundedAdvisorProvider()
    eval_limiter = AdvisorRateLimiter(
        per_ip_limit=100,
        per_ip_window_seconds=3600,
        global_daily_limit=100,
    )

    previous_overrides = dict(app.dependency_overrides)
    try:
        app.dependency_overrides[get_db] = lambda: offline_conn
        app.dependency_overrides[get_advisor_embedder] = lambda: active_embedder
        app.dependency_overrides[get_advisor_llm] = lambda: active_llm
        app.dependency_overrides[get_advisor_rate_limiter] = lambda: eval_limiter
        client = TestClient(app)
        return _run_suite_with_client(
            client,
            dataset,
            mode="offline",
            min_citation_adherence_pct=min_citation_adherence_pct,
            min_refusal_rate_pct=min_refusal_rate_pct,
        )
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous_overrides)


def evaluate_rag_live(
    *,
    cases_path: Path = DEFAULT_GOLDEN_CASES_PATH,
    database_url: str | None = None,
    min_citation_adherence_pct: float = DEFAULT_MIN_CITATION_ADHERENCE_PCT,
    min_refusal_rate_pct: float = DEFAULT_MIN_REFUSAL_RATE_PCT,
) -> RagEvalReport:
    """Run the 20-question golden RAG evaluation against live PostgreSQL + Gemini."""
    dataset = load_golden_dataset(cases_path)
    settings = get_settings()
    resolved_url = resolve_database_url(database_url or settings.database_url)
    engine = create_engine(resolved_url, pool_pre_ping=True)
    eval_limiter = AdvisorRateLimiter(
        per_ip_limit=100,
        per_ip_window_seconds=3600,
        global_daily_limit=100,
    )

    previous_overrides = dict(app.dependency_overrides)
    try:
        with engine.connect() as conn:
            app.dependency_overrides[get_db] = lambda: conn
            app.dependency_overrides[get_advisor_rate_limiter] = lambda: eval_limiter
            client = TestClient(app)
            return _run_suite_with_client(
                client,
                dataset,
                mode="live",
                min_citation_adherence_pct=min_citation_adherence_pct,
                min_refusal_rate_pct=min_refusal_rate_pct,
            )
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous_overrides)
        engine.dispose()


def _format_report(report: RagEvalReport) -> str:
    lines = [
        f"PathPulse Golden RAG Evaluation ({report.mode.upper()}):",
    ]
    for res in report.results:
        status = "PASS" if res.passed else "FAIL"
        reason_suffix = (
            f" | reasons={'; '.join(res.failure_reasons)}" if res.failure_reasons else ""
        )
        lines.append(
            f"  [{status}] {res.case_id} ({res.category}) "
            f"refused={res.refused} citations={res.citation_count} "
            f"mock={res.has_mock_data}{reason_suffix}"
        )
    summary_label = "RAG EVAL PASSED" if report.passed else "RAG EVAL FAILED"
    lines.append(
        f"{summary_label}: "
        f"grounded={report.grounded_passed}/{report.grounded_total} "
        f"({report.grounded_citation_adherence_pct:.2f}% >= "
        f"{report.min_citation_adherence_pct:.2f}%), "
        f"unanswerable_refusal={report.unanswerable_passed}/{report.unanswerable_total} "
        f"({report.unanswerable_refusal_rate_pct:.2f}% >= {report.min_refusal_rate_pct:.2f}%)"
    )
    return "\n".join(lines)


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint for PathPulse 20-question golden RAG evaluation."""
    parser = argparse.ArgumentParser(
        description="Run PathPulse 20-question golden RAG citation & refusal evaluation."
    )
    parser.add_argument(
        "--cases",
        type=Path,
        default=DEFAULT_GOLDEN_CASES_PATH,
        help="Path to golden RAG JSON file (default: pipeline/eval/rag_golden_20.json).",
    )
    parser.add_argument(
        "--raw-dir",
        type=Path,
        default=DEFAULT_RAW_DIR,
        help="Path to raw datasets directory for offline chunk generation.",
    )
    mode_group = parser.add_mutually_exclusive_group()
    mode_group.add_argument(
        "--offline",
        action="store_true",
        help="Run deterministic offline evaluation without Neon or Gemini keys (default).",
    )
    mode_group.add_argument(
        "--live",
        action="store_true",
        help="Run live evaluation against configured DATABASE_URL and LLM_API_KEY.",
    )
    args = parser.parse_args(list(argv) if argv is not None else None)

    try:
        if args.live:
            report = evaluate_rag_live(cases_path=args.cases)
        else:
            report = evaluate_rag_offline(cases_path=args.cases, raw_dir=args.raw_dir)
    except (ValueError, LoadError, OSError) as exc:
        print(f"RAG EVAL ERROR:\n{exc}", file=sys.stderr)
        return 1

    output = _format_report(report)
    stream = sys.stdout if report.passed else sys.stderr
    print(output, file=stream)
    return 0 if report.passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
