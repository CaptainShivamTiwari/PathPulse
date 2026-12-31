"""Grounded RAG chunk builder, 768-d embedding generator, and pgvector upsert loader."""

from __future__ import annotations

import argparse
import hashlib
import json
import logging
import math
import os
import re
import sys
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any, Literal, Protocol

import httpx
from dotenv import load_dotenv
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import ENV_FILE, is_configured_api_key
from pipeline.scripts.forecast import NodeForecastResult, forecast_raw_directory
from pipeline.scripts.load_db import LoadError, resolve_database_url
from pipeline.scripts.scoring import MarketScoreRecord, score_raw_directory
from pipeline.scripts.validate import DEFAULT_RAW_DIR, ValidationError, validate_raw_directory

EMBEDDING_DIMENSION = 768
DEFAULT_GEMINI_EMBEDDING_MODEL = "gemini-embedding-001"
GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta"
RETRYABLE_HTTP_STATUS_CODES = frozenset({429, 500, 503})
DEFAULT_MAX_RETRIES = 3
DEFAULT_BASE_BACKOFF_SECONDS = 1.0
MAX_RETRY_AFTER_SECONDS = 60.0
TaskType = Literal["RETRIEVAL_DOCUMENT", "RETRIEVAL_QUERY"]

logger = logging.getLogger(__name__)

UPSERT_KNOWLEDGE_CHUNKS_SQL = text("""
    INSERT INTO knowledge_chunks (
        chunk_id, node_id, title, content, metadata,
        embedding, source_url, collected_at, is_mock
    )
    VALUES (
        :chunk_id, :node_id, :title, :content, CAST(:metadata AS jsonb),
        CAST(:embedding AS vector), :source_url, :collected_at, :is_mock
    )
    ON CONFLICT (chunk_id) DO UPDATE SET
        node_id = EXCLUDED.node_id,
        title = EXCLUDED.title,
        content = EXCLUDED.content,
        metadata = EXCLUDED.metadata,
        embedding = EXCLUDED.embedding,
        source_url = EXCLUDED.source_url,
        collected_at = EXCLUDED.collected_at,
        is_mock = EXCLUDED.is_mock
""")

PURGE_RAG_CACHE_SQL = text("DELETE FROM rag_cache")
PRUNE_STALE_CHUNKS_SQL = text("DELETE FROM knowledge_chunks WHERE NOT (chunk_id = ANY(:chunk_ids))")


class EmbeddingProvider(Protocol):
    """Protocol for 768-dimensional text embedding providers."""

    def embed_text(self, text_value: str, *, task_type: TaskType) -> list[float]:
        """Return a finite 768-d embedding vector for `text_value`."""


class KnowledgeChunkRecord(BaseModel):
    """Validated knowledge chunk row aligned with `knowledge_chunks` SQL table."""

    model_config = ConfigDict(extra="forbid")

    chunk_id: str = Field(min_length=1, max_length=160)
    node_id: str | None = Field(default=None, max_length=128)
    title: str = Field(min_length=1, max_length=300)
    content: str = Field(min_length=1)
    metadata: dict[str, Any] = Field(default_factory=dict)
    embedding: list[float]
    source_url: str = Field(min_length=1)
    collected_at: date
    is_mock: bool

    @field_validator("chunk_id", "title", "content", "source_url")
    @classmethod
    def _validate_non_blank(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Field must be a non-empty string.")
        return stripped

    @field_validator("embedding")
    @classmethod
    def _validate_embedding(cls, vector: list[float]) -> list[float]:
        return validate_embedding_vector(vector)

    def to_db_dict(self) -> dict[str, Any]:
        """Serialize chunk into parameterized SQL bind dictionary."""
        return {
            "chunk_id": self.chunk_id,
            "node_id": self.node_id,
            "title": self.title,
            "content": self.content,
            "metadata": json.dumps(self.metadata, sort_keys=True),
            "embedding": format_pgvector_literal(self.embedding),
            "source_url": self.source_url,
            "collected_at": self.collected_at,
            "is_mock": self.is_mock,
        }


@dataclass(frozen=True, slots=True)
class EmbedSummary:
    """Summary returned by an offline dry-run or live `knowledge_chunks` upsert."""

    dry_run: bool
    provider_name: str
    chunk_count: int
    cache_purged: bool
    pruned_chunks: int = 0


def validate_embedding_vector(values: Sequence[float]) -> list[float]:
    """Validate that a vector has exact length 768 and finite numeric coordinates."""
    if len(values) != EMBEDDING_DIMENSION:
        raise ValueError(
            f"Expected {EMBEDDING_DIMENSION}-d embedding vector, got {len(values)} dimensions."
        )
    cleaned: list[float] = []
    for coord in values:
        num = float(coord)
        if not math.isfinite(num):
            raise ValueError("Embedding vector contains non-finite coordinates.")
        cleaned.append(num)
    return cleaned


def format_pgvector_literal(values: Sequence[float]) -> str:
    """Format a validated finite 768-d vector as a pgvector literal string."""
    validated = validate_embedding_vector(values)
    coords = ",".join(f"{val:.8f}" for val in validated)
    return f"[{coords}]"


def l2_normalize_embedding(values: Sequence[float]) -> list[float]:
    """Validate and L2-normalize a 768-d embedding vector (required below 3072 dims)."""
    validated = validate_embedding_vector(values)
    norm = math.sqrt(sum(val * val for val in validated))
    if norm <= 0.0:
        raise ValueError("Cannot L2-normalize a zero-norm embedding vector.")
    return [round(val / norm, 8) for val in validated]


def _compute_retry_delay(
    response: httpx.Response,
    attempt: int,
    base_backoff_seconds: float,
) -> float:
    retry_after = response.headers.get("Retry-After")
    if retry_after is not None:
        try:
            parsed = float(retry_after.strip())
            if math.isfinite(parsed) and parsed >= 0.0:
                return min(parsed, MAX_RETRY_AFTER_SECONDS)
        except ValueError:
            pass
    return min(base_backoff_seconds * float(1 << attempt), MAX_RETRY_AFTER_SECONDS)


def _l2_normalize(vector: list[float]) -> list[float]:
    norm = math.sqrt(sum(val * val for val in vector))
    if norm <= 0.0:
        out = [0.0] * EMBEDDING_DIMENSION
        out[0] = 1.0
        return out
    return [round(val / norm, 8) for val in vector]


class DeterministicHashEmbeddingProvider:
    """Offline-safe deterministic 768-d embedding provider for CI and unit tests."""

    name = "deterministic_hash_768"

    def embed_text(self, text_value: str, *, task_type: TaskType) -> list[float]:  # noqa: ARG002
        """Hash normalized tokens and character trigrams into an L2-normalized 768-d vector."""
        normalized = re.sub(r"\s+", " ", text_value.lower()).strip()
        tokens = re.findall(r"[a-z0-9_./-]+", normalized)
        features: list[tuple[str, float]] = [(f"w:{tok}", 2.0) for tok in tokens]
        for tok in tokens:
            if len(tok) >= 3:
                for idx in range(len(tok) - 2):
                    features.append((f"tri:{tok[idx : idx + 3]}", 0.5))

        if not features:
            features = [("empty", 1.0)]

        buckets = [0.0] * EMBEDDING_DIMENSION
        for feat, weight in features:
            digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
            raw_int = int.from_bytes(digest, "big")
            dim = raw_int % EMBEDDING_DIMENSION
            sign = 1.0 if ((raw_int >> 16) & 1) == 0 else -1.0
            buckets[dim] += sign * weight
        return _l2_normalize(buckets)


class GeminiEmbeddingProvider:
    """Google Gemini REST embedding client using `x-goog-api-key` header auth and retries."""

    name = "gemini_embedding_768"

    def __init__(
        self,
        *,
        api_key: str,
        model: str = DEFAULT_GEMINI_EMBEDDING_MODEL,
        timeout_seconds: float = 15.0,
        max_retries: int = DEFAULT_MAX_RETRIES,
        base_backoff_seconds: float = DEFAULT_BASE_BACKOFF_SECONDS,
        sleep_fn: Callable[[float], None] = time.sleep,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        if not is_configured_api_key(api_key):
            raise LoadError(
                "LLM_API_KEY is not configured. Set LLM_API_KEY or pass --offline "
                "for dry-run tests."
            )
        if max_retries < 0:
            raise ValueError("max_retries must be non-negative.")
        if base_backoff_seconds < 0.0:
            raise ValueError("base_backoff_seconds must be non-negative.")
        self._api_key = api_key.strip()
        self._model = model.strip() or DEFAULT_GEMINI_EMBEDDING_MODEL
        self._timeout_seconds = timeout_seconds
        self._max_retries = max_retries
        self._base_backoff_seconds = base_backoff_seconds
        self._sleep_fn = sleep_fn
        self._transport = transport

    def _post_embedding_request(self, text_value: str, *, task_type: TaskType) -> object:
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
        with httpx.Client(timeout=self._timeout_seconds, transport=self._transport) as client:
            for attempt in range(self._max_retries + 1):
                try:
                    response = client.post(endpoint, json=payload, headers=headers)
                    response.raise_for_status()
                    return response.json()
                except httpx.HTTPStatusError as exc:
                    status_code = exc.response.status_code
                    if status_code in RETRYABLE_HTTP_STATUS_CODES and attempt < self._max_retries:
                        delay = _compute_retry_delay(
                            exc.response, attempt, self._base_backoff_seconds
                        )
                        logger.warning(
                            "Retrying Gemini embedding request: model=%s status=%s "
                            "attempt=%d/%d wait_s=%.2f",
                            self._model,
                            status_code,
                            attempt + 1,
                            self._max_retries,
                            delay,
                        )
                        self._sleep_fn(delay)
                        continue
                    logger.warning(
                        "Gemini embedding request failed: model=%s status=%s error=HTTPStatusError",
                        self._model,
                        status_code,
                    )
                    raise LoadError(
                        f"Gemini embedding request failed for model '{self._model}' "
                        f"(HTTP {status_code})."
                    ) from exc
                except httpx.HTTPError as exc:
                    logger.warning(
                        "Gemini embedding request failed: model=%s status=none error=%s",
                        self._model,
                        type(exc).__name__,
                    )
                    raise LoadError(
                        f"Gemini embedding request failed for model '{self._model}' "
                        f"({type(exc).__name__})."
                    ) from exc
        raise LoadError(f"Gemini embedding request exhausted retries for model '{self._model}'.")

    def embed_text(self, text_value: str, *, task_type: TaskType) -> list[float]:
        """Request and L2-normalize a 768-d Gemini embedding for retrieval."""
        data = self._post_embedding_request(text_value, task_type=task_type)
        embedding_obj = data.get("embedding") if isinstance(data, Mapping) else None
        values = embedding_obj.get("values") if isinstance(embedding_obj, Mapping) else None
        if not isinstance(values, list):
            raise LoadError(
                f"Gemini embedding response missing `embedding.values` for model '{self._model}'."
            )
        try:
            return l2_normalize_embedding([float(val) for val in values])
        except ValueError as exc:
            raise LoadError(
                f"Invalid Gemini embedding vector for model '{self._model}': {exc}"
            ) from exc


def chunk_text(
    text_value: str,
    *,
    max_chars: int = 900,
    overlap_chars: int = 120,
) -> list[str]:
    """Split text deterministically on word boundaries with bounded overlap."""
    if max_chars <= 0:
        raise ValueError("max_chars must be positive.")
    if overlap_chars < 0 or overlap_chars >= max_chars:
        raise ValueError("overlap_chars must satisfy 0 <= overlap_chars < max_chars.")

    cleaned = re.sub(r"\s+", " ", text_value).strip()
    if not cleaned:
        return []
    if len(cleaned) <= max_chars:
        return [cleaned]

    chunks: list[str] = []
    start = 0
    while start < len(cleaned):
        end = min(start + max_chars, len(cleaned))
        if end < len(cleaned):
            split_at = cleaned.rfind(" ", start + 1, end)
            if split_at > start:
                end = split_at
        piece = cleaned[start:end].strip()
        if piece:
            chunks.append(piece)
        if end >= len(cleaned):
            break
        next_start = max(start + 1, end - overlap_chars)
        space_after = cleaned.find(" ", next_start)
        if next_start > 0 and space_after != -1 and space_after < end:
            next_start = space_after + 1
        start = next_start
    return chunks


def _load_json_array(path: Path) -> list[dict[str, Any]]:
    payload: Any = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, list):
        raise LoadError(f"Expected JSON array in {path}")
    return [dict(item) for item in payload]


def _format_metadata_facts(metadata: Mapping[str, Any]) -> str:
    parts: list[str] = []
    for key in sorted(metadata.keys()):
        value = metadata[key]
        if isinstance(value, list):
            joined = ", ".join(str(item) for item in value)
            if joined:
                parts.append(f"{key}: {joined}")
        elif value is not None and str(value).strip():
            parts.append(f"{key}: {value}")
    return "; ".join(parts)


def _format_node_overview_text(
    node: Mapping[str, Any],
    outgoing_edges: Sequence[Mapping[str, Any]],
    node_titles: Mapping[str, str],
) -> str:
    metadata = node.get("metadata")
    meta_text = _format_metadata_facts(metadata) if isinstance(metadata, Mapping) else ""
    rel_parts: list[str] = []
    for edge in outgoing_edges:
        target_id = str(edge["target_node_id"])
        target_title = node_titles.get(target_id, target_id)
        rel_parts.append(f"{edge['edge_type']} -> {target_title} ({target_id})")

    lines = [
        f"{node['title']} ({node['node_id']}, mode={node['mode']}, type={node['node_type']}).",
        str(node["summary"]).strip(),
    ]
    if meta_text:
        lines.append(f"Details: {meta_text}.")
    if rel_parts:
        lines.append(f"Pathway & skill links: {'; '.join(rel_parts)}.")
    lines.append(f"Last verified: {node['last_verified']}. Source: {node['source_url']}.")
    return " ".join(lines)


def _format_roi_text(node_title: str, roi: Mapping[str, Any]) -> str:
    hubs = ", ".join(str(city) for city in roi.get("hub_cities", []))
    return (
        f"{node_title} ({roi['node_id']}) ROI profile [{roi['tier_label']} / {roi['tier_key']}]: "
        f"duration {roi['duration_months']} months; "
        f"tuition range INR {int(roi['tuition_min_inr']):,} to "
        f"INR {int(roi['tuition_max_inr']):,}; "
        f"entry salary P25 INR {int(roi['entry_salary_p25_inr']):,}, "
        f"median INR {int(roi['entry_salary_median_inr']):,}, "
        f"P75 INR {int(roi['entry_salary_p75_inr']):,}; "
        f"hub cities: {hubs or 'India'}. "
        f"Collected: {roi['collected_at']}. Source: {roi['source_url']}."
    )


def _format_momentum_text(
    node_title: str,
    score: MarketScoreRecord,
    forecast: NodeForecastResult | None,
) -> str:
    text_parts = [
        f"{node_title} ({score.node_id}) Market Momentum ({score.formula_version}): "
        f"composite score {score.momentum_score}/100, tier '{score.tier}' ({score.tier_label}); "
        f"sub-scores G={score.growth_score}, C={score.competition_score}, "
        f"S={score.salary_score}, A={score.resilience_score}, D={score.confidence_score}.",
    ]
    if forecast is not None:
        hist = [pt for pt in forecast.records if not pt.is_forecast]
        proj = [pt for pt in forecast.records if pt.is_forecast]
        if proj:
            proj_str = ", ".join(
                f"{pt.period_year}: {pt.demand_index} (95% CI {pt.ci_lower}–{pt.ci_upper})"
                for pt in proj
            )
            text_parts.append(
                f"Demand forecast ({forecast.model_name}, n={len(hist)} historical years, "
                f"holdout MAPE={forecast.backtest_mape}%): {proj_str}."
            )
    text_parts.append(f"Collected: {score.collected_at}. Source: {score.source_url}.")
    return " ".join(text_parts)


def _make_chunk_records(
    *,
    base_id: str,
    node_id: str,
    title: str,
    content_text: str,
    metadata: dict[str, Any],
    source_url: str,
    collected_at: date,
    is_mock: bool,
    provider: EmbeddingProvider,
) -> list[KnowledgeChunkRecord]:
    pieces = chunk_text(content_text)
    records: list[KnowledgeChunkRecord] = []
    for idx, piece in enumerate(pieces, start=1):
        chunk_id = base_id if len(pieces) == 1 else f"{base_id}_p{idx}"
        embedding = provider.embed_text(piece, task_type="RETRIEVAL_DOCUMENT")
        records.append(
            KnowledgeChunkRecord(
                chunk_id=chunk_id,
                node_id=node_id,
                title=title,
                content=piece,
                metadata={**metadata, "part": idx, "parts_total": len(pieces)},
                embedding=embedding,
                source_url=source_url,
                collected_at=collected_at,
                is_mock=is_mock,
            )
        )
    return records


def build_knowledge_chunks(
    raw_dir: Path = DEFAULT_RAW_DIR,
    *,
    provider: EmbeddingProvider,
    reference_date: date | None = None,
) -> tuple[KnowledgeChunkRecord, ...]:
    """Build validated, provenance-tagged 768-d knowledge chunks from raw & derived datasets."""
    validate_raw_directory(raw_dir=raw_dir, reference_date=reference_date)
    score_records = score_raw_directory(raw_dir=raw_dir, reference_date=reference_date)
    forecast_results = forecast_raw_directory(raw_dir=raw_dir, reference_date=reference_date)

    nodes = sorted(_load_json_array(raw_dir / "nodes.json"), key=lambda row: str(row["node_id"]))
    edges = sorted(_load_json_array(raw_dir / "edges.json"), key=lambda row: str(row["edge_id"]))
    rois = sorted(
        _load_json_array(raw_dir / "roi_profiles.json"),
        key=lambda row: (str(row["node_id"]), str(row["tier_key"])),
    )

    node_titles = {str(row["node_id"]): str(row["title"]) for row in nodes}
    edges_by_src: dict[str, list[dict[str, Any]]] = {}
    for edge in edges:
        edges_by_src.setdefault(str(edge["source_node_id"]), []).append(edge)

    scores_by_node = {rec.node_id: rec for rec in score_records}
    forecasts_by_node = {res.node_id: res for res in forecast_results}

    chunks: list[KnowledgeChunkRecord] = []
    for node in nodes:
        node_id = str(node["node_id"])
        overview = _format_node_overview_text(node, edges_by_src.get(node_id, []), node_titles)
        chunks.extend(
            _make_chunk_records(
                base_id=f"chunk_{node_id}_overview",
                node_id=node_id,
                title=f"{node['title']} Overview",
                content_text=overview,
                metadata={
                    "chunk_type": "overview",
                    "mode": str(node["mode"]),
                    "node_type": str(node["node_type"]),
                },
                source_url=str(node["source_url"]),
                collected_at=date.fromisoformat(str(node["collected_at"])),
                is_mock=bool(node["is_mock"]),
                provider=provider,
            )
        )

    for roi in rois:
        node_id = str(roi["node_id"])
        node_title = node_titles.get(node_id, node_id)
        roi_text = _format_roi_text(node_title, roi)
        chunks.extend(
            _make_chunk_records(
                base_id=f"chunk_{node_id}_roi_{roi['tier_key']}",
                node_id=node_id,
                title=f"{node_title} ROI & Salary ({roi['tier_label']})",
                content_text=roi_text,
                metadata={"chunk_type": "roi", "tier_key": str(roi["tier_key"])},
                source_url=str(roi["source_url"]),
                collected_at=date.fromisoformat(str(roi["collected_at"])),
                is_mock=bool(roi["is_mock"]),
                provider=provider,
            )
        )

    for node_id in sorted(scores_by_node.keys()):
        score = scores_by_node[node_id]
        node_title = node_titles.get(node_id, node_id)
        momentum_text = _format_momentum_text(node_title, score, forecasts_by_node.get(node_id))
        chunks.extend(
            _make_chunk_records(
                base_id=f"chunk_{node_id}_momentum",
                node_id=node_id,
                title=f"{node_title} Market Momentum & Forecast",
                content_text=momentum_text,
                metadata={"chunk_type": "momentum", "tier": score.tier},
                source_url=score.source_url,
                collected_at=score.collected_at,
                is_mock=score.is_mock,
                provider=provider,
            )
        )

    return tuple(chunks)


def upsert_knowledge_chunks(
    conn: Connection,
    chunks: Sequence[KnowledgeChunkRecord],
    *,
    purge_cache: bool = True,
    prune_stale: bool = False,
) -> int:
    """Idempotently upsert `knowledge_chunks`, optionally prune stale IDs, and purge cache."""
    if prune_stale and not chunks:
        raise ValueError("Refusing to prune knowledge_chunks with an empty chunk list.")
    if chunks:
        conn.execute(UPSERT_KNOWLEDGE_CHUNKS_SQL, [chunk.to_db_dict() for chunk in chunks])
    pruned_count = 0
    if prune_stale:
        active_chunk_ids = [chunk.chunk_id for chunk in chunks]
        result = conn.execute(PRUNE_STALE_CHUNKS_SQL, {"chunk_ids": active_chunk_ids})
        raw_rowcount = getattr(result, "rowcount", 0)
        if isinstance(raw_rowcount, int) and raw_rowcount > 0:
            pruned_count = raw_rowcount
        logger.info("Pruned %d stale knowledge_chunks rows.", pruned_count)
    if purge_cache:
        conn.execute(PURGE_RAG_CACHE_SQL)
    return pruned_count


def resolve_embedding_provider(
    *,
    offline: bool = False,
    api_key: str | None = None,
    model: str | None = None,
    env_file: Path | None = None,
) -> EmbeddingProvider:
    """Resolve offline deterministic provider or live Gemini embedding provider."""
    if offline:
        return DeterministicHashEmbeddingProvider()

    target_env = ENV_FILE if env_file is None else env_file
    if target_env.exists():
        load_dotenv(dotenv_path=target_env, override=False)

    resolved_key = api_key if api_key is not None else os.environ.get("LLM_API_KEY", "")
    resolved_model = (
        model
        if model is not None
        else os.environ.get("LLM_EMBEDDING_MODEL", DEFAULT_GEMINI_EMBEDDING_MODEL)
    )
    return GeminiEmbeddingProvider(api_key=resolved_key, model=resolved_model)


def embed_and_load(
    raw_dir: Path = DEFAULT_RAW_DIR,
    *,
    dry_run: bool = False,
    offline: bool = False,
    provider: EmbeddingProvider | None = None,
    database_url: str | None = None,
    engine: Engine | None = None,
    reference_date: date | None = None,
) -> EmbedSummary:
    """Build knowledge chunks and optionally upsert them into PostgreSQL."""
    active_provider = provider or resolve_embedding_provider(offline=offline)
    chunks = build_knowledge_chunks(
        raw_dir=raw_dir,
        provider=active_provider,
        reference_date=reference_date,
    )
    provider_name = getattr(active_provider, "name", type(active_provider).__name__)

    if dry_run:
        return EmbedSummary(
            dry_run=True,
            provider_name=str(provider_name),
            chunk_count=len(chunks),
            cache_purged=False,
            pruned_chunks=0,
        )

    target_engine = engine
    owns_engine = False
    if target_engine is None:
        resolved_url = resolve_database_url(database_url)
        target_engine = create_engine(resolved_url, pool_pre_ping=True)
        owns_engine = True

    pruned_chunks = 0
    try:
        with target_engine.begin() as conn:
            pruned_chunks = upsert_knowledge_chunks(
                conn,
                chunks,
                purge_cache=True,
                prune_stale=True,
            )
    finally:
        if owns_engine:
            target_engine.dispose()

    return EmbedSummary(
        dry_run=False,
        provider_name=str(provider_name),
        chunk_count=len(chunks),
        cache_purged=True,
        pruned_chunks=pruned_chunks,
    )


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint for building and upserting PathPulse RAG knowledge chunks."""
    parser = argparse.ArgumentParser(
        description="Build and upsert PathPulse knowledge_chunks with 768-d embeddings."
    )
    parser.add_argument(
        "--raw-dir",
        type=Path,
        default=DEFAULT_RAW_DIR,
        help="Path to raw datasets directory (default: pipeline/raw).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate and embed chunks without connecting to PostgreSQL.",
    )
    parser.add_argument(
        "--offline",
        action="store_true",
        help="Use deterministic offline 768-d embeddings instead of Gemini API.",
    )
    args = parser.parse_args(list(argv) if argv is not None else None)
    try:
        summary = embed_and_load(
            raw_dir=args.raw_dir,
            dry_run=args.dry_run,
            offline=args.offline,
        )
    except (ValidationError, ValueError, LoadError, SQLAlchemyError) as exc:
        print(f"EMBED CHUNKS FAILED:\n{exc}", file=sys.stderr)
        return 1

    mode_label = "DRY RUN PASSED" if summary.dry_run else "DB CHUNK UPSERT PASSED"
    print(
        f"{mode_label}: chunks={summary.chunk_count}, pruned_chunks={summary.pruned_chunks}, "
        f"provider={summary.provider_name}, cache_purged={summary.cache_purged}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
