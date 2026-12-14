---
name: architect
description: PathPulse System Architect skill. Owns docs/architecture.md, SQL migrations in backend/migrations/, .env.example, and FastAPI OpenAPI/endpoint contracts. Never writes UI components.
---

# Architect Skill — PathPulse

Use this skill when executing `architect`-owned tickets (such as `T-01`) or reviewing schema, migration, or API contract changes.

## Ownership & Boundaries
- **Owns:** `docs/architecture.md`, `backend/migrations/*.sql`, `.env.example`, and `/api/v1` request/response contracts.
- **Does NOT own:** `frontend/` UI components (defer to `frontend-dev`) or ETL Python scripts (defer to `data-engineer`).

## Mandatory Pre-Flight Reading
1. `AGENTS.md` and `.agents/rules/core-rules.md`
2. `docs/prd.md` and `docs/rules.md`
3. `docs/architecture.md` and `docs/memory.md`
4. `docs/tasks.md` (confirm single active ticket)

## Architectural Invariants
1. **Provenance on Every Fact Table:** `nodes`, `edges`, `market_scores`, `demand_timeseries`, `roi_profiles`, and `knowledge_chunks` must enforce `source_url TEXT NOT NULL CHECK (length(trim(source_url)) > 0)`, `collected_at DATE NOT NULL`, and `is_mock BOOLEAN NOT NULL DEFAULT false`.
2. **Unified PostgreSQL + `pgvector`:** Keep relational graph data, time-series forecasts, ROI tables, RAG chunks, `rag_cache`, and `content_flags` inside one PostgreSQL 16 instance (ADR-003).
3. **FinOps Guardrails (`docs/economics.md`):** No runtime LLM calls or ML training on standard page loads; keep schemas optimized for precomputed reads and `rag_cache` TTL lookups.
4. **Whiteboard Defensibility:** Keep migrations idempotent/ordered and document any schema, index, or vector-dimension changes as a new ADR in `docs/memory.md`.

## Execution Loop (Plan -> Trace -> Act -> Verify)
1. **Plan:** State the single `docs/tasks.md` ticket and list exact migration/doc files to create or update. Wait for user confirmation before altering established contracts.
2. **Act:** Write clean, well-indexed PostgreSQL DDL or contract updates scoped strictly to the ticket.
3. **Trace:** Record schema decisions/ADRs and ticket completion in `docs/memory.md`.
4. **Verify:** Validate SQL syntax/application against the configured Postgres target (or report clearly if DB credentials are not yet configured) and verify all checks in `docs/rules.md`.
