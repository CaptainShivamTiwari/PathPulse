# Execution Backlog (`docs/tasks.md`)

> **Rule:** Complete **Phase 0** and **Phase 1 (Vertical Slice #1: Data Analyst End-to-End)** completely before scaling to 15–20 roles. Each ticket is scoped to < 2 hours.

## Phase 0: Environment, Database & CI Skeleton
- [x] **T-01 (`architect`)** — Create `backend/migrations/001_init_schema.sql` from `docs/architecture.md`, create `.env.example`, and verify schema applies cleanly to Supabase/Neon PostgreSQL (`pgvector` enabled).
- [x] **T-02 (`backend-dev`)** — Initialize Python environment (`pyproject.toml` or `requirements.txt` for `pipeline/` and `backend/`), configure `ruff`, `mypy`, `pytest`, and create FastAPI skeleton with `GET /health`.
- [x] **T-03 (`frontend-dev`)** — Initialize Next.js (App Router, TypeScript strict, Tailwind CSS) inside `frontend/` with `manifest.json` PWA config and base layout shell (Student | Graduate toggle + Search header).
- [x] **T-04 (`qa-reviewer`)** — Add `.github/workflows/ci.yml` running Python (`ruff`, `mypy`, `pytest`) and Frontend (`eslint`, `tsc --noEmit`) on every push/PR.

## Phase 1: Vertical Slice #1 — `Data Analyst` End-to-End
- [x] **T-05 (`data-engineer`)** — Build `pipeline/raw/sources_manifest.json` + verified seed CSV/JSON for the **Data Analyst** pathway (Class 12 PCM -> B.Tech/B.Sc -> Data Analyst -> SQL/Python/Power BI/Stats + 2 starter projects) with real `source_url`, `collected_at`, and Pandera schema validator (`pipeline/scripts/validate.py`).
- [x] **T-06 (`data-engineer`)** — Implement deterministic Market Momentum scoring engine (`pipeline/scripts/scoring.py`) + unit tests covering Green, Orange, Red, and boundary edge cases (`>= 90%` coverage).
- [x] **T-07 (`data-engineer`)** — Implement time-series Ridge/Linear forecasting + 95% CI + holdout MAPE backtest (`pipeline/scripts/forecast.py`) + unit tests and DB upsert runner (`pipeline/scripts/load_db.py`).
- [x] **T-08 (`backend-dev`)** — Implement `GET /api/v1/roadmaps`, `GET /api/v1/nodes/{node_id}`, and `GET /api/v1/nodes/{node_id}/forecast` with Pydantic models and `pytest` integration tests.
- [x] **T-09 (`frontend-dev`)** — Build interactive React Flow roadmap canvas + WCAG AA Market Momentum Badge + Glass-Box Score Breakdown Modal + visible `DEMO DATA` guardrail banner if `has_mock_data=true`.
- [x] **T-10 (`frontend-dev`)** — Build Node Inspector side drawer with Recharts Historical + 95% CI Forecast chart, backtest MAPE footer, source citations, and `Flag Outdated Info` form (`POST /api/v1/flags`).
- [x] **T-11 (`qa-reviewer`)** — Add Playwright E2E smoke test verifying Vertical Slice #1 end-to-end (canvas loads -> click `Data Analyst` -> open badge modal -> verify chart + source citation).

## Phase 2: Core Differentiators (Skill-Gap, ROI & Citation-Locked RAG)
- [x] **T-12 (`backend-dev` + `frontend-dev`)** — Implement `POST /api/v1/roi/calculate` and interactive ROI & Payback Calculator tab inside Node Inspector.
- [x] **T-13 (`backend-dev` + `frontend-dev`)** — Implement `POST /api/v1/simulator/skill-gap` and interactive Skill-Gap overlay on React Flow (Completed vs. Missing Bridge Skills).
- [x] **T-14 (`data-engineer` + `backend-dev`)** — Build chunking/embedding loader into `knowledge_chunks`, implement `POST /api/v1/advisor/query` with strict citation locking, `rag_cache` TTL caching, and IP rate limiting (`10/hr/IP`).
- [x] **T-15 (`qa-reviewer`)** — Build 20-question golden RAG evaluation script (15 grounded + 5 unanswerable refusal tests) asserting `>= 95%` citation adherence and `100%` refusal on missing facts.

## Phase 3: Scale Content to MVP Scope (15–20 Roles + Student Pathways)
- [x] **T-16 (`data-engineer`)** — Expand verified datasets (`is_mock = false`) to cover Class 10/12 PCM, 4–5 core degrees, major Indian exams (JEE, GATE, CUET, state CETs), and 15–20 STEM/Tech graduate roles; run full ETL + backtest report.
- [x] **T-17 (`backend-dev` + `frontend-dev`)** — Implement `GET /api/v1/search` and `Ctrl+K` fuzzy Global Search bar across all nodes.

## Phase 4: Production Deployment & Maintenance Automation
- [x] **T-18 (`qa-reviewer`)** — Add `.github/workflows/etl_refresh.yml` (monthly scheduled pipeline + failure alert) and run full quality audit (`ruff`, `mypy`, `pytest`, `eslint`, Playwright, Lighthouse PWA check).
- [ ] **T-19 (`backend-dev` + `frontend-dev`)** — Deploy Database (Supabase/Neon), FastAPI (Render/Fly.io), and Next.js PWA (Vercel); verify live HTTPS URL, `/health`, rate limits, and mobile/Windows PWA install.
- [x] **P2-01 (`backend-dev` + `data-engineer`)** — Migrate retired Gemini models (`text-embedding-004` → `gemini-embedding-001` with 768-d L2 normalization & retry backoff; `gemini-2.0-flash` → `gemini-3.5-flash-lite` with `maxOutputTokens >= 1024`, no deprecated sampling params, `thought` part filtering), add safe HTTP diagnostics + `RAG_SIMILARITY_THRESHOLD` telemetry, and update offline tests/docs.
- [x] **P2-02 (`frontend-dev` + `backend-dev`)** — Build real citation-locked `AdvisorDrawer` (starter prompt chips sending `node_id: null`, explicit node-context toggle, focus trap + `Escape` restoring trigger focus without closing `NodeInspectorDrawer`, `http(s)` URL validation, clickable citation chips with cross-mode node jump + inline failure handling, calm refusal card, `429` `Retry-After` countdown, `503` friendly errors, `DemoDataBanner` mock propagation), expose `Retry-After` in FastAPI CORS middleware, polish `GlobalSearchBar` responsive width/padding + modal shortcut guard, and add offline Playwright `advisor-drawer.spec.ts` + CORS mocks.
- [x] **P2-03 (`backend-dev` + `data-engineer` + `qa-reviewer`)** — Re-embed all 124 live Neon `knowledge_chunks` with L2-normalized `gemini-embedding-001` vectors & purge stale `rag_cache`, calibrate `RAG_SIMILARITY_THRESHOLD` to `0.65` (measured across all 124 chunks: Data Analyst `0.7896`, JEE vs CUET `0.6976`/`0.6971`, corporate lawyer `0.5934`, NEET control max `0.5183`), prevent `.github/workflows/etl_refresh.yml` from silently writing `--offline` hash vectors to live DB, enable `INFO` telemetry logging in `backend/app/main.py`, add `"RAG cache hit:"` + `threshold`/`cached` telemetry, and stop caching `retrieval_gate_*` refusals.