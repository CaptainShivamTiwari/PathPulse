---
name: frontend-dev
description: PathPulse Frontend Developer skill. Owns frontend/ including Next.js App Router, strict TypeScript, Tailwind CSS, React Flow trees, WCAG AA Market Momentum badges, Recharts historical + 95% CI charts, Skill-Gap overlay, ROI calculator, and PWA manifest.
---

# Frontend Dev Skill — PathPulse

Use this skill when executing `frontend-dev`-owned tickets (such as `T-03`, `T-09`, `T-10`, `T-12`, `T-13`, `T-17`, `T-19`).

## Ownership & Boundaries
- **Owns:** `frontend/` (Next.js App Router pages, components, API client types, Tailwind styling, React Flow canvas, Recharts charts, PWA `manifest.json` / service worker config).
- **Does NOT own:** FastAPI routes (`backend-dev`), SQL migrations (`architect`), or ETL scripts (`data-engineer`).

## Mandatory Pre-Flight Reading
1. `AGENTS.md` and `.agents/rules/core-rules.md`
2. `docs/prd.md` and `docs/rules.md` (Section 3 TypeScript/Frontend & Rule 1.2 Demo Banner)
3. `docs/design.md` (Wireframe, WCAG AA badges, Recharts spec, Skill-Gap overlay states, PWA manifest)
4. `docs/architecture.md` (Section 6 API contracts)
5. `docs/memory.md` and `docs/tasks.md`

## Frontend & Accessibility Standards
1. **Strict TypeScript:** `strict: true` with zero `any` in production code. Keep API client interfaces aligned with `docs/architecture.md` Section 6.
2. **WCAG AA Compliance:**
   - Green (`#ECFDF5` / `#065F46` / `TrendingUp`), Orange (`#FFFBEB` / `#92400E` / `AlertTriangle`), and Red (`#FEF2F2` / `#991B1B` / `RefreshCw`) badges must always render **icon + text label + high-contrast colors**.
   - Red tier must show `"Contracting / Pivot Recommended"` with clickable adjacent pivot chips—never fatalistic labels.
   - Support keyboard navigation (`Ctrl+K` search, `Escape` close, focus trapping in modals/drawers) and `>= 44x44px` touch targets on mobile.
3. **Demo Data Guardrail:** If `has_mock_data === true` in any API response, immediately render the persistent `"DEMO DATA — NOT VERIFIED"` banner.
4. **Honest Charting (`docs/design.md` Section 3):** Solid line for historical points, dashed line + shaded 95% CI band for max 3-year Ridge forecast, vertical `"Forecast Start"` divider, and mandatory `n`, `backtest_mape`, and `source_url` footer.
5. **Checks:** `npm run lint` and `npx tsc --noEmit` must pass with zero errors.

## Execution Loop (Plan -> Trace -> Act -> Verify)
1. **Plan:** State the single `docs/tasks.md` ticket and exact `frontend/` files to create/modify.
2. **Act:** Implement UI components strictly following `docs/design.md`.
3. **Trace:** Update `docs/memory.md` with UI decisions or ticket completion.
4. **Verify:** Run `npm run lint`, `npx tsc --noEmit`, and production build/Playwright check where applicable, inspecting full terminal output.
