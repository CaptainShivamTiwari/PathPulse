# Engineering & Quality Standards (`docs/rules.md`)

Every human and AI contributor must obey these rules. Violating any rule blocks ticket completion.

---

## 1. Data Integrity & Anti-Hallucination Rules (Highest Priority)
1. **Zero Silent Mock Data:** Every dataset record stored in PostgreSQL or CSV/JSON must contain `source_url` (non-empty string), `collected_at` (ISO date), and `is_mock` (boolean).
2. **Visible Demo Guardrail:** If any API response contains records with `is_mock = true` during early scaffolding, the frontend MUST display a prominent `"DEMO DATA — NOT VERIFIED"` banner. Launch requires `is_mock = false` across all production records.
3. **Explainable Math Only:** Market Momentum scores (Green/Orange/Red) must be computed by deterministic, unit-tested Python functions in `pipeline/scripts/scoring.py`. No LLM-guessed scores or undocumented magic numbers.
4. **Honest Forecasting:** Time-series projections must separate historical points from forecasted points, include a 95% confidence interval, and log holdout backtest error (MAE/RMSE or MAPE). Never extrapolate without stating sample size and limitations.
5. **Citation-Locked RAG:** The AI advisor may only state fees, exam eligibility, salaries, or scores present in retrieved database records, citing `[Record ID]` and `source_url`. Missing facts must trigger an explicit refusal message.

## 2. Architecture & Scope Discipline
1. **Vertical Slice First:** Complete one full path end-to-end (ETL -> DB -> API -> React Flow -> Forecast Chart -> RAG) before scaling to 15–20 roles.
2. **Whiteboard Defensibility:** Keep functions modular, well-typed, and concise (prefer under 50 lines per function). Avoid opaque over-abstraction.
3. **No Secret Leaks:** Never hardcode API keys, DB passwords, or tokens. Use `.env` (gitignored) and maintain an up-to-date `.env.example`.

## 3. Language-Specific Code Standards
### Python (`pipeline/` & `backend/`)
- Python 3.11+ with strict type annotations on all public functions and Pydantic v2 models for request/response schemas.
- Linting & formatting: `ruff check .` and `ruff format --check .` must pass with zero warnings.
- Type checking: `mypy` must pass on `backend/app` and `pipeline/scripts`.
- Testing: `pytest` must achieve at least 80% line coverage on scoring math, data validation, and API routes.
- Database safety: Parameterized queries only (SQLAlchemy / psycopg); zero raw string-interpolated SQL.

### TypeScript / Frontend (`frontend/`)
- Next.js App Router with strict TypeScript (`strict: true`, zero `any` in production code).
- Linting & types: `npm run lint` and `npx tsc --noEmit` must pass with zero errors.
- Accessibility (WCAG AA): Green/Orange/Red badges must always include an icon + text label + sufficient contrast. Keyboard navigation must work on search and drawers.
- E2E Smoke Gate: Playwright tests must verify page load, mode toggle (Student vs. Graduate), node drawer open, and badge explainability modal.

## 4. Git & Safety Boundaries
- Never force-push to `main`. Work on feature branches (`feat/t01-db-schema`, `fix/rag-citation`).
- Commit messages follow Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
- Never delete data directories or run destructive DB drops without explicit user confirmation.