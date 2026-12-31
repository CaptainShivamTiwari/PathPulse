# System Architecture & Data Engineering Specification — PathPulse

- **Version:** 1.0 (MVP)
- **Pattern:** Data-First Batch-Precomputed Intelligence Platform
- **Stack:** Next.js (TypeScript, React Flow, Recharts) + FastAPI (Python 3.11+) + PostgreSQL (`pgvector`) + GitHub Actions ETL

---

## 1. High-Level Data Flow

```text
[Curated Public Sources: NIRF, AICTE, Exam Portals, Public Job/Survey Datasets]
                                      |
                                      v
      +----------------------------------------------------------------+
      |  STAGE 1: Batch Python ETL (`pipeline/scripts/`)               |
      |  - Ingest CSV/JSON -> Pandera Schema & Provenance Validation   |
      |  - Deterministic Market Momentum Scoring (`scoring.py`)        |
      |  - Time-Series Regression + 95% CI + Holdout Backtest          |
      |  - Chunk & Embed Verified Docs into `pgvector`                 |
      +----------------------------------------------------------------+
                                      | (Scheduled Monthly via GitHub Actions)
                                      v
      +----------------------------------------------------------------+
      |  STAGE 2: Unified Database (PostgreSQL + pgvector)             |
      |  - Nodes, Edges, Pathways, Market Scores, Time-Series, ROI     |
      |  - Vector Knowledge Chunks, RAG Cache, Outdated Info Flags     |
      +----------------------------------------------------------------+
                                      |
                                      v
      +----------------------------------------------------------------+
      |  STAGE 3: FastAPI Intelligence API (`backend/app/`)            |
      |  - Read-Only Roadmap, Score Breakdown, Forecast & ROI Routes   |
      |  - Skill-Gap Pivot Engine (Set Overlap & Bridge Computation)   |
      |  - Citation-Locked RAG Advisor + Cache + IP Rate Limiter       |
      +----------------------------------------------------------------+
                                      |
                                      v
      +----------------------------------------------------------------+
      |  STAGE 4: Responsive Web + PWA Client (`frontend/`)            |
      |  - Student vs. Graduate Mode Switch                            |
      |  - React Flow Interactive Trees + Explainability Modals        |
      |  - Recharts Historical + 95% CI Forecast Charts                |
      +----------------------------------------------------------------+
```

---

## 2. Database Schema (PostgreSQL 16 + `pgvector`)

All relational graph entities, precomputed Market Momentum scores, historical/forecasted time-series, ROI profiles, RAG vector chunks, response caches, and community flags reside in a single PostgreSQL 16 database with `pgvector` enabled.

### 2.1 Mandatory Provenance Invariant
Per `docs/rules.md` (Rule 1.1), **every fact table** (`nodes`, `edges`, `market_scores`, `demand_timeseries`, `roi_profiles`, `knowledge_chunks`) MUST enforce non-null provenance columns at the database constraint level:
- `source_url TEXT NOT NULL CHECK (length(trim(source_url)) > 0)`
- `collected_at DATE NOT NULL`
- `is_mock BOOLEAN NOT NULL DEFAULT false`

Operational tables (`rag_cache`, `content_flags`) are derived from verified chunks or user submissions and do not represent external factual claims.

### 2.2 Extensions & Table Definitions (`backend/migrations/001_init_schema.sql`)

```sql
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. Career & Education Graph Nodes
CREATE TABLE nodes (
    node_id        TEXT PRIMARY KEY,
    slug           TEXT NOT NULL UNIQUE,
    title          TEXT NOT NULL,
    mode           TEXT NOT NULL CHECK (mode IN ('student', 'graduate')),
    node_type      TEXT NOT NULL CHECK (
                       node_type IN (
                           'stage', 'exam', 'degree', 'specialization',
                           'role', 'skill', 'tool', 'project'
                       )
                   ),
    summary        TEXT NOT NULL,
    metadata       JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_verified  DATE NOT NULL,
    source_url     TEXT NOT NULL CHECK (length(trim(source_url)) > 0),
    collected_at   DATE NOT NULL,
    is_mock        BOOLEAN NOT NULL DEFAULT false,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Directed Roadmap & Pivot Edges
CREATE TABLE edges (
    edge_id         TEXT PRIMARY KEY,
    source_node_id  TEXT NOT NULL REFERENCES nodes(node_id) ON DELETE CASCADE,
    target_node_id  TEXT NOT NULL REFERENCES nodes(node_id) ON DELETE CASCADE,
    edge_type       TEXT NOT NULL CHECK (
                        edge_type IN ('pathway', 'requires', 'builds_to', 'pivot')
                    ),
    weight          NUMERIC(4,2) NOT NULL DEFAULT 1.00 CHECK (weight > 0),
    condition_label TEXT,
    source_url      TEXT NOT NULL CHECK (length(trim(source_url)) > 0),
    collected_at    DATE NOT NULL,
    is_mock         BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT uq_edges_src_tgt_type UNIQUE (source_node_id, target_node_id, edge_type),
    CONSTRAINT chk_edges_no_self_loop CHECK (source_node_id <> target_node_id)
);

-- 3. Precomputed Market Momentum Scores (Glass-Box Explainability)
CREATE TABLE market_scores (
    score_id          BIGSERIAL PRIMARY KEY,
    node_id           TEXT NOT NULL REFERENCES nodes(node_id) ON DELETE CASCADE,
    formula_version   TEXT NOT NULL DEFAULT '1.0',
    growth_score      NUMERIC(5,2) NOT NULL CHECK (growth_score BETWEEN 0 AND 100),
    competition_score NUMERIC(5,2) NOT NULL CHECK (competition_score BETWEEN 0 AND 100),
    salary_score      NUMERIC(5,2) NOT NULL CHECK (salary_score BETWEEN 0 AND 100),
    resilience_score  NUMERIC(5,2) NOT NULL CHECK (resilience_score BETWEEN 0 AND 100),
    confidence_score  NUMERIC(5,2) NOT NULL CHECK (confidence_score BETWEEN 0 AND 100),
    momentum_score    NUMERIC(5,2) NOT NULL CHECK (momentum_score BETWEEN 0 AND 100),
    tier              TEXT NOT NULL CHECK (tier IN ('green', 'orange', 'red')),
    pivot_node_ids    TEXT[] NOT NULL DEFAULT '{}',
    raw_inputs        JSONB NOT NULL DEFAULT '{}'::jsonb,
    computed_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    source_url        TEXT NOT NULL CHECK (length(trim(source_url)) > 0),
    collected_at      DATE NOT NULL,
    is_mock           BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT uq_market_scores_node_ver UNIQUE (node_id, formula_version)
);

-- 4. Historical & Forecasted Demand Time-Series
CREATE TABLE demand_timeseries (
    series_id      BIGSERIAL PRIMARY KEY,
    node_id        TEXT NOT NULL REFERENCES nodes(node_id) ON DELETE CASCADE,
    period_year    SMALLINT NOT NULL CHECK (period_year BETWEEN 2010 AND 2040),
    is_forecast    BOOLEAN NOT NULL DEFAULT false,
    demand_index   NUMERIC(8,2) NOT NULL CHECK (demand_index >= 0),
    ci_lower       NUMERIC(8,2) CHECK (ci_lower IS NULL OR ci_lower >= 0),
    ci_upper       NUMERIC(8,2) CHECK (ci_upper IS NULL OR ci_upper >= 0),
    model_type     TEXT,
    backtest_mape  NUMERIC(6,2) CHECK (backtest_mape IS NULL OR backtest_mape >= 0),
    sample_size    SMALLINT CHECK (sample_size IS NULL OR sample_size > 0),
    unit           TEXT NOT NULL DEFAULT 'index_base_100',
    source_url     TEXT NOT NULL CHECK (length(trim(source_url)) > 0),
    collected_at   DATE NOT NULL,
    is_mock        BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT uq_demand_node_year_type UNIQUE (node_id, period_year, is_forecast),
    CONSTRAINT chk_forecast_fields CHECK (
        (is_forecast = false)
        OR (
            ci_lower IS NOT NULL
            AND ci_upper IS NOT NULL
            AND ci_upper >= ci_lower
            AND model_type IS NOT NULL
            AND backtest_mape IS NOT NULL
            AND sample_size IS NOT NULL
        )
    )
);

-- 5. Tuition & Entry Salary ROI Profiles
CREATE TABLE roi_profiles (
    roi_id                  BIGSERIAL PRIMARY KEY,
    node_id                 TEXT NOT NULL REFERENCES nodes(node_id) ON DELETE CASCADE,
    tier_key                TEXT NOT NULL CHECK (tier_key IN ('govt', 'private', 'self_paced')),
    tier_label              TEXT NOT NULL,
    tuition_min_inr         INTEGER NOT NULL CHECK (tuition_min_inr >= 0),
    tuition_max_inr         INTEGER NOT NULL CHECK (tuition_max_inr >= tuition_min_inr),
    duration_months         SMALLINT NOT NULL CHECK (duration_months > 0),
    entry_salary_p25_inr    INTEGER NOT NULL CHECK (entry_salary_p25_inr >= 0),
    entry_salary_median_inr INTEGER NOT NULL CHECK (entry_salary_median_inr >= entry_salary_p25_inr),
    entry_salary_p75_inr    INTEGER NOT NULL CHECK (entry_salary_p75_inr >= entry_salary_median_inr),
    hub_cities              TEXT[] NOT NULL DEFAULT '{}',
    source_url              TEXT NOT NULL CHECK (length(trim(source_url)) > 0),
    collected_at            DATE NOT NULL,
    is_mock                 BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT uq_roi_node_tier UNIQUE (node_id, tier_key)
);

-- 6. Grounded RAG Vector Knowledge Chunks
CREATE TABLE knowledge_chunks (
    chunk_id     TEXT PRIMARY KEY,
    node_id      TEXT REFERENCES nodes(node_id) ON DELETE SET NULL,
    title        TEXT NOT NULL,
    content      TEXT NOT NULL,
    metadata     JSONB NOT NULL DEFAULT '{}'::jsonb,
    embedding    vector(768) NOT NULL,
    source_url   TEXT NOT NULL CHECK (length(trim(source_url)) > 0),
    collected_at DATE NOT NULL,
    is_mock      BOOLEAN NOT NULL DEFAULT false,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. RAG Query Cache (7-Day TTL, Purged on ETL Refresh)
CREATE TABLE rag_cache (
    cache_key        TEXT PRIMARY KEY,
    normalized_query TEXT NOT NULL,
    answer           TEXT NOT NULL,
    citations        JSONB NOT NULL DEFAULT '[]'::jsonb,
    refused          BOOLEAN NOT NULL DEFAULT false,
    model_name       TEXT NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at       TIMESTAMPTZ NOT NULL
);

-- 8. Community Outdated-Info Flags
CREATE TABLE content_flags (
    flag_id              BIGSERIAL PRIMARY KEY,
    node_id              TEXT NOT NULL REFERENCES nodes(node_id) ON DELETE CASCADE,
    reason               TEXT NOT NULL CHECK (
                             reason IN ('outdated_fee', 'wrong_eligibility', 'stale_salary', 'broken_link', 'other')
                         ),
    details              TEXT,
    suggested_source_url TEXT,
    reporter_ip_hash     TEXT,
    status               TEXT NOT NULL DEFAULT 'open' CHECK (
                             status IN ('open', 'reviewed', 'resolved', 'dismissed')
                         ),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolved_at          TIMESTAMPTZ
);
```

### 2.3 Required Indexes

```sql
CREATE INDEX idx_nodes_mode_type ON nodes (mode, node_type);
CREATE INDEX idx_nodes_is_mock ON nodes (is_mock);
CREATE INDEX idx_nodes_title_trgm ON nodes USING gin (title gin_trgm_ops);
CREATE INDEX idx_nodes_search_tsv ON nodes USING gin (
    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(summary, ''))
);

CREATE INDEX idx_edges_source ON edges (source_node_id);
CREATE INDEX idx_edges_target ON edges (target_node_id);

CREATE INDEX idx_market_scores_node_tier ON market_scores (node_id, tier);
CREATE INDEX idx_demand_timeseries_node_year ON demand_timeseries (node_id, period_year);
CREATE INDEX idx_roi_profiles_node_tier ON roi_profiles (node_id, tier_key);

CREATE INDEX idx_knowledge_chunks_node ON knowledge_chunks (node_id);
CREATE INDEX idx_knowledge_chunks_embedding_hnsw ON knowledge_chunks
    USING hnsw (embedding vector_cosine_ops);

CREATE INDEX idx_rag_cache_expires_at ON rag_cache (expires_at);
CREATE INDEX idx_content_flags_node_status ON content_flags (node_id, status);
```

> **Embedding Dimension Note:** `vector(768)` targets 768-d Matryoshka embeddings from Gemini `gemini-embedding-001` (`outputDimensionality: 768`, L2-normalized after retrieval because vectors below 3072 dims are not pre-normalized by the API). If a different embedding dimension is selected, update the migration column and `docs/memory.md` via an ADR before running ETL embeddings.

---

## 3. Market Momentum Score v1.0 Formula & Thresholds

All Market Momentum badges are computed deterministically inside `pipeline/scripts/scoring.py` (`formula_version = "v1.0"`). Zero LLM calls or manual overrides are permitted.

### 3.1 Weighted Formula
Each normalized sub-score $G, C, S, A, D \in [0.0, 100.0]$ is validated in `[0.0, 100.0]` and combined as:

$$\text{Momentum} = 0.30 \cdot G + 0.25 \cdot C + 0.20 \cdot S + 0.15 \cdot A + 0.10 \cdot D$$

Resulting `momentum_score` (`composite_score` alias in API/CLI) is rounded to 2 decimal places (`round(score, 2)`) before tier evaluation.

| Symbol | Component | Weight | Normalization Definition |
| :--- | :--- | :---: | :--- |
| **G** | **Hiring Growth Velocity** | **0.30** | 3-year annualized demand index growth (CAGR) linearly normalized and clipped against `[-10%, +25%]` annual growth bounds (`0.0` at `-10%` or worse, `100.0` at `+25%` or better). |
| **C** | **Supply / Competition Balance** | **0.25** | Inverse competition pressure combining demand-to-supply ratio (`[0.50, 1.50]`) and relative 3-year demand-minus-supply CAGR spread (`[-25%, +25%]`). `100` = favorable openings-to-applicants ratio; `0` = severe oversupply. |
| **S** | **Entry Salary Trajectory** | **0.20** | Real INR entry-level median CTC level (`3.0 LPA` to `12.0+ LPA` band, 60%) and 3-year salary CAGR (`[-5%, +15%]`, 40%). |
| **A** | **Automation & Tooling Resilience** | **0.15** | Resistance to routine task displacement and positive complementarity with AI/modern tooling (`automation_resilience_pct` in `[0.0, 100.0]`, derived from WEF Future of Jobs task-exposure benchmarks). |
| **D** | **Data Confidence & Freshness** | **0.10** | Composite of independent source count (`>= 3` sources = 60 pts), historical sample length (`>= 6` years = 40 pts), and freshness penalty (`-15` pts per 6 months past `collected_at`). |

### 3.2 Deterministic Tier Thresholds

| Tier | Badge Label | Condition (evaluated on rounded `momentum_score` & `G`) | Required UI & Data Behavior |
| :--- | :--- | :--- | :--- |
| **`green`** | **High Growth & Resilient** | `momentum_score >= 70.0` **AND** `growth_score >= 55.0` | Display positive momentum badge and sub-score breakdown. |
| **`orange`** | **Volatile / Skill-Dependent** | `45.0 <= momentum_score < 70.0` **OR** (`momentum_score >= 70.0` **AND** `growth_score < 55.0`) | Highlight specialization/portfolio requirement (and growth guardrail note when triggered) in drawer. |
| **`red`** | **Contracting / Pivot Recommended** | `momentum_score < 45.0` | Never label as "dead"; `pivot_node_ids` MUST list at least 1 adjacent `green` or `orange` transition node. |

**Low-Confidence Guardrail:** If `confidence_score < 40.0`, the API and UI attach a `"Limited Data Coverage"` note inside the Explainability Modal regardless of tier.

**DB Schema Alignment:** `MarketScoreRecord` emits all 15 insertable columns of `market_scores` (`node_id`, `formula_version`, `growth_score`, `competition_score`, `salary_score`, `resilience_score`, `confidence_score`, `momentum_score`, `tier`, `pivot_node_ids`, `raw_inputs` storing the full glass-box `explanation_json` payload, `computed_at`, `source_url`, `collected_at`, `is_mock`) plus computed properties `composite_score`, `tier_label`, and `explanation_json`.

---

## 4. Time-Series Forecasting & Backtesting Policy

Forecasting is executed offline in `pipeline/scripts/forecast.py` and stored in `demand_timeseries`.

### 4.1 Model Specification
- **Estimator:** Ridge Regression (`sklearn.linear_model.Ridge`, default regularization $\alpha = 1.0$) with centered integer year feature $x_i = \text{year}_i - \bar{\text{year}}$; falls back to Ordinary Least Squares (`LinearRegression` / $\alpha = 0$) only when explicitly configured for ablation comparisons.
- **Maximum Forecast Horizon:** **3 years** beyond the latest observed historical `period_year` (`1 <= horizon_years <= 3`). Extrapolations beyond 3 years are strictly forbidden.
- **Minimum Historical Sample Size:** At least **$n \ge 4$** annual historical observations are required to emit forecast rows. If $n < 4$, only historical observations (`is_forecast = false`) are stored and the API returns `forecast_available = false` with an explicit insufficient-sample notice.

### 4.2 95% Prediction Confidence Interval
For each forecast step $x_* = \text{year}_* - \bar{\text{year}}$ from a training series of length $n$:

$$s_e = \sqrt{\frac{\sum_{i=1}^{n} (y_i - \hat{y}_i)^2}{n - 2}}$$

$$\text{CI}_{95\%}(x_*) = \hat{y}_* \pm t_{0.975,\, df = n - 2} \cdot s_e \cdot \sqrt{1 + \frac{1}{n} + \frac{x_*^2}{\sum_{i=1}^{n} x_i^2}}$$

- `ci_lower = max(0.0, round(lower_bound, 2))`
- `ci_upper = max(ci_lower, round(upper_bound, 2))`

### 4.3 Time-Ordered Holdout Backtesting Policy
1. **No Lookahead Leakage:** Holdout evaluation must strictly preserve temporal order.
2. **Split Rule:**
   - If $n \ge 6$ historical years: train on first $n - 2$ years, hold out final 2 years.
   - If $4 \le n < 6$ historical years: train on first $n - 1$ years, hold out final 1 year.
3. **Logged Metrics:** Compute **MAPE** (`mean(|y_actual - y_pred| / max(|y_actual|, 1e-6)) * 100`) on the holdout window and store `backtest_mape` plus `sample_size` on every forecasted row. Also emit `RMSE` and `MAE` in the ETL validation report.
4. **Refit After Evaluation:** After logging holdout `backtest_mape`, refit the Ridge model on all $n$ historical years to produce the forward 1–3 year projections and 95% CI.

---

## 5. Curated Public Data Sources & Provenance Manifest

All raw datasets and source metadata are cataloged in `pipeline/raw/sources_manifest.json` and cross-checked by `pipeline/scripts/validate.py` (Pandera). Any ingested row whose `source_url` is missing or unregistered in the manifest fails validation.

### 5.1 Approved Public Sources

| Source ID | Source Name | Publisher / Authority | Primary Usage in PathPulse | Refresh Cadence |
| :--- | :--- | :--- | :--- | :--- |
| `nirf_india` | **NIRF Rankings & Placement Reports** | Ministry of Education, Govt. of India (`nirfindia.org`) | Median graduate salaries, govt vs. private tuition/fee baselines, hub city anchors | Annual |
| `aicte_stats` | **AICTE Approved Intake & Enrollment** | All India Council for Technical Education (`aicte-india.org`) | Graduate supply counts (B.Tech/B.E., Polytechnic, MCA) for Competition score `C` | Annual |
| `nta_gate_official` | **NTA (JEE Main, CUET) & GATE Portals** | NTA / IIT Organizing Institutes (`nta.ac.in`, official GATE portal) | Exam eligibility, schedule windows, registered/appeared candidate supply volume | Annual |
| `so_dev_survey` | **Stack Overflow Annual Developer Survey** | Stack Overflow (`survey.stackoverflow.co`) | Role/skill adoption velocity, tooling shifts, developer experience & salary benchmarks | Annual |
| `github_octoverse` | **GitHub Octoverse & Public Language Trends** | GitHub (`octoverse.github.com`) | Open-source ecosystem momentum (`G`) for languages, frameworks, and AI/Data tooling | Annual |
| `wef_future_jobs` | **WEF Future of Jobs Report** | World Economic Forum (`weforum.org`) | Fastest-growing/declining roles & automation displacement resilience (`A`) | Biennial / Periodic |
| `public_job_snapshots` | **Public Indian Job & Skill Snapshots** | NCS India (`ncs.gov.in`) & curated open snapshots (documented exact URL + date) | Entry-level role demand index, required skill co-occurrence, city hub distribution | Monthly / Quarterly |

### 5.2 `pipeline/raw/sources_manifest.json` Contract
Every entry in `sources_manifest.json` MUST follow:

```json
{
  "manifest_version": "1.0",
  "sources": [
    {
      "source_id": "nirf_india",
      "title": "NIRF India Rankings & Placement Data",
      "publisher": "Ministry of Education, Government of India",
      "source_url": "https://www.nirfindia.org/",
      "license_or_type": "Public Government Open Report",
      "refresh_cadence": "annual",
      "collected_at": "2026-01-15",
      "target_tables": ["nodes", "roi_profiles", "knowledge_chunks"]
    }
  ]
}
```

---

## 6. FastAPI `/api/v1` Endpoint Contracts

- **Base Prefix:** `/api/v1` (with `GET /health` also exposed at root as an alias to `GET /api/v1/health` for load-balancer/platform probes).
- **Rate Limiting (`docs/economics.md`):**
  - Standard read/compute endpoints: `60 requests / minute / IP`.
  - `POST /api/v1/advisor/query`: `10 requests / hour / IP` + `100 global requests / day` circuit breaker.
  - `POST /api/v1/flags`: `10 requests / hour / IP`.
- **Demo Guardrail Field:** List/detail endpoints return `has_mock_data: boolean` (`true` if any returned record has `is_mock = true`) so the UI renders the persistent `"DEMO DATA — NOT VERIFIED"` banner.

### 6.1 Endpoint Summary & Schemas

#### 1. `GET /api/v1/health` (Alias: `GET /health`)
- **Purpose:** Liveness and DB readiness check.
- **Response (`200 OK`):**
  ```json
  {
    "status": "ok",
    "database": "connected",
    "pgvector": "enabled",
    "has_mock_data": false,
    "last_etl_collected_at": "2026-02-01"
  }
  ```

#### 2. `GET /api/v1/roadmaps?mode={student|graduate}`
- **Purpose:** Fetch full graph nodes, edges, and Market Momentum badge summaries for the requested mode.
- **Query Params:** `mode` (`student` | `graduate`, required).
- **Response (`200 OK`):**
  ```json
  {
    "mode": "graduate",
    "has_mock_data": false,
    "nodes": [
      {
        "node_id": "role_data_analyst",
        "slug": "data-analyst",
        "title": "Data Analyst",
        "node_type": "role",
        "summary": "...",
        "last_verified": "2026-02-01",
        "is_mock": false,
        "momentum": {
          "momentum_score": 71.45,
          "tier": "green",
          "formula_version": "1.0"
        }
      }
    ],
    "edges": [
      {
        "edge_id": "edge_da_sql",
        "source_node_id": "role_data_analyst",
        "target_node_id": "skill_sql",
        "edge_type": "requires",
        "condition_label": "Core"
      }
    ]
  }
  ```

#### 3. `GET /api/v1/nodes/{node_id}`
- **Purpose:** Retrieve complete Node Inspector payload: node details, full Market Momentum sub-score breakdown, ROI tiers, neighbor links, starter projects, and provenance.
- **Response (`200 OK` / `404 Not Found`):**
  ```json
  {
    "node_id": "role_data_analyst",
    "title": "Data Analyst",
    "mode": "graduate",
    "node_type": "role",
    "summary": "...",
    "metadata": {
      "hub_cities": ["Bengaluru", "Hyderabad", "Pune", "NCR"],
      "starter_projects": ["UPI Cohort Retention Dashboard", "E-Commerce Funnel SQL Audit"]
    },
    "last_verified": "2026-02-01",
    "source_url": "https://...",
    "collected_at": "2026-02-01",
    "is_mock": false,
    "has_mock_data": false,
    "market_score": {
      "formula_version": "1.0",
      "momentum_score": 71.45,
      "tier": "green",
      "growth_score": 74.0,
      "competition_score": 61.5,
      "salary_score": 70.0,
      "resilience_score": 78.0,
      "confidence_score": 82.0,
      "low_confidence_warning": false,
      "pivot_node_ids": [],
      "raw_inputs": {}
    },
    "roi_profiles": [
      {
        "tier_key": "self_paced",
        "tier_label": "Self-Paced / Public MOOCs",
        "tuition_min_inr": 0,
        "tuition_max_inr": 15000,
        "duration_months": 6,
        "entry_salary_p25_inr": 350000,
        "entry_salary_median_inr": 500000,
        "entry_salary_p75_inr": 720000,
        "source_url": "https://...",
        "collected_at": "2026-02-01",
        "is_mock": false
      }
    ]
  }
  ```

#### 4. `GET /api/v1/nodes/{node_id}/forecast`
- **Purpose:** Retrieve historical demand series and up to 3-year Ridge forecast with 95% CI and holdout MAPE.
- **Response (`200 OK` / `404 Not Found`):**
  ```json
  {
    "node_id": "role_data_analyst",
    "forecast_available": true,
    "model_type": "ridge_linear_v1",
    "horizon_years": 3,
    "sample_size": 5,
    "backtest_mape": 6.42,
    "unit": "index_base_100",
    "has_mock_data": false,
    "limitation_note": "Backtested on 1-year time-ordered holdout (n=5).",
    "points": [
      {
        "period_year": 2024,
        "is_forecast": false,
        "demand_index": 118.5,
        "ci_lower": null,
        "ci_upper": null,
        "source_url": "https://...",
        "collected_at": "2026-02-01",
        "is_mock": false
      },
      {
        "period_year": 2026,
        "is_forecast": true,
        "demand_index": 131.2,
        "ci_lower": 119.8,
        "ci_upper": 142.6,
        "source_url": "https://...",
        "collected_at": "2026-02-01",
        "is_mock": false
      }
    ]
  }
  ```

#### 5. `GET /api/v1/search?q={query}&mode={optional}&tier={optional}&limit={20}`
- **Purpose:** Fuzzy + full-text search across courses, exams, roles, skills, and tools.
- **Query Params:** `q` (min length 1), optional `mode` (`student` | `graduate`), optional `tier` (`green` | `orange` | `red`), `limit` (default `20`, max `50`).
- **Response (`200 OK`):** `{ "query": "data", "has_mock_data": false, "results": [ { "node_id", "title", "mode", "node_type", "tier", "momentum_score", "last_verified", "is_mock" } ] }`.

#### 6. `POST /api/v1/simulator/skill-gap`
- **Purpose:** Compute completed vs. missing bridge skills, starter projects, and preparation estimate for a target role.
- **Request Body:**
  ```json
  {
    "current_background": "B.E. ECE",
    "known_skill_ids": ["skill_python", "skill_git"],
    "target_role_id": "role_data_analyst"
  }
  ```
- **Response (`200 OK` / `404 Not Found`):**
  ```json
  {
    "target_role_id": "role_data_analyst",
    "readiness_pct": 40.0,
    "completed_skill_ids": ["skill_python"],
    "missing_bridge_skill_ids": ["skill_sql", "skill_power_bi", "skill_statistics"],
    "recommended_project_ids": ["proj_upi_cohort_dashboard"],
    "estimated_prep_weeks": 10,
    "has_mock_data": false
  }
  ```

#### 7. `POST /api/v1/roi/calculate`
- **Purpose:** Compute deterministic months-to-payback across tuition and entry salary bands from `roi_profiles`.
- **Request Body:**
  ```json
  {
    "node_id": "degree_btech_cse",
    "tier_key": "govt",
    "custom_tuition_inr": null,
    "monthly_living_cost_inr": 8000,
    "savings_rate_pct": 30
  }
  ```
- **Response (`200 OK` / `404 Not Found`):**
  ```json
  {
    "node_id": "degree_btech_cse",
    "tier_key": "govt",
    "tuition_used_inr": 450000,
    "total_outlay_inr": 834000,
    "entry_salary_median_inr": 750000,
    "estimated_monthly_savings_inr": 18750,
    "payback_months_p25": 62,
    "payback_months_median": 45,
    "payback_months_p75": 31,
    "source_url": "https://...",
    "collected_at": "2026-02-01",
    "is_mock": false
  }
  ```

#### 8. `POST /api/v1/advisor/query`
- **Purpose:** Citation-locked RAG Career Advisor backed by `pgvector` similarity search and `rag_cache`.
- **Rate Limit:** `10 req/hr/IP` + `100 req/day` global circuit breaker.
- **Request Body:**
  ```json
  {
    "question": "What are the entry-level salary range and core skills for a Data Analyst in India?",
    "node_id": "role_data_analyst"
  }
  ```
- **Response (`200 OK` / `429 Too Many Requests`):**
  ```json
  {
    "answer": "Verified records indicate entry-level Data Analyst median compensation of INR 5.0 LPA [chunk_da_01]...",
    "refused": false,
    "cached": false,
    "citations": [
      {
        "chunk_id": "chunk_da_01",
        "node_id": "role_data_analyst",
        "title": "Data Analyst Overview & Salary Profile",
        "source_url": "https://...",
        "collected_at": "2026-02-01"
      }
    ],
    "has_mock_data": false
  }
  ```
- **Refusal Behavior (Rule 1.5):** If similarity retrieval yields zero chunks above threshold (`cosine_similarity < 0.65` or insufficient verified evidence), return `refused: true`, `citations: []`, and explicit message: `"This specific information is not yet verified in the PathPulse database, so I cannot provide an estimate without guessing."` Retrieval-gate refusals are not cached in `rag_cache` so threshold or corpus updates take effect immediately.

#### 9. `POST /api/v1/flags`
- **Purpose:** Log user-reported outdated or inaccurate node data for maintainer review.
- **Rate Limit:** `10 req/hr/IP`.
- **Request Body:**
  ```json
  {
    "node_id": "exam_jee_main",
    "reason": "outdated_fee",
    "details": "Registration window updated for 2026 session.",
    "suggested_source_url": "https://jeemain.nta.nic.in/"
  }
  ```
- **Response (`201 Created` / `404 Not Found`):**
  ```json
  {
    "flag_id": 42,
    "node_id": "exam_jee_main",
    "status": "open",
    "created_at": "2026-02-10T10:15:00Z"
  }
  ```

#### 10. `GET /api/v1/methodology`
- **Purpose:** Transparent read-only snapshot powering `/methodology` — live PostgreSQL health/counts/`pgvector` status, `last_etl_update`, per-table `is_mock` flags, canonical Market Momentum `v1.0` formula weights & guardrail rules (imported from `pipeline/scripts/scoring.py`), forecasting policy (imported from `pipeline/scripts/forecast.py`), non-secret RAG configuration (`gemini-embedding-001` 768-d, threshold `0.65`, refusal policy), per-role holdout backtest scorecard (aggregated once per distinct `node_id`), and verified source authorities (`manifest` with safe DB provenance fallback).
- **Headers:** Returns `Cache-Control: no-store` so fresh ETL updates appear immediately.
- **Security:** Never exposes `llm_api_key`, `database_url`, `cors_origins`, local filesystem paths, or raw manifest load exceptions.
