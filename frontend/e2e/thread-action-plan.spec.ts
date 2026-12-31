import { expect, test } from "@playwright/test";
import type {
  AdvisorQueryResponse,
  NodeDetailResponse,
  NodeForecastResponse,
  RoadmapResponse,
} from "@/types/api";
import {
  DATA_ANALYST_DETAIL_FIXTURE,
  GRADUATE_ROADMAP_FIXTURE,
  mockPathPulseApi,
} from "./fixtures/verticalSliceFixtures";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
  "Access-Control-Expose-Headers": "Retry-After",
};

const EXTENDED_GRADUATE_ROADMAP: RoadmapResponse = {
  ...GRADUATE_ROADMAP_FIXTURE,
  nodes: [
    ...GRADUATE_ROADMAP_FIXTURE.nodes,
    {
      node_id: "role_data_engineer",
      slug: "data-engineer",
      title: "Data Engineer",
      mode: "graduate",
      node_type: "role",
      summary:
        "Builds reliable ETL pipelines, analytical warehouses, and orchestration workflows.",
      last_verified: "2026-02-01",
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: false,
      momentum: {
        momentum_score: 68.5,
        tier: "orange",
        formula_version: "1.0",
        low_confidence_warning: false,
      },
    },
    {
      node_id: "role_bi_developer",
      slug: "bi-developer",
      title: "BI Developer",
      mode: "graduate",
      node_type: "role",
      summary: "Designs enterprise semantic models and executive dashboards.",
      last_verified: "2026-02-01",
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: false,
      momentum: {
        momentum_score: 62.0,
        tier: "orange",
        formula_version: "1.0",
        low_confidence_warning: false,
      },
    },
  ],
  edges: [
    ...GRADUATE_ROADMAP_FIXTURE.edges,
    {
      edge_id: "edge_de_sql",
      source_node_id: "role_data_engineer",
      target_node_id: "skill_sql",
      edge_type: "requires",
      weight: 1.0,
      condition_label: "Core",
      is_mock: false,
    },
  ],
};

const DATA_ENGINEER_DETAIL: NodeDetailResponse = {
  ...DATA_ANALYST_DETAIL_FIXTURE,
  node_id: "role_data_engineer",
  slug: "data-engineer",
  title: "Data Engineer",
  is_mock: false,
  has_mock_data: false,
  roi_profiles: [
    {
      tier_key: "govt",
      tier_label: "Government Engineering College",
      tuition_min_inr: 150000,
      tuition_max_inr: 350000,
      duration_months: 48,
      entry_salary_p25_inr: 500000,
      entry_salary_median_inr: 750000,
      entry_salary_p75_inr: 1100000,
      hub_cities: ["Bengaluru", "Hyderabad"],
      source_url: "https://www.nirfindia.org/",
      collected_at: "2026-02-01",
      is_mock: false,
    },
  ],
};

const BI_DEVELOPER_DETAIL: NodeDetailResponse = {
  ...DATA_ANALYST_DETAIL_FIXTURE,
  node_id: "role_bi_developer",
  slug: "bi-developer",
  title: "BI Developer",
  is_mock: false,
  has_mock_data: false,
};

const LATEX_NOTE_FORECAST: NodeForecastResponse = {
  node_id: "role_data_analyst",
  forecast_available: true,
  model_type: "ridge_linear_v1",
  horizon_years: 3,
  sample_size: 6,
  backtest_mape: 1.25,
  unit: "index_base_100",
  source_url: "https://www.ncs.gov.in/",
  collected_at: "2026-02-01",
  has_mock_data: false,
  limitation_note: "Backtested on 2-year holdout ($n=6$).",
  points: [
    {
      period_year: 2025,
      is_forecast: false,
      demand_index: 120.0,
      ci_lower: null,
      ci_upper: null,
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: false,
    },
    {
      period_year: 2028,
      is_forecast: true,
      demand_index: 145.0,
      ci_lower: 138.0,
      ci_upper: 152.0,
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: false,
    },
  ],
};

test.describe("Persistent Thread, Action Plan, Saved Comparisons & Print Polish (P2-07)", () => {
  test("persists multi-turn Advisor thread in sessionStorage, scopes citations per turn, copies per turn, and clears thread", async ({
    page,
  }) => {
    await mockPathPulseApi(page);
    await page.addInitScript(() => {
      Object.defineProperty(window, "__copiedTexts", {
        value: [] as string[],
        writable: true,
        configurable: true,
      });
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text: string) => {
            (window as unknown as { __copiedTexts: string[] }).__copiedTexts.push(
              text
            );
          },
        },
        configurable: true,
      });
    });

    await page.route("**/api/v1/advisor/query", async (route) => {
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      const body = route.request().postDataJSON() as { question: string };
      const isSecond = body.question.toLowerCase().includes("second turn");
      const payload: AdvisorQueryResponse = {
        answer: isSecond
          ? "Second answer cites the same source [chunk_shared_01]."
          : "First answer cites the shared source [chunk_shared_01].",
        refused: false,
        cached: isSecond,
        has_mock_data: false,
        citations: [
          {
            chunk_id: "chunk_shared_01",
            node_id: "role_data_analyst",
            title: "NCS India Shared Source",
            source_url: "https://www.ncs.gov.in/",
            collected_at: "2026-02-01",
          },
        ],
      };
      await route.fulfill({
        status: 200,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");

    const advisorTrigger = page.getByTestId("advisor-trigger-button");
    await advisorTrigger.click();
    const drawer = page.getByTestId("ai-advisor-drawer");
    const input = drawer.getByTestId("advisor-question-input");

    // Turn 1
    await input.fill("First turn question");
    await drawer.getByTestId("advisor-submit-button").click();
    await expect(drawer.getByTestId("advisor-thread-turn")).toHaveCount(1);

    // Turn 2 sharing exact same chunk_id
    await input.fill("Second turn question");
    await drawer.getByTestId("advisor-submit-button").click();
    await expect(drawer.getByTestId("advisor-thread-turn")).toHaveCount(2);

    const turns = drawer.getByTestId("advisor-thread-turn");
    const turn1 = turns.nth(0);
    const turn2 = turns.nth(1);

    // Clicking [1] in Turn 1 highlights ONLY Turn 1's source card
    await turn1.getByTestId("advisor-inline-citation-1").click();
    await expect(
      turn1.getByTestId("advisor-citation-chunk_shared_01")
    ).toHaveAttribute("data-highlighted", "true");
    await expect(
      turn2.getByTestId("advisor-citation-chunk_shared_01")
    ).not.toHaveAttribute("data-highlighted", "true");

    // Per-turn Copy marks only Turn 1 as Copied
    await turn1.getByTestId("advisor-copy-answer-button").click();
    await expect(turn1.getByTestId("advisor-copy-answer-button")).toContainText(
      "Copied"
    );
    await expect(turn2.getByTestId("advisor-copy-answer-button")).toContainText(
      "Copy"
    );

    // Close drawer, select a node, reopen drawer -> thread persists
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await page
      .getByTestId("roadmap-node-role_data_analyst")
      .getByRole("button", { name: /Data Analyst/i })
      .first()
      .click();
    await advisorTrigger.click();
    await expect(drawer.getByTestId("advisor-thread-turn")).toHaveCount(2);

    // Clear Thread button meets 44x44px and wipes turns
    const clearBtn = drawer.getByTestId("advisor-clear-thread-button");
    const clearBox = await clearBtn.boundingBox();
    expect(clearBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    await clearBtn.click();
    await expect(drawer.getByTestId("advisor-thread-turn")).toHaveCount(0);
  });

  test("builds deterministic Week-by-Week Action Plan, keys completion by stable node ID across Skill-Gap filtering & reload, and resets per role", async ({
    page,
  }) => {
    await mockPathPulseApi(page);
    await page.route("**/api/v1/roadmaps?mode=graduate**", async (route) => {
      await route.fulfill({
        status: 200,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify(EXTENDED_GRADUATE_ROADMAP),
      });
    });
    await page.route("**/api/v1/nodes/role_data_engineer", async (route) => {
      await route.fulfill({
        status: 200,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify(DATA_ENGINEER_DETAIL),
      });
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");

    // Open Data Analyst drawer -> verify deterministic sequence & check SQL
    await page
      .getByTestId("roadmap-node-role_data_analyst")
      .getByRole("button", { name: /Data Analyst/i })
      .first()
      .click();

    const planSection = page.getByTestId("study-plan-section");
    await expect(planSection).toBeVisible();
    await expect(planSection.getByTestId("study-plan-progress")).toContainText(
      "0 / 4 done"
    );

    // Check SQL step
    await planSection.getByTestId("study-plan-step-skill_sql").click();
    await expect(planSection.getByTestId("study-plan-progress")).toContainText(
      "1 / 4 done"
    );

    // Reload and confirm SQL stays checked
    await page.reload();
    await page
      .getByTestId("roadmap-node-role_data_analyst")
      .getByRole("button", { name: /Data Analyst/i })
      .first()
      .click();
    await expect(
      planSection.getByTestId("study-plan-step-skill_sql").locator("input")
    ).toBeChecked();

    // Run Skill-Gap excluding Python -> Week numbers shift, SQL stays checked!
    await page.getByTestId("skill-gap-trigger-button").click();
    await page.getByTestId("skill-option-skill_python_analytics").click();
    await page.getByTestId("skill-gap-submit-button").click();
    await expect(page.getByTestId("skill-gap-summary-bar")).toBeVisible();
    await page.getByTestId("skill-gap-view-plan-button").click();

    await expect(planSection.getByTestId("study-plan-progress")).toContainText(
      "1 / 3 done"
    );
    await expect(
      planSection.getByTestId("study-plan-step-skill_sql").locator("input")
    ).toBeChecked();
    await expect(
      planSection.getByTestId("study-plan-step-skill_python_analytics")
    ).toHaveCount(0);

    // Reset Progress clears current role only
    await planSection.getByTestId("study-plan-reset-button").click();
    await expect(planSection.getByTestId("study-plan-progress")).toContainText(
      "0 / 3 done"
    );

    // Zero horizontal overflow on 390px mobile
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
  });

  test("pins deduplicated Saved Compare Pairs, resets secondary node on Compare with..., reopens cross-mode, and removes per pair", async ({
    page,
  }) => {
    await mockPathPulseApi(page);
    await page.route("**/api/v1/roadmaps?mode=graduate**", async (route) => {
      await route.fulfill({
        status: 200,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify(EXTENDED_GRADUATE_ROADMAP),
      });
    });
    await page.route("**/api/v1/nodes/role_data_engineer", async (route) => {
      await route.fulfill({
        status: 200,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify(DATA_ENGINEER_DETAIL),
      });
    });
    await page.route("**/api/v1/nodes/role_bi_developer", async (route) => {
      await route.fulfill({
        status: 200,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify(BI_DEVELOPER_DETAIL),
      });
    });

    for (const viewport of [
      { width: 1024, height: 768 },
      { width: 1280, height: 720 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/");
      const searchBox = await page
        .getByTestId("global-search-input")
        .boundingBox();
      expect(searchBox?.width ?? 0).toBeGreaterThanOrEqual(240);
    }

    // Open Data Analyst -> Compare with BI Developer -> Pin Comparison
    await page
      .getByTestId("roadmap-node-role_data_analyst")
      .getByRole("button", { name: /Data Analyst/i })
      .first()
      .click();
    await page.getByTestId("compare-with-button").click();
    const compareModal = page.getByTestId("compare-modal");
    await expect(compareModal).toBeVisible();
    await compareModal
      .getByTestId("compare-secondary-select")
      .selectOption("role_bi_developer");

    const pinBtn = compareModal.getByTestId("compare-pin-button");
    const pinBox = await pinBtn.boundingBox();
    expect(pinBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    await pinBtn.click();
    await expect(pinBtn).toHaveAttribute("aria-pressed", "true");
    await expect(pinBtn).toContainText("Pinned");

    await compareModal.getByTestId("compare-modal-close").click();

    // Reverse pair (BI Developer vs Data Analyst) is already pinned (deduplicated)
    await page
      .getByTestId("roadmap-node-role_bi_developer")
      .getByRole("button", { name: /BI Developer/i })
      .first()
      .click();
    await page.getByTestId("compare-with-button").click();
    await compareModal
      .getByTestId("compare-secondary-select")
      .selectOption("role_data_analyst");
    await expect(compareModal.getByTestId("compare-pin-button")).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await compareModal.getByTestId("compare-modal-close").click();

    // Reload and verify Saved badge + descriptive aria-label persist
    await page.reload();
    const savedBtn = page.getByTestId("saved-bookmarks-button");
    await expect(savedBtn).toHaveAttribute(
      "aria-label",
      /0 bookmarks and 1 comparison/i
    );
    await expect(page.getByTestId("saved-bookmarks-count")).toContainText("1");

    // Switch to Student mode, then reopen pinned graduate pair in 1 click
    await page.getByRole("tab", { name: /Student/i }).click();
    await expect(page.getByRole("tab", { name: /Student/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await savedBtn.click();
    const pairKey = "role_bi_developer::role_data_analyst";
    await page.getByTestId(`saved-comparison-open-${pairKey}`).click();
    await expect(page.getByRole("tab", { name: /Graduate/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await expect(compareModal).toBeVisible();
    await expect(
      compareModal.getByTestId("compare-secondary-select")
    ).toHaveValue("role_data_analyst");
    await compareModal.getByTestId("compare-modal-close").click();

    // Opening via "Compare with..." resets secondary node (does not stick on prior saved pair)
    await page
      .getByTestId("roadmap-node-role_data_analyst")
      .getByRole("button", { name: /Data Analyst/i })
      .first()
      .click();
    await page.getByTestId("compare-with-button").click();
    await expect(
      compareModal.getByTestId("compare-secondary-select")
    ).toHaveValue("role_data_engineer");
    await compareModal.getByTestId("compare-modal-close").click();

    // Remove saved pair
    await savedBtn.click();
    await page.getByTestId(`saved-comparison-remove-${pairKey}`).click();
    await expect(page.getByTestId("saved-bookmarks-count")).toHaveCount(0);
  });

  test("renders polished Print PDF ROI payback column, deduplicated dates, single CSS checkboxes, plain n=6, and printed action plan", async ({
    page,
  }) => {
    await mockPathPulseApi(page);
    await page.route(
      "**/api/v1/nodes/role_data_analyst/forecast",
      async (route) => {
        await route.fulfill({
          status: 200,
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
          body: JSON.stringify(LATEX_NOTE_FORECAST),
        });
      }
    );
    await page.addInitScript(() => {
      Object.defineProperty(window, "__printCount", {
        value: 0,
        writable: true,
        configurable: true,
      });
      window.print = () => {
        (window as unknown as { __printCount: number }).__printCount += 1;
      };
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");

    await page
      .getByTestId("roadmap-node-role_data_analyst")
      .getByRole("button", { name: /Data Analyst/i })
      .first()
      .click();

    // Check one step in Action Plan before printing
    await page
      .getByTestId("study-plan-section")
      .getByTestId("study-plan-step-skill_sql")
      .click();

    await page.getByTestId("drawer-print-button").click();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { __printCount: number }).__printCount
        )
      )
      .toBe(1);

    const printPlan = page.getByTestId("print-career-plan");
    // Deduplicated date when Verified == Collected
    await expect(printPlan.getByTestId("print-provenance-dates")).toContainText(
      "Verified & Collected: 2026-02-01"
    );

    // 5-column ROI table with Est. Payback (mos) matching exact backend formula (5 mos)
    const roiTable = printPlan.getByTestId("print-roi-table");
    await expect(roiTable.locator("thead th")).toHaveCount(5);
    await expect(roiTable).toContainText("Est. Payback (mos)");
    await expect(roiTable).toContainText("₹0 – ₹15,000");
    await expect(roiTable).toContainText("5 mos");

    // Plain text n=6 (no raw $n=6$)
    const noteText = await printPlan
      .getByTestId("print-forecast-note")
      .innerText();
    expect(noteText).toContain("n=6");
    expect(noteText).not.toContain("$n=6$");

    // Single CSS print checkboxes (zero ASCII [ ] / [x] artifacts)
    const planHtml = await printPlan.innerText();
    expect(planHtml).not.toContain("[ ]");
    expect(planHtml).not.toContain("[x]");
    expect(
      await printPlan.locator(".print-checkbox--checked").count()
    ).toBeGreaterThanOrEqual(1);
    await expect(
      printPlan.getByTestId("print-study-plan-section")
    ).toContainText("Week 1:");
  });
});
