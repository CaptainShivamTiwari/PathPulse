# PathPulse — Data-First Career Intelligence Platform

PathPulse combines interactive STEM education and career roadmaps with an auditable Data Engineering & ML backend. Every Market Momentum badge, historical demand forecast, financial ROI payback estimate, and AI advisor answer is backed by verified public-source datasets (`is_mock = false`), deterministic formulas, and explicit source citations.

---

## Live Deployment (Production)

> Replace these placeholders after completing the Neon, Render, and Vercel deployment steps below.

| Surface | URL | Status |
| :--- | :--- | :--- |
| **Web & Installable PWA (Vercel)** | `https://<your-app>.vercel.app` | Pending live deploy |
| **Intelligence API (Render)** | `https://<your-api>.onrender.com` | Pending live deploy |
| **API Health Check** | `https://<your-api>.onrender.com/health` | Pending live deploy |

---

## Architecture Summary

```text
Curated Public Sources (NIRF, AICTE, NTA/GATE, Stack Overflow, GitHub Octoverse, WEF, NCS)
        │
        ▼
[1] Batch Python ETL (`pipeline/scripts/`)
    • Pandera schema & manifest provenance validation (`validate.py`)
    • Deterministic Market Momentum v1.0 scoring (`scoring.py`)
    • Ridge regression + 95% CI + holdout MAPE backtests (`forecast.py`)
    • Knowledge chunking & 768-d embeddings (`embed_chunks.py`)
        │  (Monthly GitHub Actions refresh: `.github/workflows/etl_refresh.yml`)
        ▼
[2] PostgreSQL 16 + pgvector + pg_trgm (`backend/migrations/001_init_schema.sql`)
    • 70 nodes (16 student pathways + 54 graduate roles/skills/projects), 140 edges
    • 37 ROI profiles, 153 demand timeseries rows, 124 grounded RAG chunks, 7-day `rag_cache`
        │
        ▼
[3] FastAPI Intelligence API (`backend/app/`)
    • `/health`, `/api/v1/roadmaps`, `/api/v1/nodes/{id}`, `/api/v1/nodes/{id}/forecast`
    • `/api/v1/search`, `/api/v1/simulator/skill-gap`, `/api/v1/roi/calculate`, `/api/v1/flags`
    • `/api/v1/advisor/query` (citation-locked RAG + 10/hr/IP + 100/day global circuit breaker)
        │
        ▼
[4] Next.js 16 App Router PWA (`frontend/`)
    • React Flow interactive trees + WCAG AA Market Momentum badges + Glass-Box modal
    • Recharts historical + 3-year Ridge forecast + 95% CI band
    • ROI Payback Calculator, Skill-Gap Overlay, `Ctrl+K` Global Search, Service Worker (`/sw.js`)
```

---

## Local Development Setup

### Prerequisites
- Python **3.11+** (recommended: `uv` or `venv`)
- Node.js **20+** and `npm`
- PostgreSQL 16 with `pgvector` and `pg_trgm` (local or [Neon](https://neon.tech/) free tier)

### 1. Environment Configuration
```bash
cp .env.example .env
cp frontend/.env.local.example frontend/.env.local
```
Populate `DATABASE_URL` (PostgreSQL + `pgvector`) and optionally `LLM_API_KEY` (Gemini API key for live `/api/v1/advisor/query` and live embeddings) inside `.env`.

### 2. Python Environment, Schema & Seed Data
```bash
# Install Python dependencies (using uv or pip)
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS/Linux:        source .venv/bin/activate
pip install --upgrade pip
pip install -e ".[dev]"

# Apply PostgreSQL schema (requires pgvector + pg_trgm extensions)
psql "$DATABASE_URL" -f backend/migrations/001_init_schema.sql

# Validate datasets, load tables, and generate knowledge chunks
python -m pipeline.scripts.validate
python -m pipeline.scripts.load_db
# Add --offline for deterministic local hash embeddings, or omit for Gemini embeddings
python -m pipeline.scripts.embed_chunks --offline
```

### 3. Run Backend & Frontend Locally
```bash
# Terminal 1: FastAPI (http://127.0.0.1:8000)
uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000

# Terminal 2: Next.js PWA (http://localhost:3000)
cd frontend
npm ci
npm run dev
```

### 4. Local Quality & Test Suite
```bash
# Backend + ETL QA (offline-safe, zero secrets required)
ruff check .
ruff format --check .
mypy backend/app pipeline/scripts
python -m pipeline.scripts.validate
python -m pipeline.scripts.eval_rag --offline
pytest --cov=backend/app --cov=pipeline/scripts --cov-fail-under=80

# Frontend static & E2E QA
cd frontend
npx next typegen
npm run lint
npx tsc --noEmit
npm run build
npm run test:e2e
```

---

## Zero-Cost Production Deployment Guide ($0/mo Stack)

PathPulse is engineered to stay within a **$0/month** MVP FinOps budget ([docs/economics.md](docs/economics.md)) using **Neon** + **Render** + **Vercel**.

### Step 1: Database — Neon PostgreSQL (`pgvector`)
1. Create a free Neon project (PostgreSQL 16).
2. Enable extensions and apply the schema once:
   ```bash
   psql "<NEON_DATABASE_URL>" -f backend/migrations/001_init_schema.sql
   ```
3. Load verified datasets and RAG embeddings into Neon:
   ```bash
   DATABASE_URL="<NEON_DATABASE_URL>" python -m pipeline.scripts.load_db
   DATABASE_URL="<NEON_DATABASE_URL>" LLM_API_KEY="<GEMINI_API_KEY>" python -m pipeline.scripts.embed_chunks
   ```
4. *(Recommended)* Add `DATABASE_URL` and `LLM_API_KEY` to **GitHub Repository Secrets** so [`.github/workflows/etl_refresh.yml`](.github/workflows/etl_refresh.yml) keeps Neon refreshed monthly on the 1st at 02:00 UTC.

### Step 2: Backend — Render Web Service (`render.yaml`)
1. Connect this repository in Render via **New → Blueprint** (reads [`render.yaml`](render.yaml) automatically):
   - **Runtime:** Python `3.11.11` (`plan: free`)
   - **Build Command:** `pip install --upgrade pip && pip install --no-cache-dir .`
   - **Start Command:** `uvicorn backend.app.main:app --host 0.0.0.0 --port $PORT`
   - **Health Check:** `/health`
2. When Render prompts for `sync: false` secrets, provide:
   - `DATABASE_URL`: Neon pooled/direct connection string (`?sslmode=require`)
   - `LLM_API_KEY`: Gemini API key (configure a hard monthly spend limit in Google AI Studio)
   - `CORS_ORIGINS`: Temporary placeholder `http://localhost:3000`, then update to your live Vercel origin (comma-separated, no trailing slash, e.g. `https://pathpulse.vercel.app`) once Step 3 completes.
3. Verify `https://<your-api>.onrender.com/health` returns `"status": "ok"` and `"database": "connected"`.

### Step 3: Frontend PWA — Vercel
1. Import this repository in Vercel (**New Project**) and set:
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Next.js` (matches [`frontend/vercel.json`](frontend/vercel.json))
   - **Environment Variable:** `NEXT_PUBLIC_API_URL=https://<your-api>.onrender.com` (no trailing slash)
2. Deploy to obtain `https://<your-app>.vercel.app`.
3. Update `CORS_ORIGINS` on Render to `https://<your-app>.vercel.app` (or comma-separated production + custom domain origins) and redeploy/restart Render if needed.

### Step 4: Post-Deploy Live Verification Checklist
- [ ] `GET https://<your-api>.onrender.com/health` returns `200 OK` with `"database": "connected"`.
- [ ] Vercel site loads Graduate & Student roadmaps with **no** `"DEMO DATA — NOT VERIFIED"` banner.
- [ ] Browser DevTools confirms clean CORS headers (no wildcard `*`) and `/sw.js` + `/manifest.json` load with `200 OK`.
- [ ] `POST https://<your-api>.onrender.com/api/v1/advisor/query` enforces `10 req/hr/IP` (`HTTP 429` on the 11th uncached/distinct request from the same `X-Forwarded-For` IP).
- [ ] Installable as a standalone PWA on Chrome/Edge (Windows/macOS) and mobile browsers.
