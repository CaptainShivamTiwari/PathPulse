# Changelog

All notable changes to **PathPulse** are documented in this file.
The project adheres to [Semantic Versioning](https://semver.org/) and [Conventional Commits](https://www.conventionalcommits.org/).

> **Note:** Version `2.0.0` is documented as of `2026-12-31` at commit `c472f9b` (release tagging and push are handled manually outside agent automation).

---

## [2.0.0] — 2026-12-31

### Summary
First portfolio-complete, audited live deployment on **Neon PostgreSQL (`pgvector`) + Render (`https://pathpulse-api.onrender.com`) + Vercel (`https://path-pulse-eight.vercel.app/`)** featuring `100` nodes, `27` graduate roles, `44` HTTP-200 verified sources, `205` L2-normalized `gemini-embedding-001` RAG chunks, transparent `/methodology` weight sandbox, hardened security headers/rate limits, and `92` passing Python tests (`95.33%` coverage).

### Foundation Leading Into `v2.0.0` (`P2-01` – `P2-03`)
- **`P2-01` (`636c425`)** — Migrated retired Gemini models to `gemini-embedding-001` (`outputDimensionality: 768`, client-side L2 normalization, `429`/`500`/`503` retry backoff) and `gemini-3.5-flash-lite` (`maxOutputTokens: 1024`, `thought` part filtering).
- **`P2-02` (`320d71c`)** — Shipped live citation-locked `AdvisorDrawer`, `Retry-After` CORS exposure, responsive `GlobalSearchBar`, and offline `advisor-drawer.spec.ts`.
- **`P2-03` (`8361817`)** — Re-embedded live Neon chunks with `gemini-embedding-001`, calibrated `RAG_SIMILARITY_THRESHOLD = 0.65`, enabled `INFO` telemetry logging, stopped caching `retrieval_gate_*` refusals, and blocked silent `--offline` live-DB writes in `.github/workflows/etl_refresh.yml`.

### Added & Changed by Ticket (`P2-04` – `P2-10`)
- **`P2-04` (`50322b6`) — UI/UX Overhaul & Side-by-Side Compare:**
  - Safe-JSX markdown parser and clickable `[1]`/`[2]` superscript citation buttons in `AdvisorDrawer` (zero raw `chunk_*` leakage, zero `dangerouslySetInnerHTML`).
  - Compact above-the-fold toolbar strip, WCAG color key, `?` tooltip, dismissible `localStorage` onboarding bar, graduate quick tier filters, `Fit View`, and 1-hop hover/select path highlighting.
  - `CompareModal` with `AbortController`-wrapped ROI breakeven estimates and shared/unique connected skills, plus `frontend/e2e/ui-ux-polish.spec.ts`.
- **`P2-05` (`c3c5544`) — Cold-Start Wake-Up UX, Shareable URLs, Bookmarks & Print Plan:**
  - 60-second Render cold-start wake-up UX (`COLD_START_WINDOW_MS = 60_000`) with elapsed timer, genuine offline detection, and manual retry abort.
  - Shareable URL state (`urlState.ts`, `replaceState`, stale param pruning), `localStorage` bookmarks (`pathpulse_bookmarks_v1`, max 50), `PrintCareerPlan.tsx` A4 print summary, Advisor Copy Answer button (`>= 44×44px`), and `frontend/e2e/share-export.spec.ts`.
- **`P2-06` (`1763205`) — Transparent `/methodology` Page & Interactive Weight Sandbox:**
  - Added read-only `GET /api/v1/methodology` (`Cache-Control: no-store`) importing canonical scoring/forecast/RAG constants directly with zero duplication and safe DB fallback.
  - Added `/methodology` UI with auto-normalized `G/C/S/A/D` weight sandbox, sortable `aria-sort` holdout backtest scorecard, and searchable/filterable source authorities directory.
  - Bumped `frontend/public/sw.js` to `pathpulse-shell-v2` with RSC-safe per-pathname navigation caching for `/` and `/methodology`.
- **Hotfix (`b416607`) — Render Manifest Path Resolution:**
  - Resolved `sources_manifest.json` from `Path.cwd()` before `site-packages` `ROOT_DIR` inside `methodology_service.py` so live Render serves `sources_origin: "manifest"` instead of `"database_fallback"`, with path-free warning logs.
- **`P2-07` (`61b750a`) — Persistent Advisor Thread, Action Plan, Saved Comparisons & Print Polish:**
  - `sessionStorage`-persisted multi-turn `AdvisorDrawer` thread (`pathpulse_advisor_thread_v1`, max 20 turns) with turn-scoped citation highlights and `Clear Thread`.
  - Deterministic Week-by-Week Skill-Gap Action Plan (`studyPlan.ts` / `StudyPlanSection.tsx`) using stable `${roleNodeId}::${itemNodeId}` progress keys in `localStorage`.
  - Order-independent pinned compare pairs (`savedComparisons.ts`, `A vs B == B vs A`) inside `SavedBookmarksPopover`.
  - Enhanced 5-column A4 `table-fixed` ROI table and printed action plan in `PrintCareerPlan.tsx` + `globals.css`, plus `frontend/e2e/thread-action-plan.spec.ts`.
- **`P2-08` (`d904ca4`) — Dataset Expansion, Dual RAG Eval Suites & Guarded Chunk Pruning:**
  - Expanded corpus to `44` HTTP-200 verified sources, `100` nodes (`18` student incl. `exam_nimcet`/`degree_mca`; `82` graduate incl. `27` roles, `29` skills/tools, `26` projects), `223` edges, `67` ROI profiles, and `162` historical demand rows (`2020–2025`, `n=6`, `243` `demand_timeseries` rows).
  - Updated Market Momentum tiers (`12` green / `13` orange / `2` red) and 2-year holdout Ridge backtests (`4.99%` mean / `9.49%` max MAPE).
  - Added companion `pipeline/eval/rag_golden_40.json` (`30/30` grounded + `10/10` refusal offline) alongside untouched `rag_golden_20.json` (`15/15` + `5/5` offline) in both `ci.yml` and `etl_refresh.yml`.
  - Added guarded transactional `prune_stale=True` cleanup in `embed_chunks.py` (refusing empty lists), pruned stale `chunk_spec_cloud_cybersecurity_overview` (`206 -> 205` live `gemini-embedding-001` chunks), lowered `RoadmapCanvas` `minZoom` to `0.15`, and verified `3/3` live Layer-2 verbatim LLM refusals on untracked B.Tech branch decoys (`citations: []`).
- **`P2-09` (`c472f9b`) — Production Security, 100-Node Perf, WCAG/A11y & Test Rigor:**
  - Added global `/(.*)` security headers and scoped CSP in `frontend/next.config.ts` (`upgrade-insecure-requests` gated on `VERCEL === "1"` or HTTPS API origin; no deprecated `interest-cohort`).
  - Tightened backend CORS, added API security headers and `Cache-Control` policies (`public, max-age=60, stale-while-revalidate=300` on `/roadmaps`, `/nodes/{id}`, `/nodes/{id}/forecast`; `no-store` elsewhere).
  - Wired `flags_rate_limiter` (`10/hr/IP` + `429` `Retry-After`) on `POST /api/v1/flags` and hardened `extract_client_ip()` with `ipaddress` validation and expired-bucket pruning.
  - Added `robots.ts`, `sitemap.ts`, `preconnect`, and OpenGraph/Twitter metadata; optimized `RoadmapCanvas` / `RoadmapNodeCard` (`React.memo`, structural sharing, `Set` lookups, `prefers-reduced-motion`) while retaining full 100-node DOM accessibility (no `onlyRenderVisibleElements`).
  - Added skip-to-content links, `>= 44×44px` tooltip hit target, higher-contrast slate tokens, `aria-live="polite"` announcements, and expanded tests (`92` passed, `0` warnings, `95.33%` coverage).
- **`P2-10` — Release Documentation, Production RAG Postmortem & Changelog:**
  - Overhauled `README.md` with live production links, verified metrics, architecture, security/caching summary, setup/QA commands, and data provenance disclosures.
  - Added `docs/rag_postmortem.md` documenting Gemini L2 normalization, threshold calibration (`0.65`), live Layer-2 refusals, Render `site-packages` `ROOT_DIR` fix, chunk pruning, security/frontend lessons, and CI/eval hardening.
  - Added `CHANGELOG.md` and updated `docs/tasks.md` and `docs/memory.md`.

### Honest Follow-Ups / Known Non-Blockers
- **Optional Bundle Splitting:** Consider `next/dynamic` lazy-loading for heavy drawers/modals (`CompareModal`, `AdvisorDrawer`, `DemandForecastChart`) if measured Mobile Lighthouse flags unused JavaScript.
- **Screenshot Embeds & Lighthouse Table:** `docs/screenshots/` is currently empty and Lighthouse Desktop/Mobile scores have not yet been captured post-`P2-09`; both are intentionally omitted from `README.md` until verified assets/measurements exist.
- **API Metadata Version:** `backend/app/main.py` still declares `FastAPI(version="0.1.0")` (left unchanged to keep `P2-10` strictly documentation-scoped).
- **Manual `T-19` Verification Item:** Mobile/Windows standalone PWA install verification remains unchecked under `T-19` in `docs/tasks.md`.
