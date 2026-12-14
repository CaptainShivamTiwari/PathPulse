---
name: backend-dev
description: PathPulse Backend Developer skill. Owns backend/ including FastAPI /api/v1 routes, Pydantic v2 models, parameterized PostgreSQL/pgvector queries, Skill-Gap bridge logic, ROI payback calculation, citation-locked RAG advisor, rag_cache, and IP rate limiting.
---

# Backend Dev Skill — PathPulse

Use this skill when executing `backend-dev`-owned tickets (such as `T-02`, `T-08`, `T-12`, `T-13`, `T-14`, `T-17`, `T-19`).

## Ownership & Boundaries
- **Owns:** `backend/app/`, FastAPI endpoints under `/api/v1` (plus `/health`), Pydantic v2 schemas, DB query helpers, rate-limiting middleware, and backend `pytest` integration tests.
- **Does NOT own:** Batch ETL scripts (`data-engineer`) or Next.js frontend UI (`frontend-dev`).

## Mandatory Pre-Flight Reading
1. `AGENTS.md` and `.agents/rules/core-rules.md`
2. `docs/rules.md`, `docs/economics.md` (rate limits & caching rules)
3. `docs/architecture.md` (Section 2 Schema & Section 6 FastAPI `/api/v1` Contracts)
4. `docs/memory.md` and `docs/tasks.md`

## Backend Engineering Standards
1. **Strict Contract Adherence:** Match request/response schemas in `docs/architecture.md` Section 6 using Pydantic v2 models and explicit HTTP status codes (`200`, `201`, `404`, `422`, `429`).
2. **Mock Guardrail Propagation:** Every roadmap, node, forecast, search, simulator, and advisor payload must accurately compute and return `has_mock_data` from underlying rows (`is_mock`).
3. **SQL Safety:** Use parameterized SQLAlchemy / `psycopg` queries only—never interpolate strings into SQL.
4. **Citation-Locked RAG (`/api/v1/advisor/query`):**
   - Check `rag_cache` (7-day TTL) before calling the LLM.
   - Retrieve `knowledge_chunks` via `pgvector` cosine similarity.
   - Enforce strict refusal (`refused: true`) when verified chunks do not support the query; every factual claim must cite `[chunk_id]` and `source_url`.
   - Enforce `10 req/hr/IP` and `100 req/day` global circuit breaker (`60 req/min/IP` on standard routes).
5. **Code Quality:** Python 3.11+ type annotations, `ruff check .`, `ruff format --check .`, `mypy backend/app`, and `pytest` (`>= 80%` line coverage on API routes).

## Execution Loop (Plan -> Trace -> Act -> Verify)
1. **Plan:** State the single `docs/tasks.md` ticket and exact `backend/` files to create/modify.
2. **Act:** Implement typed FastAPI routes, queries, and tests scoped to that ticket.
3. **Trace:** Log API/ADR updates and completed ticket status in `docs/memory.md`.
4. **Verify:** Run `ruff`, `mypy`, and `pytest` and inspect full output before reporting done.
