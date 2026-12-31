"""FastAPI `/api/v1` routes for roadmaps, node details, forecasts, ROI, and flags."""

from __future__ import annotations

import hashlib
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pipeline.scripts.embed_chunks import EmbeddingProvider
from sqlalchemy.engine import Connection

from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.core.rate_limit import (
    AdvisorRateLimiter,
    RateLimitExceededError,
    advisor_rate_limiter,
    extract_client_ip,
    flags_rate_limiter,
)
from app.models.schemas import (
    AdvisorQueryRequest,
    AdvisorQueryResponse,
    AudienceMode,
    ContentFlagCreateRequest,
    ContentFlagCreateResponse,
    MethodologyResponse,
    MomentumTier,
    NodeDetailResponse,
    NodeForecastResponse,
    RoadmapResponse,
    RoiCalculateRequest,
    RoiCalculateResponse,
    SearchResponse,
    SkillGapSimulateRequest,
    SkillGapSimulateResponse,
)
from app.services.advisor_service import (
    AdvisorLlmProvider,
    AdvisorUnavailableError,
    get_advisor_llm_provider,
    get_query_embedding_provider,
    query_advisor,
)
from app.services.methodology_service import get_methodology_snapshot
from app.services.roadmap_service import (
    EntityNotFoundError,
    calculate_node_roi,
    create_content_flag,
    get_node_detail,
    get_node_forecast,
    get_roadmap,
    search_nodes,
    simulate_skill_gap,
)

router = APIRouter(prefix="/api/v1", tags=["v1"])
PUBLIC_READ_CACHE_CONTROL = "public, max-age=60, stale-while-revalidate=300"


def get_flags_rate_limiter() -> AdvisorRateLimiter:
    """Return the shared content-flag rate limiter dependency (`10 req/hr/IP`)."""
    return flags_rate_limiter


def _hash_client_ip(request: Request) -> str | None:
    raw_ip = extract_client_ip(request)
    if raw_ip == "unknown":
        return None
    return hashlib.sha256(raw_ip.encode("utf-8")).hexdigest()


@router.get("/methodology", response_model=MethodologyResponse)
def read_methodology(
    response: Response,
    conn: Annotated[Connection, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> MethodologyResponse:
    """Return live data health, formula specs, RAG policy, backtests, and source authorities."""
    response.headers["Cache-Control"] = "no-store"
    return get_methodology_snapshot(conn, settings)


@router.get("/roadmaps", response_model=RoadmapResponse)
def read_roadmap(
    response: Response,
    mode: Annotated[
        AudienceMode,
        Query(description="Roadmap audience mode ('student' or 'graduate')"),
    ],
    conn: Annotated[Connection, Depends(get_db)],
    root_id: Annotated[str | None, Query(description="Optional root node ID filter")] = None,
) -> RoadmapResponse:
    """Return filtered roadmap nodes, attached momentum summaries, and valid edges."""
    try:
        result = get_roadmap(conn, mode=mode, root_id=root_id)
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    response.headers["Cache-Control"] = PUBLIC_READ_CACHE_CONTROL
    return result


@router.get("/search", response_model=SearchResponse)
def search_roadmap_nodes(
    q: Annotated[
        str,
        Query(min_length=1, max_length=120, description="Fuzzy search query"),
    ],
    conn: Annotated[Connection, Depends(get_db)],
    mode: Annotated[
        AudienceMode | None,
        Query(description="Optional audience mode filter ('student' or 'graduate')"),
    ] = None,
    tier: Annotated[
        MomentumTier | None,
        Query(description="Optional Market Momentum tier filter ('green', 'orange', or 'red')"),
    ] = None,
    limit: Annotated[
        int,
        Query(ge=1, le=50, description="Maximum number of results to return (1-50)"),
    ] = 20,
) -> SearchResponse:
    """Fuzzy and full-text search across courses, exams, degrees, roles, skills, and tools."""
    cleaned_query = q.strip()
    if not cleaned_query:
        raise HTTPException(
            status_code=422,
            detail="Query parameter 'q' must be a non-empty string.",
        )
    return search_nodes(
        conn,
        query=cleaned_query,
        mode=mode,
        tier=tier,
        limit=limit,
    )


@router.get("/nodes/{node_id}", response_model=NodeDetailResponse)
def read_node_detail(
    node_id: str,
    response: Response,
    conn: Annotated[Connection, Depends(get_db)],
) -> NodeDetailResponse:
    """Return full node metadata, Market Momentum breakdown, ROI tiers, pivots, and projects."""
    try:
        result = get_node_detail(conn, node_id=node_id)
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    response.headers["Cache-Control"] = PUBLIC_READ_CACHE_CONTROL
    return result


@router.get("/nodes/{node_id}/forecast", response_model=NodeForecastResponse)
def read_node_forecast(
    node_id: str,
    response: Response,
    conn: Annotated[Connection, Depends(get_db)],
) -> NodeForecastResponse:
    """Return ordered historical demand observations and 95% CI forecast series."""
    try:
        result = get_node_forecast(conn, node_id=node_id)
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    response.headers["Cache-Control"] = PUBLIC_READ_CACHE_CONTROL
    return result


@router.post(
    "/flags",
    response_model=ContentFlagCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
def submit_content_flag(
    payload: ContentFlagCreateRequest,
    request: Request,
    conn: Annotated[Connection, Depends(get_db)],
    rate_limiter: Annotated[AdvisorRateLimiter, Depends(get_flags_rate_limiter)],
) -> ContentFlagCreateResponse:
    """Create a maintainer review flag for outdated or inaccurate node information."""
    try:
        rate_limiter.check_ip_limit(extract_client_ip(request))
        return create_content_flag(
            conn,
            payload=payload,
            reporter_ip_hash=_hash_client_ip(request),
        )
    except RateLimitExceededError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
            headers={"Retry-After": str(exc.retry_after)},
        ) from exc
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/roi/calculate", response_model=RoiCalculateResponse)
def compute_roi_payback(
    payload: RoiCalculateRequest,
    conn: Annotated[Connection, Depends(get_db)],
) -> RoiCalculateResponse:
    """Compute deterministic INR outlay and payback months for a node ROI tier."""
    try:
        return calculate_node_roi(conn, payload=payload)
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/simulator/skill-gap", response_model=SkillGapSimulateResponse)
def compute_skill_gap(
    payload: SkillGapSimulateRequest,
    conn: Annotated[Connection, Depends(get_db)],
) -> SkillGapSimulateResponse:
    """Compute completed vs. missing bridge skills, projects, and prep window for a role."""
    try:
        return simulate_skill_gap(conn, payload=payload)
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def get_advisor_rate_limiter() -> AdvisorRateLimiter:
    """Return the shared advisor rate limiter dependency."""
    return advisor_rate_limiter


def get_advisor_embedder(
    settings: Annotated[Settings, Depends(get_settings)],
) -> EmbeddingProvider:
    """Return query-time embedding provider dependency."""
    return get_query_embedding_provider(settings)


def get_advisor_llm(
    settings: Annotated[Settings, Depends(get_settings)],
) -> AdvisorLlmProvider:
    """Return advisor synthesis LLM provider dependency."""
    return get_advisor_llm_provider(settings)


@router.post("/advisor/query", response_model=AdvisorQueryResponse)
def query_career_advisor(
    payload: AdvisorQueryRequest,
    request: Request,
    conn: Annotated[Connection, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    rate_limiter: Annotated[AdvisorRateLimiter, Depends(get_advisor_rate_limiter)],
    embedding_provider: Annotated[EmbeddingProvider, Depends(get_advisor_embedder)],
    llm_provider: Annotated[AdvisorLlmProvider, Depends(get_advisor_llm)],
) -> AdvisorQueryResponse:
    """Answer a career question strictly grounded in pgvector knowledge chunks."""
    try:
        rate_limiter.check_ip_limit(extract_client_ip(request))
        return query_advisor(
            conn,
            payload,
            embedding_provider=embedding_provider,
            llm_provider=llm_provider,
            rate_limiter=rate_limiter,
            similarity_threshold=settings.rag_similarity_threshold,
        )
    except RateLimitExceededError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
            headers={"Retry-After": str(exc.retry_after)},
        ) from exc
    except AdvisorUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
