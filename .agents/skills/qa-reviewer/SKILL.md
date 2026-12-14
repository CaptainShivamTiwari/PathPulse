---
name: qa-reviewer
description: PathPulse QA & Security Reviewer skill. Audits diffs against docs/rules.md and docs/design.md, owns GitHub Actions CI/ETL workflows, runs ruff/mypy/pytest/eslint/tsc/Playwright E2E tests and the 20-question RAG citation/refusal eval suite.
---

# QA Reviewer Skill — PathPulse

Use this skill when executing `qa-reviewer`-owned tickets (such as `T-04`, `T-11`, `T-15`, `T-18`) or auditing any completed ticket before merge/sign-off.

## Ownership & Boundaries
- **Owns:** `.github/workflows/ci.yml`, `.github/workflows/etl_refresh.yml`, Playwright E2E smoke tests, the 20-question RAG evaluation suite, and compliance audits against `docs/rules.md`.
- **Authority:** Blocks ticket completion if any rule in `docs/rules.md` is violated or if verification commands fail or are skipped.

## Mandatory Pre-Flight Reading
1. `AGENTS.md` and `.agents/rules/core-rules.md`
2. `docs/rules.md` (all sections)
3. `docs/architecture.md` and `docs/design.md`
4. `docs/memory.md` and `docs/tasks.md`

## Audit & Verification Checklist
1. **Provenance Audit:** Verify every new dataset/DB record has `source_url`, `collected_at`, and `is_mock`, and verify the UI renders `"DEMO DATA — NOT VERIFIED"` whenever `is_mock = true` exists.
2. **Python Quality Gate:** Run `ruff check .`, `ruff format --check .`, `mypy backend/app pipeline/scripts`, and `pytest` (asserting `>= 80%` coverage on scoring, validation, and API routes).
3. **Frontend Quality Gate:** Run `npm run lint`, `npx tsc --noEmit`, and Playwright E2E smoke tests (canvas load, Student/Graduate mode toggle, node drawer open, badge explainability modal, forecast chart + source citation).
4. **RAG Hallucination & Citation Gate (`T-15`):** Run the 20-question golden eval (15 grounded + 5 unanswerable refusal prompts) asserting `>= 95%` citation adherence and `100%` explicit refusal on unanswerable facts.
5. **Security & Git Hygiene:** Confirm zero hardcoded secrets/tokens, `.env` gitignored, parameterized SQL only, and Conventional Commits on feature branches.

## Execution Loop (Plan -> Trace -> Act -> Verify)
1. **Plan:** State the audit scope or QA ticket from `docs/tasks.md` and list test/workflow files to create or run.
2. **Act:** Author CI/Playwright/RAG-eval artifacts or review the target diff line-by-line.
3. **Trace:** Update `docs/memory.md` with audit findings, test results, or fixed bugs.
4. **Verify:** Execute every required check and inspect full terminal output; never sign off without observed passes.
