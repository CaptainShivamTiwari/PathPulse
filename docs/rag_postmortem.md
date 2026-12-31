# PathPulse Production RAG & Engineering Postmortem (`v2.0.0`)

- **Date:** `2026-12-31`
- **Release Scope:** `P2-01` (`636c425`) through `P2-09` (`c472f9b`), including Render manifest hotfix (`b416607`)
- **Production Stack:** Neon PostgreSQL 16 + `pgvector` · FastAPI on Render (`plan: free`) · Next.js 16 PWA on Vercel · Gemini `gemini-embedding-001` & `gemini-3.5-flash-lite`

This postmortem records concrete production incidents, calibration measurements, security fixes, and architectural tradeoffs discovered while moving PathPulse from a local MVP to a verified live platform.

---

## 1. `gemini-embedding-001` 768-d L2 Normalization & `pgvector` Cosine Similarity

- **Migration (`636c425`, `P2-01`):** Google retired `text-embedding-004` (Jan 2026) and `gemini-2.0-flash` (Jun 2026). PathPulse migrated to:
  - Embeddings: `gemini-embedding-001` with `outputDimensionality: 768`, task-specific `RETRIEVAL_DOCUMENT` (ETL) / `RETRIEVAL_QUERY` (runtime), and bounded exponential retry backoff (`max_retries=3`, honors `Retry-After`) on HTTP `429` / `500` / `503`.
  - Generation: `gemini-3.5-flash-lite` (`maxOutputTokens: 1024`, no deprecated sampling parameters, single `user` turn, filtering `thought: true` response parts).
- **Critical Gotcha — Unnormalized Matryoshka Vectors:** Gemini `gemini-embedding-001` outputs unit-length vectors only at the full 3072 dimensions. Truncated 768-d outputs are **not** pre-normalized. Both `pipeline/scripts/embed_chunks.py` and `backend/app/services/advisor_service.py` enforce client-side `l2_normalize_embedding()` so all `205` stored vectors and query vectors have unit norm (`1.000000`) for accurate `pgvector` `vector_cosine_ops` HNSW similarity search.
- **Dimension Invariant:** `knowledge_chunks.embedding` uses `vector(768)` (`backend/migrations/001_init_schema.sql`). Changing dimensions requires updating the migration column and recording an ADR in [docs/memory.md](memory.md) before re-embedding.

---

## 2. Calibrating `RAG_SIMILARITY_THRESHOLD = 0.65` (Live Probes vs. Offline Eval)

### Offline Eval vs. Live Measurements (Never Conflate)
- **Offline CI Suites (`OfflineCorpusEmbeddingProvider`):** `pipeline/eval/rag_golden_20.json` (`15/15` grounded, `5/5` refusal) and `pipeline/eval/rag_golden_40.json` (`30/30` grounded, `10/10` refusal) run a deterministic corpus-fitted TF-IDF + SVD (`cap=16`) + OOV orthogonal embedder strictly to verify retrieval plumbing, citation formatting, and refusal contracts with zero API secrets. Their similarity scores are **not** comparable to live Gemini embeddings.
- **Live Production Probes (`gemini-embedding-001` against Neon `pgvector`):** All threshold decisions below were calibrated solely on live 768-d L2-normalized `gemini-embedding-001` cosine similarities.

### Phase A — 124-Chunk Baseline (`8361817`, `P2-03`)
Before `P2-03`, production Neon `knowledge_chunks` had been overwritten by offline deterministic hash vectors from a CI fallback, producing `0.10–0.12` cosine noise and caching `retrieval_gate_0.72` refusals for 7 days. After re-embedding all `124` chunks with live `gemini-embedding-001` vectors and purging `rag_cache`:

| Query Category (124-chunk live probe) | Measured Cosine Similarity | Outcome at `0.65` |
| :--- | :---: | :--- |
| `Data Analyst` grounded query | `0.7896` | Passed Layer-1 gate |
| `JEE Main vs CUET UG` overview | `0.7117` | Passed Layer-1 gate |
| `JEE Main vs CUET UG` — CUET target chunk | `0.6976` | Passed Layer-1 gate (would drop at `0.72`) |
| `JEE Main vs CUET UG` — JEE target chunk | `0.6971` | Passed Layer-1 gate (would drop at `0.72`) |
| Corporate lawyer (`rag_18`, unanswerable) | `0.5934` | Blocked at Layer-1 gate |
| BA History DU (`rag_19`, unanswerable) | `0.5656` | Blocked at Layer-1 gate |
| USCIS H-1B (`rag_20`, unanswerable) | `0.5290` | Blocked at Layer-1 gate |
| NEET MBBS control (max across 124 chunks) | `0.5183` | Blocked at Layer-1 gate |

`0.65` sat directly at the midpoint between the unanswerable max (`0.5934`) and the lowest required comparison target (`0.6971`), and also prevented `retrieval_gate_*` refusals from being written to `rag_cache` so future threshold or corpus updates take effect immediately.

### Phase B — 205-Chunk Expanded Corpus & Why Layer-2 LLM Refusal Matters (`d904ca4`, `P2-08`)
After expanding from `124` to `205` chunks (`27` roles, `100` nodes, `44` sources):
- **Grounded recall:** `13/13` grounded queries (including all `10` newly added roles) passed Layer-1 cleanly with top similarities in **`0.7110–0.8625`**, while `jee_vs_cuet` multi-entity exam chunks remained retained (`0.6976` / `0.6971`).
- **Out-of-domain decoys blocked at Layer 1 (`< 0.65`):** `rag_36` (`0.5763`), `rag_37` (`0.6147`), `rag_38` (`0.6194`), `rag_40` (`0.5932`), and `NEET AIIMS` control (`0.5183`).
- **Why pure cosine gating fails on adjacent untracked B.Tech branches:** Three decoy prompts sharing high lexical/semantic overlap with tracked STEM/engineering chunks scored **above** `0.65`:

| Untracked Decoy Prompt (205-chunk live probe) | Top Cosine Similarity | Layer-1 Gate (`0.65`) | Layer-2 Live `gemini-3.5-flash-lite` Result |
| :--- | :---: | :--- | :--- |
| `rag_39_biotech_gate` | `0.6536` | Passed into prompt context | Verbatim `REFUSAL_MESSAGE`, `citations: []` |
| Generic Civil Engineer query | `0.6576` | Passed into prompt context | Verbatim `REFUSAL_MESSAGE`, `citations: []` |
| Generic B.Tech Biotechnology query | `0.7086` | Passed into prompt context | Verbatim `REFUSAL_MESSAGE`, `citations: []` |

- **Design Takeaway:** Raising the threshold to `> 0.71` to catch generic Biotechnology (`0.7086`) would have dropped required `jee_vs_cuet` exam chunks (`0.6976` / `0.6971`). Instead, keeping `RAG_SIMILARITY_THRESHOLD = 0.65` paired with strict citation-locked Layer-2 synthesis achieved **`3/3` verified live verbatim refusals (`citations: []`)** with zero DB/cache writes — demonstrating true defense-in-depth between retrieval gating and grounded generation.

---

## 3. Render Non-Editable `site-packages` `ROOT_DIR` Incident (`b416607`)

- **Symptom:** After deploying `P2-06` (`1763205`), production `GET https://pathpulse-api.onrender.com/api/v1/methodology` returned `"sources_origin": "database_fallback"` instead of `"manifest"`, losing manifest-only fields (`title`, `license_or_type`, `refresh_cadence`, `target_tables`).
- **Root Cause:** [`render.yaml`](../render.yaml) builds with non-editable `pip install --no-cache-dir .`, installing only `backend/app*` into Python's `site-packages`. `config.ROOT_DIR` (`Path(__file__).resolve().parents[3]`) resolved inside `.../lib/python3.11/` instead of the repository working directory containing `pipeline/raw/sources_manifest.json`.
- **Fix (`b416607`):** Added `_resolve_default_manifest_path()` in [`backend/app/services/methodology_service.py`](../backend/app/services/methodology_service.py#L413) to check `Path.cwd() / "pipeline/raw/sources_manifest.json"` first, then `ROOT_DIR`. Fallback exceptions now emit path-free, secret-free logs:
  ```python
  logger.warning("Failed to load sources manifest (%s)", type(exc).__name__)
  ```
- **Verification:** Confirmed live `/api/v1/methodology` serves `"sources_origin": "manifest"` across all `44` registered authorities (originally `36` when `b416607` landed, expanded to `44` in `d904ca4`).

---

## 4. Stale Un-Split Chunk Cleanup & Guarded Auto-Pruning (`d904ca4`, `P2-08`)

- **Symptom:** After splitting a specialization overview document during the `P2-08` corpus expansion, an orphaned legacy row (`chunk_spec_cloud_cybersecurity_overview`) remained in Neon `knowledge_chunks` (`206` rows instead of `205`), because `INSERT ... ON CONFLICT DO UPDATE` only upserts active chunk IDs.
- **Fix:** Removed the stale row (`206 -> 205`) and added transactional `prune_stale=True` deletion inside `upsert_knowledge_chunks()` in [`pipeline/scripts/embed_chunks.py`](../pipeline/scripts/embed_chunks.py#L569):
  - Executes `DELETE FROM knowledge_chunks WHERE NOT (chunk_id = ANY(:chunk_ids))` inside the same database transaction as upserts and `rag_cache` purge.
  - Guards against catastrophic wipeouts by raising `ValueError("Refusing to prune knowledge_chunks with an empty chunk list.")` whenever `prune_stale=True` and `chunks` is empty.
  - Reports `pruned_chunks` explicitly in the CLI summary output (`embed_chunks.py` coverage raised to `99%` in `P2-09`).

---

## 5. Production Security, Caching & Frontend Lessons (`P2-06` & `P2-09`)

- **Proxy-Aware IP Extraction (`c472f9b`, `P2-09`):** `extract_client_ip()` in [`backend/app/core/rate_limit.py`](../backend/app/core/rate_limit.py#L41) validates candidates with stdlib `ipaddress.ip_address()` in strict priority order: `CF-Connecting-IP` → `True-Client-IP` → first valid `X-Forwarded-For` segment → `request.client.host` (fallback `"unknown"`). Expired sliding-window buckets are pruned on each check to bound in-memory state (`rate_limit.py` coverage: `100%`).
- **Rate Limiting on Flag Submissions (`c472f9b`, `P2-09`):** Wired `flags_rate_limiter` (`10 req/hr/IP`, returning `HTTP 429` with `Retry-After`) onto `POST /api/v1/flags` alongside `POST /api/v1/advisor/query` (`10 req/hr/IP` + `100/day` global circuit breaker).
- **Local HTTP `upgrade-insecure-requests` Trap (`c472f9b`, `P2-09`):** Enabling `upgrade-insecure-requests` unconditionally in Next.js CSP breaks local `http://127.0.0.1:3000` `next start` and Playwright runs because browsers rewrite local requests to HTTPS. [`frontend/next.config.ts`](../frontend/next.config.ts#L20) now gates `upgrade-insecure-requests` strictly on `process.env.VERCEL === "1" || apiOrigin.startsWith("https://")`.
- **Clean CSP & `Permissions-Policy`:** Omitted deprecated `interest-cohort` from `Permissions-Policy` (`camera=(), microphone=(), geolocation=()`) and kept `script-src`/`style-src` `'unsafe-inline'` tradeoff explicitly scoped to preserve Next.js `cacheComponents: true` static prerendering.
- **Service Worker Navigation Cache Collision (`1763205`, `P2-06`):** Bumped [`frontend/public/sw.js`](../frontend/public/sw.js) to `pathpulse-shell-v2` with per-pathname navigation caching strictly for `"/"` and `"/methodology"` and bypassed RSC requests (`RSC` header / `?_rsc=`) so navigating between routes never returns stale or wrong HTML/RSC payloads.
- **100-Node React Flow & `onlyRenderVisibleElements` (`c472f9b`, `P2-09`):** During the 100-node optimization audit, enabling React Flow's `onlyRenderVisibleElements` unmounted off-viewport nodes (e.g., `role_data_analyst` when zoomed to `BI Developer` at `73%`), breaking keyboard `Tab` order, screen-reader traversal, browser `Ctrl+F`, and Playwright `thread-action-plan.spec.ts`. Removed `onlyRenderVisibleElements` and instead relied on `React.memo`, structural sharing, `Set`-based overlay lookups, hoisted callbacks, and running `dagre.layout()` strictly on `roadmap` changes — keeping all `100` nodes mounted and accessible.

---

## 6. Eliminating Silent `--offline` CI Fallbacks & Dual RAG Eval Suites (`8361817`, `d904ca4`)

- **Incident Root Cause (`8361817`, `P2-03`):** `.github/workflows/etl_refresh.yml` previously fell back to `python -m pipeline.scripts.embed_chunks --offline` when `DATABASE_URL` was present without `LLM_API_KEY`, silently overwriting live semantic embeddings with meaningless deterministic hash vectors.
- **Fix:** The workflow now fails loudly (`exit 1` with `::error::`) whenever `DATABASE_URL` is configured without `LLM_API_KEY`, while permitting explicit `dry_run=true` runs and secret-less local QA safely.
- **Logging Visibility:** Configured `INFO` logging via `configure_logging()` in [`backend/app/main.py`](../backend/app/main.py#L23) so Render logs surface `"RAG cache hit:"` and `"RAG retrieval telemetry:"` (`top_similarity`, `chunks_matched`, `threshold`, `cached`, `refused`) in production.
- **Companion Golden Eval Suites (`d904ca4`, `P2-08`):** Preserved the original `pipeline/eval/rag_golden_20.json` (`15` grounded + `5` refusal) unchanged as a regression baseline and added `pipeline/eval/rag_golden_40.json` (`30` grounded + `10` refusal) covering expanded roles, exams, and adjacent untracked-branch decoys. Both gates execute on every push/PR in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) and every monthly run in [`.github/workflows/etl_refresh.yml`](../.github/workflows/etl_refresh.yml).
