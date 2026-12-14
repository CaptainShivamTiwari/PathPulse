-- PathPulse Initial Schema Migration (PostgreSQL 16 + pgvector)
-- Source of truth: docs/architecture.md (Section 2) & docs/rules.md (Rule 1.1)

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. Career & Education Graph Nodes
CREATE TABLE IF NOT EXISTS nodes (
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
CREATE TABLE IF NOT EXISTS edges (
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
CREATE TABLE IF NOT EXISTS market_scores (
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
CREATE TABLE IF NOT EXISTS demand_timeseries (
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
CREATE TABLE IF NOT EXISTS roi_profiles (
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
CREATE TABLE IF NOT EXISTS knowledge_chunks (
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
CREATE TABLE IF NOT EXISTS rag_cache (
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
CREATE TABLE IF NOT EXISTS content_flags (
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

-- Required Indexes
CREATE INDEX IF NOT EXISTS idx_nodes_mode_type ON nodes (mode, node_type);
CREATE INDEX IF NOT EXISTS idx_nodes_is_mock ON nodes (is_mock);
CREATE INDEX IF NOT EXISTS idx_nodes_title_trgm ON nodes USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_nodes_search_tsv ON nodes USING gin (
    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(summary, ''))
);

CREATE INDEX IF NOT EXISTS idx_edges_source ON edges (source_node_id);
CREATE INDEX IF NOT EXISTS idx_edges_target ON edges (target_node_id);

CREATE INDEX IF NOT EXISTS idx_market_scores_node_tier ON market_scores (node_id, tier);
CREATE INDEX IF NOT EXISTS idx_demand_timeseries_node_year ON demand_timeseries (node_id, period_year);
CREATE INDEX IF NOT EXISTS idx_roi_profiles_node_tier ON roi_profiles (node_id, tier_key);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_node ON knowledge_chunks (node_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_embedding_hnsw ON knowledge_chunks
    USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_rag_cache_expires_at ON rag_cache (expires_at);
CREATE INDEX IF NOT EXISTS idx_content_flags_node_status ON content_flags (node_id, status);




