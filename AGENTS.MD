# AGENTS.md — PathPulse Master Engineering Directive

You are working on **PathPulse**, a Data-First Career Intelligence Platform (Python FastAPI + PostgreSQL/pgvector + Next.js/React Flow/Recharts + Batch Python ETL).

## 1. Mandatory Context Loading (Read Before Acting)
Before proposing or editing code, inspect:
1. `docs/prd.md` — MVP scope and explicit non-goals.
2. `docs/rules.md` — Non-negotiable engineering, data provenance, and QA standards.
3. `docs/architecture.md` — Database schema, scoring formulas, and API contracts.
4. `docs/memory.md` — Active sprint state, Architecture Decision Records (ADRs), and known issues.
5. `docs/tasks.md` — The single atomic ticket currently assigned.

## 2. Mandatory Execution Loop: Plan -> Trace -> Act -> Verify
1. **Plan:** State which single ticket from `docs/tasks.md` you are implementing and list exact files to create/modify. Wait for user confirmation on architectural changes.
2. **Act:** Implement only the scoped ticket. Do not refactor unrelated modules or add unrequested v2 features.
3. **Trace:** Update `docs/memory.md` with any schema/formula decision, bug fixed, or ticket completed.
4. **Verify:** Run the relevant lint, typecheck, and test commands and inspect full terminal output before reporting completion. Never claim tests pass without executing them.

## 3. Specialized Agent Roles (`.agents/skills/`)
- `architect`: Owns `docs/architecture.md`, SQL migrations, and OpenAPI contracts. Never writes UI components.
- `data-engineer`: Owns `pipeline/` (ETL ingestion, Pandera validation, scoring engine, time-series backtests).
- `backend-dev`: Owns `backend/` (FastAPI routes, SQL queries, RAG grounding, rate limiting).
- `frontend-dev`: Owns `frontend/` (Next.js App Router, React Flow trees, Recharts graphs, PWA config).
- `qa-reviewer`: Audits PRs/diffs against `docs/rules.md`, runs `pytest`/`eslint`/Playwright/RAG evals, and blocks unverified merges.