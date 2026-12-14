# UI / UX & PWA Design Specification — PathPulse

- **Version:** 1.0 (MVP)
- **Target Frameworks:** Next.js (App Router, TypeScript strict), Tailwind CSS, React Flow, Recharts, Lucide Icons
- **Accessibility Baseline:** WCAG 2.1 Level AA

---

## 1. Layout & Desktop/Mobile Wireframe

PathPulse keeps the interactive roadmap canvas as the primary workspace while isolating detailed analytics, ROI modeling, and citation-locked AI Q&A inside non-blocking drawers and modals so the user never loses graph context.

```text
+-----------------------------------------------------------------------------------+
| [PathPulse]   ( Student Pathways | *Graduate / Job Roles )   [Search... Ctrl+K]   |
|               [Skill-Gap Simulator]   [Ask AI Advisor]                            |
+-----------------------------------------------------------------------------------+
| [!] DEMO DATA — NOT VERIFIED (Shown ONLY when API returns has_mock_data = true)   |
+---------------------------------------------------+-------------------------------+
|                                                   | NODE INSPECTOR DRAWER         |
|  REACT FLOW INTERACTIVE ROADMAP CANVAS            | [Overview] [Forecast] [ROI]   |
|                                                   |-------------------------------|
|    +------------------+                           | Data Analyst                  |
|    | Data Analyst     |  (Click badge -> Modal)   | [TrendingUp: High Growth]     |
|    | [Green: High Gr] |                           | Last Verified: 2026-02-01     |
|    +--------+---------+                           |                               |
|             |                                     | Summary & Hub Cities          |
|      +------+------+--------------+               | Starter Projects              |
|      v             v              v               |                               |
|  +-------+    +--------+    +----------+          | [Recharts Forecast Chart]     |
|  |  SQL  |    | Python |    | Power BI |          | Solid line + Dashed 95% CI    |
|  +-------+    +--------+    +----------+          | MAPE: 6.42% | n=5 yrs         |
|                                                   |                               |
|  [Zoom +/-] [Fit View] [Skill-Gap Legend]         | Source: [Link] [Flag Outdated]|
+---------------------------------------------------+-------------------------------+
```

### Responsive Breakpoints
- **Desktop (`>= 1024px`):** Side-by-side layout; Node Inspector opens as a `420px–480px` right-hand drawer without unmounting or resetting React Flow pan/zoom state.
- **Tablet / Mobile (`< 1024px`):** Header stacks mode toggle and search bar; Node Inspector and AI Advisor open as full-width slide-up sheets (`max-h-[88vh]`); all interactive touch targets (nodes, zoom controls, tabs, buttons) are at least `44x44px`.

### Keyboard & Focus Requirements
- `Ctrl+K` (or `Cmd+K` on macOS) focuses the Global Search bar; arrow keys navigate results and `Enter` pans/selects the node.
- `Escape` closes the topmost active modal or drawer and restores focus to the triggering element.
- Focus trapping is enforced inside the **Explainability Breakdown Modal** and **AI Career Advisor Drawer**.

---

## 2. WCAG AA Market Momentum Badges (Icon + Label + Hex)

Per `docs/prd.md` (FR-2.3) and `docs/rules.md` (Rule 3), color is **never** used alone. Every Market Momentum Badge pairs a distinct semantic icon, readable text label, and high-contrast pill styling (`>= 4.5:1` text-to-background contrast ratio). Clicking any badge opens the **Explainability Breakdown Modal** showing $G, C, S, A, D$ sub-scores, raw inputs, and `last_verified`.

| Tier Key | Display Label | Lucide Icon | Background Hex | Text Hex | Border Hex | Solid Accent Hex (Modal Header) |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: |
| `green` | **High Growth & Resilient** | `TrendingUp` | `#ECFDF5` | `#065F46` | `#059669` | `#047857` (white text `#FFFFFF`) |
| `orange` | **Volatile / Skill-Dependent** | `AlertTriangle` | `#FFFBEB` | `#92400E` | `#D97706` | `#B45309` (white text `#FFFFFF`) |
| `red` | **Contracting / Pivot Recommended** | `RefreshCw` | `#FEF2F2` | `#991B1B` | `#DC2626` | `#B91C1C` (white text `#FFFFFF`) |

### Red Tier Copy & Pivot Rule
- Never display fatalistic labels (e.g., `"Dead Career"`).
- Always render a **"Recommended Adjacent Pivots"** chip row directly inside the badge modal and Node Inspector linking to `pivot_node_ids` (adjacent `green` or `orange` roles).

---

## 3. Recharts Historical & 95% CI Forecast Specification

Rendered inside the **Forecast** tab of the Node Inspector using Recharts (`ResponsiveContainer` + `ComposedChart`).

### Visual Series Rules
1. **Historical Series (`is_forecast = false`):**
   - `Line` with solid stroke (`stroke="#2563EB"`, `strokeWidth={2.5}`, `strokeDasharray="0"`).
   - Filled circular data markers (`r={4}`, `fill="#2563EB"`).
2. **Forecast Divider:**
   - Vertical `ReferenceLine` anchored at the final historical `period_year` (`stroke="#64748B"`, `strokeDasharray="3 3"`, label `"Forecast Start"`).
3. **Projected Trend Line (`is_forecast = true`, max 3 years):**
   - `Line` with dashed stroke (`stroke="#0284C7"`, `strokeWidth={2.5}`, `strokeDasharray="6 4"`).
   - Hollow circular markers (`r={4}`, `fill="#FFFFFF"`, `stroke="#0284C7"`, `strokeWidth={2}`).
4. **95% Confidence Interval Band:**
   - `Area` plotting `[ci_lower, ci_upper]` range (`fill="#38BDF8"`, `fillOpacity={0.20}`, `stroke="none"`) exclusively over forecast years (anchored seamlessly at the last historical point).
5. **Tooltip & Legend:**
   - Explicit legend distinguishing `Historical (Observed)`, `Ridge Forecast (Max 3-Yr)`, and `95% Confidence Interval`.
   - Tooltip prints `Year`, `Observed / Projected`, `Demand Index`, and `95% CI: [ci_lower – ci_upper]` for forecasted years.
6. **Mandatory Honest-Forecasting Footer:**
   - Directly below the chart, display:
     - Model: `Ridge Regression`
     - Sample Size: `n = {sample_size} years`
     - Holdout Backtest Error: `MAPE: {backtest_mape}%`
     - Limitation Notice + clickable `source_url` + `Collected: YYYY-MM-DD`
7. **Insufficient Sample Fallback (`forecast_available = false`):**
   - Render historical points only and display a subtle info banner: `"Forecast omitted: fewer than 4 historical data points available."`

---

## 4. Skill-Gap & Career Pivot Overlay States

When the user activates the **Skill-Gap Simulator** in Graduate Mode (`POST /api/v1/simulator/skill-gap`), React Flow applies deterministic node states and renders a sticky top summary bar (`Readiness: X% | Completed: Y | Bridge Skills: Z | Est. Prep: W weeks | [Reset Overlay]`).

| Overlay State | Trigger Condition | Border & Ring Style | Surface Fill | Corner Tag / Icon |
| :--- | :--- | :--- | :---: | :--- |
| **Target Role** | `node_id == target_role_id` | `2px solid #0F172A` + focus halo | `#F8FAFC` | `Target` (`Target`) |
| **Completed Skill** | `node_id in completed_skill_ids` | `2px solid #059669` | `#ECFDF5` | `Completed` (`CheckCircle2`) |
| **Missing Bridge Skill** | `node_id in missing_bridge_skill_ids` | `2px dashed #D97706` | `#FFFBEB` | `Bridge Skill` (`PlusCircle`) |
| **Starter Project** | `node_id in recommended_project_ids` | `2px solid #4F46E5` | `#EEF2FF` | `Starter Project` (`FolderGit2`) |
| **Unrelated Context** | Not in target bridge subgraph | `1px solid #CBD5E1` at `opacity: 0.40` | `#FFFFFF` | None |

---

## 5. Progressive Web App (PWA) & Demo Guardrail Requirements

### `frontend/public/manifest.json` (or Next.js `app/manifest.ts`)
- `name`: `"PathPulse — Career Intelligence"`
- `short_name`: `"PathPulse"`
- `description`: `"Data-first STEM career roadmaps, market momentum scores, and citation-locked AI guidance."`
- `start_url`: `"/"`
- `display`: `"standalone"`
- `orientation`: `"any"`
- `theme_color`: `"#0F172A"`
- `background_color`: `"#F8FAFC"`
- `icons`:
  - `/icons/icon-192x192.png` (`192x192`, `image/png`, `purpose: "any"`)
  - `/icons/icon-512x512.png` (`512x512`, `image/png`, `purpose: "any"`)
  - `/icons/icon-maskable-512x512.png` (`512x512`, `image/png`, `purpose: "maskable"`)

### PWA & Guardrail Behavior
- **Visible Demo Guardrail (`docs/rules.md` Rule 1.2):** Whenever any API payload returns `has_mock_data === true`, render a persistent high-contrast amber warning banner across the top of the viewport: `"DEMO DATA — NOT VERIFIED: Some records currently displayed are placeholder fixtures."`
- **Offline Handling:** Static shell assets may be cached for installability, while dynamic API views display an explicit `"Offline — showing last cached view (verified date)"` notice when `navigator.onLine === false` instead of silently fabricating data.
- **PWA Audit Gate:** Must pass Chrome/Edge installability check and Lighthouse PWA baseline during T-18/T-19.
