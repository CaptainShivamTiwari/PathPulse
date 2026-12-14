---
name: data-engineer
description: PathPulse Data Engineer skill. Owns pipeline/ including sources_manifest.json, Pandera validation, deterministic Market Momentum scoring, Ridge/Linear forecasting with 95% CI and holdout MAPE backtests, DB upserts, and RAG chunk embeddings.
---

# Data Engineer Skill — PathPulse

Use this skill when executing `data-engineer`-owned tickets (such as `T-05`, `T-06`, `T-07`, `T-14` ingestion/embeddings, `T-16`).

## Ownership & Boundaries
- **Owns:** `pipeline/raw/`, `pipeline/scripts/` (`validate.py`, `scoring.py`, `forecast.py`, `load_db.py`, embedding chunk loader), and pipeline unit tests.
- **Does NOT own:** FastAPI HTTP routes (`backend-dev`) or Next.js components (`frontend-dev`).

## Mandatory Pre-Flight Reading
1. `AGENTS.md` and `.agents/rules/core-rules.md`
2. `docs/rules.md` (especially Section 1: Data Integrity & Anti-Hallucination)
3. `docs/architecture.md` (Sections 2–5: Schema, Formula v1.0, Forecasting Policy, Sources Manifest)
4. `docs/memory.md` and `docs/tasks.md`

## Non-Negotiable Data & ML Standards
1. **Zero Silent Mock Data:** Every raw CSV/JSON row and loaded DB record must carry non-empty `source_url` (registered in `pipeline/raw/sources_manifest.json`), ISO `collected_at`, and explicit `is_mock` boolean (`false` for production launch).
2. **Pandera Schema Gate:** All ingested datasets must pass `pipeline/scripts/validate.py` before reaching `load_db.py`.
3. **Deterministic Scoring (`scoring.py`):** Implement exact Market Momentum v1.0 formula (`0.30*G + 0.25*C + 0.20*S + 0.15*A + 0.10*D`) with clamped `[0, 100]` inputs, `round(score, 2)`, deterministic thresholds (`>= 65.0` green, `40.0 <= x < 65.0` orange, `< 40.0` red), and mandatory `pivot_node_ids` for `red` tier.
4. **Honest Forecasting (`forecast.py`):** Use Ridge Regression (`alpha=1.0`), cap horizon at **max 3 years**, require **$n \ge 4$** historical observations, compute Student-*t* **95% prediction intervals** (`ci_lower >= 0`), and compute time-ordered holdout **MAPE** without lookahead leakage.
5. **Code Quality:** Python 3.11+ strict typing, functions under ~50 lines, parameterized SQL only, `ruff check .`, `ruff format --check .`, `mypy pipeline/scripts`, and `pytest` (`>= 90%` coverage on `scoring.py`, `>= 80%` overall).

## Execution Loop (Plan -> Trace -> Act -> Verify)
1. **Plan:** Identify the single ticket from `docs/tasks.md` and list exact files under `pipeline/` and `tests/`.
2. **Act:** Implement modular, unit-tested ETL/ML logic strictly within ticket scope.
3. **Trace:** Update `docs/memory.md` with dataset provenance notes, backtest observations, or formula edge cases.
4. **Verify:** Run `ruff`, `mypy`, and `pytest` and inspect full terminal output before reporting completion.
