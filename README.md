# PathPulse — Data-First Career Intelligence Platform

PathPulse pairs interactive Indian STEM education and career roadmaps with an auditable Data Engineering, forecasting, and citation-locked RAG backend. Every Market Momentum badge, demand forecast, ROI payback estimate, and AI Advisor answer is anchored to verified public sources (`is_mock = false`), deterministic formulas, and explicit provenance metadata.

- **Web & Installable PWA:** https://path-pulse-eight.vercel.app/
- **Live Methodology & Data Health UI:** https://path-pulse-eight.vercel.app/methodology
- **API Health Check:** https://pathpulse-api.onrender.com/health
- **Methodology JSON Snapshot:** https://pathpulse-api.onrender.com/api/v1/methodology
- **Repository:** https://github.com/CaptainShivamTiwari/PathPulse

> **Live Cold-Start Note:** The FastAPI backend runs on Render's free tier (`plan: free`). The frontend includes a 60-second wake-up flow with an elapsed timer and automatic retry when the service wakes from sleep.

---

## Verified Production Metrics

All figures below reflect the current shipped `v2.0.0` dataset, CI/offline test runs, and live Neon/Render/Vercel verification (`is_mock = false` across all tables).

| Category | Metric | Verified Value |
| :--- | :--- | :--- |
| **Knowledge Graph** | Total nodes (`student` / `graduate`) | `100` (`18` student, `82` graduate) |
| **Roles & Content** | Graduate roles (`green` / `orange` / `red`) | `27` (`12` green / `13` orange / `2` red) |
| **Skills & Projects** | Skills/tools · Portfolio projects | `29` skills/tools · `26` projects |
| **Relationships** | Directed edges (`pathway`, `requires`, `builds_to`, `pivot`) | `223` |
| **Financial Data** | Tuition & salary ROI profiles | `67` |
| **Demand Series** | Historical rows (`2020–2025`, `n=6` each) · Total `demand_timeseries` rows | `162` historical · `243` total |
| **Source Registry** | Live HTTP-200 verified authorities (`sources_origin: "manifest"`) | `44` |
| **RAG Corpus** | L2-normalized 768-d `gemini-embedding-001` chunks (`pgvector`) | `205` (`RAG_SIMILARITY_THRESHOLD = 0.65`) |
| **Forecast Backtest** | 2-year time-ordered holdout MAPE (`ridge_linear_v1`) | `4.99%` mean · `9.49%` max |
| **Offline RAG Eval** | `pipeline/eval/rag_golden_20.json` (offline corpus embedder) | `15/15` grounded · `5/5` refusal |
| **Offline RAG Eval** | `pipeline/eval/rag_golden_40.json` (offline corpus embedder) | `30/30` grounded · `10/10` refusal |
| **Live RAG Refusal Probe** | Untracked B.Tech branch decoys (`gemini-embedding-001` + Layer-2 LLM) | `3/3` verbatim refusals (`citations: []`) |
| **Python QA** | `pytest` (`--cov=backend/app --cov=pipeline/scripts`) | `92` passed · `0` warnings · `95.33%` coverage |
| **Key Module Coverage** | `rate_limit.py` · `embed_chunks.py` · `main.py` · `v1.py` | `100%` · `99%` · `98%` · `97%` |
| **Frontend E2E** | Playwright Chromium smoke & workflow specs (`frontend/e2e/`) | `18` specs across `7` `*.spec.ts` files |
| **Security & Headers** | Vercel CSP / headers · Render API CORS / headers / `Cache-Control` | Verified (see [Security & Caching Headers](#security--caching-headers)) |

---

## Architecture Overview

```text
44 Verified Public Sources (NCERT/CBSE, NTA JEE/CUET, NIMCET, GATE, State CETs,
                            AICTE, UGC, NIRF, IITM BS DS, NCS, SO Survey, GitHub, WEF, Official Docs)
        │
        ▼
[1] Batch Python ETL (`pipeline/scripts/`)
    • Pandera schema & manifest provenance checks (`validate.py`)
    • Deterministic Market Momentum v1.0 scoring (`scoring.py`)
    • Ridge regression (alpha=1.0) + 95% Student-t CI + 2-yr holdout MAPE (`forecast.py`)
    • Chunking, L2-normalized 768-d `gemini-embedding-001` & guarded stale pruning (`embed_chunks.py`)
        │  (Monthly GitHub Actions refresh: `.github/workflows/etl_refresh.yml`)
        ▼
[2] Neon PostgreSQL 16 + pgvector + pg_trgm (`backend/migrations/001_init_schema.sql`)
    • 100 nodes, 223 edges, 67 ROI profiles, 27 market scores, 243 demand_timeseries rows
    • 205 L2-normalized vector(768) knowledge chunks (HNSW cosine index), 7-day rag_cache, content_flags
        │
        ▼
[3] FastAPI Intelligence API (`backend/app/`, Render)
    • GET /health, /api/v1/health, /api/v1/methodology, /api/v1/roadmaps, /api/v1/search
    • GET /api/v1/nodes/{id}, /api/v1/nodes/{id}/forecast
    • POST /api/v1/simulator/skill-gap, /api/v1/roi/calculate, /api/v1/flags (10/hr/IP)
    • POST /api/v1/advisor/query (citation-locked RAG, 10/hr/IP + 100/day global circuit breaker)
        │
        ▼
[4] Next.js 16 App Router PWA (`frontend/`, Vercel)
    • React Flow interactive trees (100-node full DOM, minZoom 0.15, dagre layout)
    • Glass-Box Market Momentum badges, Recharts 95% CI charts, Skill-Gap overlay & ROI calculator
    • Citation-locked AI Advisor thread, Side-by-Side Compare, /methodology sandbox, Print PDF & SW v2
```

For full SQL schemas, scoring math, forecasting equations, and `/api/v1` contracts, see [docs/architecture.md](docs/architecture.md).

---

## Key Capabilities (`P2-04` – `P2-09`)

- **Interactive Roadmaps & Glass-Box Scoring (`P2-04`):** Dual **Student** (`18` nodes incl. Class 10/12 PCM, JEE, CUET, NIMCET, GATE, State CETs, B.Tech, B.Sc DS/CS, BCA, MCA, Polytechnic, M.Tech/MS) and **Graduate** (`82` nodes incl. `27` STEM/Tech roles) React Flow graphs, plain-English compact toolbar, dismissible onboarding starter bar, graduate tier quick filters, `Fit View`, 1-hop hover/select path highlighting, and **Side-by-Side Compare** (`CompareModal`) with ROI breakeven estimates and shared/unique skills.
- **Resilient UX, Sharing & Print Export (`P2-05`):** 60-second cold-start wake-up indicator with automatic/manual retry (`AbortController`), shareable URL query state (`replaceState`), `localStorage` node bookmarks (`pathpulse_bookmarks_v1`), and dependency-free A4 print-ready career plans (`PrintCareerPlan.tsx`).
- **Transparent `/methodology` & Weight Sandbox (`P2-06`):** Live read-only `GET /api/v1/methodology` snapshot (`Cache-Control: no-store`) powering an interactive auto-normalized `G/C/S/A/D` weight sandbox, sortable holdout backtest scorecard, and searchable/filterable directory of all `44` source authorities.
- **Persistent Advisor Thread & Action Plan (`P2-07`):** Safe-JSX markdown rendering with numbered `[1]`/`[2]` superscript citations (zero raw `chunk_*` leakage), `sessionStorage`-persisted multi-turn advisor threads (`20` turns max), deterministic Week-by-Week Skill-Gap Action Plan with stable `${roleNodeId}::${itemNodeId}` progress tracking, pinned compare pairs (`A vs B == B vs A`), and enhanced A4 PDF output.
- **Expanded Corpus & Dual RAG Eval Gates (`P2-08`):** `44` live HTTP-200 verified sources, `100` nodes, `223` edges, `67` ROI profiles, `205` L2-normalized `gemini-embedding-001` chunks with transactional `prune_stale=True` cleanup, plus companion offline evaluation suites (`rag_golden_20.json` and `rag_golden_40.json`) wired into both CI and monthly ETL workflows.
- **Production Security, Performance & WCAG/A11y Audit (`P2-09`):** Scoped CSP and security headers, tightened CORS, proxy-validated IP rate limiting on both `/advisor/query` and `/flags`, `robots.ts`/`sitemap.ts`/OpenGraph metadata, `React.memo` + structural-sharing graph optimization (keeping full 100-node DOM for keyboard/screen-reader accessibility), skip-to-content links, `>= 44×44px` touch targets, `aria-live="polite"` announcements, and `prefers-reduced-motion` support.

---

## Security & Caching Headers

- **Frontend (`frontend/next.config.ts`):** Applies `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and a scoped `Content-Security-Policy` on `/(.*)` (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, no deprecated `interest-cohort`). `upgrade-insecure-requests` is gated on `VERCEL === "1"` or an `https://` `NEXT_PUBLIC_API_URL` so local HTTP `next start` / Playwright remains functional. `/sw.js` uses `Cache-Control: no-cache, no-store, must-revalidate` with `Service-Worker-Allowed: /`; `/manifest.json` uses `application/manifest+json; charset=utf-8` with `max-age=3600`.
- **Backend (`backend/app/main.py` & `backend/app/api/v1.py`):** Restricts CORS to configured origins (`GET, POST, OPTIONS`, headers `Accept, Content-Type`, `expose_headers=["Retry-After"]`). Adds `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, and `Permissions-Policy` to every response. Public read endpoints (`/api/v1/roadmaps`, `/api/v1/nodes/{node_id}`, `/api/v1/nodes/{node_id}/forecast`) return `Cache-Control: public, max-age=60, stale-while-revalidate=300`; `/health`, `/api/v1/health`, `/api/v1/methodology`, `/api/v1/search`, and all `POST` endpoints return `Cache-Control: no-store`.
- **Abuse Controls (`backend/app/core/rate_limit.py`):** Sliding-window in-memory limiters enforce `10 req/hr/IP` + `100 global req/day` on `POST /api/v1/advisor/query` and `10 req/hr/IP` on `POST /api/v1/flags` (`HTTP 429` with `Retry-After`). Client IPs are extracted via `ipaddress`-validated `CF-Connecting-IP` → `True-Client-IP` → first valid `X-Forwarded-For` → `request.client.host`, with expired-bucket pruning.

---

## Local Development Setup

### Prerequisites
- Python **3.11+** (`venv` or `uv`)
- Node.js **20+** and `npm`
- PostgreSQL 16 with `pgvector` and `pg_trgm` (local or [Neon](https://neon.tech/) free tier)

### 1. Environment Variables
```bash
cp .env.example .env
cp frontend/.env.local.example frontend/.env.local
```

| Variable | File | Default / Example | Purpose |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | `.env` | `postgresql://USER:PASSWORD@HOST:5432/pathpulse?sslmode=require` | PostgreSQL 16 + `pgvector` connection string |
| `LLM_API_KEY` | `.env` | `your-llm-api-key-here` | Gemini API key for live embeddings & `/api/v1/advisor/query` |
| `LLM_MODEL` | `.env` | `gemini-3.5-flash-lite` | Advisor generation model |
| `LLM_EMBEDDING_MODEL` | `.env` | `gemini-embedding-001` | 768-d Matryoshka embedding model (L2-normalized client-side) |
| `RAG_SIMILARITY_THRESHOLD` | `.env` | `0.65` | Minimum cosine similarity for Layer-1 retrieval gating |
| `ENVIRONMENT` | `.env` | `development` | Runtime mode (`development` \| `production`) |
| `CORS_ORIGINS` | `.env` | `http://localhost:3000` | Comma-separated allowed origins (wildcard `*` rejected) |
| `NEXT_PUBLIC_API_URL` | `frontend/.env.local` | `http://127.0.0.1:8000` | FastAPI base URL used by the Next.js client (no trailing slash) |

### 2. Python Environment, Schema & Seed Data
```bash
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS/Linux:        source .venv/bin/activate
pip install --upgrade pip
pip install -e ".[dev]"

psql "$DATABASE_URL" -f backend/migrations/001_init_schema.sql

python -m pipeline.scripts.validate
python -m pipeline.scripts.load_db
# Use --offline only for local non-production tests; omit for live Gemini embeddings
python -m pipeline.scripts.embed_chunks --offline
```

### 3. Run Locally
```bash
# Terminal 1 — FastAPI (http://127.0.0.1:8000)
uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000

# Terminal 2 — Next.js PWA (http://localhost:3000)
cd frontend
npm ci
npm run dev
```

---

## Testing & QA Commands

These match [`.github/workflows/ci.yml`](.github/workflows/ci.yml):

```bash
# Python static checks, validation, offline RAG eval gates & pytest coverage
ruff check .
ruff format --check .
mypy backend/app pipeline/scripts
python -m pipeline.scripts.validate
python -m pipeline.scripts.eval_rag --offline
python -m pipeline.scripts.eval_rag --offline --cases pipeline/eval/rag_golden_40.json
pytest backend/tests pipeline/tests --cov=backend/app --cov=pipeline/scripts --cov-fail-under=80

# Frontend typegen, lint, strict tsc, build & Playwright E2E (18 specs)
cd frontend
npm ci
npm run lint
npx next typegen
npx tsc --noEmit
npm run build
npx playwright install --with-deps chromium
npm run test:e2e
```

---

## Data Provenance & Transparency Disclosure

- **Zero Silent Mock Data:** Every fact table (`nodes`, `edges`, `market_scores`, `demand_timeseries`, `roi_profiles`, `knowledge_chunks`) enforces non-null `source_url`, `collected_at`, and `is_mock` columns in PostgreSQL and Pandera validation. All `v2.0.0` records carry `is_mock = false`.
- **Composite Benchmark Estimates vs. Official Authority Docs:** Official policy, exam eligibility, curriculum structures, and documentation URLs are anchored to the `44` HTTP-200 verified authorities registered in [`pipeline/raw/sources_manifest.json`](pipeline/raw/sources_manifest.json) (NCERT/CBSE, NTA JEE/CUET, NIMCET, GATE, State CETs, AICTE, UGC, NIRF, IITM BS DS, NCS India, Stack Overflow Developer Survey, GitHub Octoverse, WEF Future of Jobs, and official tooling documentation). Indexed 2020–2025 demand series (`index_base_100`) and fresher INR `P25` / `Median` / `P75` compensation bands are curated composite estimates anchored to those published reports rather than verbatim raw government CSV tables, and are disclosed explicitly in `data_basis` / `estimation_note` metadata and [docs/backtest_report.md](docs/backtest_report.md).
- **Offline vs. Live RAG Evaluation:** `rag_golden_20.json` and `rag_golden_40.json` verify retrieval formatting, citation adherence, and refusal contracts offline using a deterministic corpus TF-IDF + SVD embedder (`OfflineCorpusEmbeddingProvider`), whereas live production behavior is governed by L2-normalized `gemini-embedding-001` vectors in Neon `pgvector` and `gemini-3.5-flash-lite` Layer-2 grounding.

---

## Deployment Blueprint ($0/mo Stack)

PathPulse deploys on **Neon** (PostgreSQL 16 + `pgvector`), **Render** ([`render.yaml`](render.yaml) — Python `3.11.11`, `plan: free`), and **Vercel** ([`frontend/vercel.json`](frontend/vercel.json) — `Root Directory: frontend`). Monthly dataset validation, scoring, holdout backtesting, RAG eval gates, and live Neon refresh run via [`.github/workflows/etl_refresh.yml`](.github/workflows/etl_refresh.yml) (`0 2 1 * *`).

To prevent silent vector corruption, the monthly workflow fails loudly (`exit 1`) if `DATABASE_URL` is configured without `LLM_API_KEY`, refusing to overwrite live `gemini-embedding-001` chunks with offline hash vectors.

---

## Engineering Documentation

- [docs/rag_postmortem.md](docs/rag_postmortem.md) — Production RAG calibration, Render `site-packages` manifest incident, stale chunk pruning, security & frontend postmortem.
- [docs/backtest_report.md](docs/backtest_report.md) — Full `v1.0` Market Momentum table (`27` roles) and 2-year holdout Ridge backtest scorecard (`4.99%` mean / `9.49%` max MAPE).
- [docs/architecture.md](docs/architecture.md) — Database schema, scoring formula, forecasting math, source manifest contract, and `/api/v1` endpoint specification.
- [CHANGELOG.md](CHANGELOG.md) — Release notes for `v2.0.0` (`2026-12-31`).
