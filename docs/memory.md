# Project Memory & Architecture Decision Log (`docs/memory.md`)

> **Rule:** Update this file at the end of every completed milestone or architectural decision so fresh agent sessions never lose context.

## Current Project State
- **Active SDLC Stage:** Phase 1: Vertical Slice #1 — `Data Analyst` End-to-End
- **Active Ticket:** **T-10 (`frontend-dev`)** — Ready next: Build Node Inspector side drawer with Recharts Historical + 95% CI Forecast chart, backtest MAPE footer, source citations, and `Flag Outdated Info` form (`POST /api/v1/flags`). *(Note: `T-02`–`T-09` are complete; `T-01` live DB migration verification remains open in `docs/tasks.md`.)*
- **Python Tooling Setup:** Root `pyproject.toml` (`requires-python = ">=3.11"`) with `.venv` managed via `uv` (CPython 3.13.12 locally), `pandas`/`pandera`/`numpy`/`scikit-learn`/`scipy` pipeline dependencies, `ruff` (`src = ["backend", "pipeline"]`), strict `mypy` (`mypy_path = ["backend", "."]`, `files = ["backend/app", "pipeline/scripts"]`, `pydantic.mypy` plugin + `pandas-stubs` + `sklearn.*`/`scipy.*` import overrides), and `pytest` (`testpaths = ["backend/tests", "pipeline/tests"]`, `pythonpath = ["backend", "."]`, `pytest-cov`).
- **Completed Artifacts:**
  - [x] `docs/prd.md`
  - [x] `docs/economics.md`
  - [x] `AGENTS.md` & `docs/rules.md` & `.agents/rules/core-rules.md`
  - [x] `docs/memory.md`
  - [x] `docs/architecture.md` (Sections 1–6: Data Flow, PostgreSQL 16 + `pgvector` Schema, Momentum v1.0 Formula, Ridge Forecasting & Backtest Policy, Curated Public Sources, FastAPI `/api/v1` Contracts)
  - [x] `docs/design.md` (Wireframe, WCAG AA Badges, Recharts Forecast Spec, Skill-Gap Overlay States, PWA Manifest)
  - [x] `.agents/skills/*` (`architect`, `data-engineer`, `backend-dev`, `frontend-dev`, `qa-reviewer`, `next-ticket` — `.agents/workflows/` reserved/empty)
  - [x] `docs/tasks.md` (Atomic tickets `T-01` through `T-19` across Phases 0–4)
  - [x] `backend/migrations/001_init_schema.sql` (Idempotent PostgreSQL 16 + `pgvector` + `pg_trgm` DDL for all 8 tables and 13 indexes; not yet executed against live DB)
  - [x] `.env.example` (Root placeholder template for DB, LLM, environment, and frontend API URL)
  - [x] `pyproject.toml` (Python 3.11+ config, FastAPI/SQLAlchemy/psycopg3 dependencies, `ruff`, strict `mypy` for `backend/app`, and `pytest` config)
  - [x] `backend/app/` skeleton (`core/config.py` with `postgresql+psycopg://` Neon normalization, `core/db.py`, `main.py` with `GET /health` & `GET /api/v1/health`, CORS for `http://localhost:3000`, `backend/tests/test_health.py` — verified offline via `ruff`/`mypy`/`pytest` and live against Neon with `"database": "connected"`)
  - [x] `frontend/` Next.js 16 App Router PWA shell (`strict: true`, Tailwind CSS v4, ESLint, `lucide-react`, `turbopack.root` configured in `next.config.ts`, system font stack for offline/CI-safe builds, `public/manifest.json` + SVG/PNG PWA icons, `src/app/layout.tsx` metadata, viewport & explicit `Readonly<{ children: React.ReactNode }>` prop typing, `AppShell` with accessible Student/Graduate tabs, `Ctrl+K` search placeholder, `AI Advisor` button placeholder, `MomentumBadge` 3-tier WCAG AA preview, `BackendStatus` non-blocking `/health` indicator, `.env.local.example` — verified via clean `.next` delete, `npx next typegen`, `npm run lint`, `npx tsc --noEmit`, `npm run build`, and live at `http://localhost:3000` connected to FastAPI `/health`)
  - [x] `.github/workflows/ci.yml` (GitHub Actions CI workflow on `push` to `main` and all `pull_request` events with parallel `python-qa` [`ruff check .`, `ruff format --check .`, `mypy backend/app pipeline/scripts`, `python -m pipeline.scripts.validate`, offline `pytest backend/tests pipeline/tests --cov=backend/app --cov=pipeline/scripts --cov-fail-under=80` with pip cache] and `frontend-qa` [Node 20 with npm cache on `frontend/package-lock.json`, `npm ci`, `npm run lint`, `npx next typegen`, `npx tsc --noEmit`, `npm run build`] — verified locally with zero secrets; fixed `pull_request: {}` YAML object schema and fresh-runner `LayoutProps` TS2304 failure)
  - [x] `pipeline/raw/` Vertical Slice #1 Data Analyst datasets (`sources_manifest.json` with 12 public sources, `nodes.json` with 12 student/graduate nodes, `edges.json` with 15 directed `pathway`/`requires`/`builds_to` edges matching `001_init_schema.sql`, `roi_profiles.json` with 7 INR fee/salary tier profiles marked `is_mock: true`, and `demand_history.csv` with 2020–2025 `role_data_analyst` series + raw factor inputs marked `is_mock: true`)
  - [x] `pipeline/scripts/validate.py` & `pipeline/tests/test_validate.py` (Pandera `DataFrameSchema` checks, manifest URL registration cross-check, ISO date/future-year rejection, FK/range/self-loop integrity checks, CLI `python -m pipeline.scripts.validate`, and 12 unit tests at `88.69%` coverage)
  - [x] `pipeline/scripts/scoring.py` & `pipeline/tests/test_scoring.py` (Market Momentum `v1.0` deterministic engine with `[-10%, +25%]` 3-year CAGR bounds, `70.0 + G >= 55.0` / `45.0` tier thresholds, strict Pydantic v2 `MarketScoreRecord` matching all 15 insertable `market_scores` SQL columns + `composite_score`/`tier_label`/`explanation_json` computed fields, CLI `python -m pipeline.scripts.scoring`, and 17 unit/boundary/E2E tests at `98%` line coverage)
  - [x] `pipeline/scripts/forecast.py`, `pipeline/scripts/load_db.py`, `pipeline/tests/test_forecast.py`, & `pipeline/tests/test_load_db.py` (Ridge/Linear demand forecaster `ridge_linear_v1` with `alpha=1.0` on centered year features, time-ordered 1–2 yr holdout MAPE/RMSE backtest, max 3-year horizon + Student-*t* 95% prediction intervals clipped `>= 0`, strict `DemandTimeseriesRecord` matching `demand_timeseries` columns, end-to-end idempotent `INSERT ... ON CONFLICT DO UPDATE` loader with `--dry-run`, Vertical Slice #1 `role_data_analyst` backtest `MAPE=0.53%`, `RMSE=0.79`, offline unit tests achieving `91%`/`98%` line coverage and `94.45%` total suite coverage, and live Neon load verified via `python -m pipeline.scripts.load_db` -> `DB UPSERT PASSED: nodes=12, edges=15, roi_profiles=7, market_scores=1, demand_timeseries=9`)
  - [x] `backend/app/models/schemas.py`, `backend/app/services/roadmap_service.py`, `backend/app/api/v1.py`, `backend/app/core/db.py` (`get_db` dependency), `backend/app/main.py` (`/api/v1` router mount), & `backend/tests/test_v1_api.py` (Implemented `GET /api/v1/roadmaps?mode=student|graduate` [with optional `root_id`, matching `nodes.mode` & `docs/architecture.md` §6.1.2], `GET /api/v1/nodes/{node_id}`, `GET /api/v1/nodes/{node_id}/forecast`, and `POST /api/v1/flags` aligned with `001_init_schema.sql` & `docs/architecture.md` §6; offline FastAPI + service tests verified via `ruff`, `mypy`, and `pytest` at `98.27%` `backend/app` coverage)
  - [x] `frontend/src/` T-09 Interactive Roadmap Canvas & Glass-Box Breakdown (`@xyflow/react` v13.1.0 forced light-mode via `className="light"` + `globals.css` `--xy-*` overrides + `@dagrejs/dagre` deterministic layout [`nodesep: 96`, `ranksep: 120`] in `lib/roadmapLayout.ts`, strict TypeScript API client & schemas in `lib/api.ts` + `types/api.ts`, persistent `DemoDataBanner`, interactive `RoadmapCanvas` + `RoadmapNodeCard` styling `pathway`/`requires`/`builds_to`/`pivot` edges, clickable WCAG AA `MomentumBadge`, accessible `ScoreBreakdownModal` with `0.30*G + 0.25*C + 0.20*S + 0.15*A + 0.10*D` sub-scores + rationales + raw inputs + pivot chips, `NodeSummaryStub` drawer stub, and `BackendStatus` 10s Neon cold-start retry + `refreshSignal` sync wired in `AppShell.tsx` — verified via `npx next typegen`, `npm run lint`, `npx tsc --noEmit`, and `npm run build` with zero errors)

---

## Architecture Decision Records (ADRs)

### ADR-001: Single Responsive Web App + PWA Instead of Native Multi-Platform Apps
- **Decision:** Build one Next.js (TypeScript) responsive web application packaged as an installable PWA covering mobile, laptop, and Windows OS.
- **Rationale:** Maintaining separate native Android/iOS/Windows codebases as a solo developer causes severe schedule risk with no added Data/AI portfolio value. Optional Tauri Windows packaging remains a low-effort v2 path.

### ADR-002: Vertical Slice Scope (Indian STEM, Engineering & Tech) for MVP
- **Decision:** Limit v1 to Class 10/12 PCM student pathways (4–5 degree routes, major exams) and 15–20 core STEM/Tech graduate roles.
- **Rationale:** Prevents the "manual content mill" trap while allowing deep engineering on automated ETL, explainable scoring, forecasting, and grounded RAG.

### ADR-003: PostgreSQL + `pgvector` as Unified Storage Engine
- **Decision:** Use a single managed PostgreSQL instance (Supabase or Neon free tier) for relational course/role graphs, historical demand time-series, RAG cache, and vector embeddings.
- **Rationale:** Eliminates multi-database sync overhead and stays within a $0 MVP FinOps budget.

### ADR-004: Competition Included Explicitly in Market Momentum Score
- **Decision:** Include Supply-to-Demand competition pressure as a weighted component of the Green/Orange/Red Market Momentum formula, and frame Red as "Contracting / Pivot Recommended" with suggested adjacent transitions.
- **Rationale:** Ignoring competition distorts real job-market viability for freshers; transparent glass-box weights withstand technical interview scrutiny.

### ADR-005: Market Momentum v1.0 Guardrail Thresholds, `[-10%, +25%]` CAGR Bounds, and `market_scores` Schema Alignment
- **Decision:** Standardize Market Momentum `formula_version = "v1.0"` on `[-10%, +25%]` 3-year demand CAGR normalization for `G`, require both `composite >= 70.0` AND `G >= 55.0` for `green` (routing high-composite low-growth roles to `orange`, and `< 45.0` to `red`), and align `MarketScoreRecord` fields directly with `market_scores` SQL columns (`momentum_score`, `raw_inputs`, `pivot_node_ids`, `computed_at`, provenance) while exposing `composite_score`, `tier_label`, and `explanation_json` as computed fields.
- **Rationale:** Prevents stagnant-growth roles from earning a `green` badge purely on high salary/resilience weights, keeps `[-10%, +25%]` sensitive to real Indian STEM hiring shifts, and ensures `load_db.py` (`T-07`) inserts cleanly into `001_init_schema.sql` without schema drift.

---

## Known Risks & Open Items
- Vertical Slice #1 `pipeline/raw/sources_manifest.json`, `nodes.json`, and `edges.json` use verified public institutional/documentation URLs (`is_mock: false`), while `roi_profiles.json` and `demand_history.csv` carry illustrative composite baseline figures honestly marked `is_mock: true` (triggering the UI `DEMO DATA` guardrail until raw NIRF/NCS/survey datasets are ingested and verified with `is_mock: false` in `T-16`).
- `knowledge_chunks.embedding` defaults to `vector(768)` (e.g., Gemini `text-embedding-004`); if a different embedding dimension is selected in `T-14`, update `backend/migrations/001_init_schema.sql` and log an ADR here before running ETL embeddings.