import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import type {
  AdvisorQueryResponse,
  NodeDetailResponse,
  NodeForecastResponse,
  RoadmapResponse,
  RoiCalculateRequest,
  RoiCalculateResponse,
} from "@/types/api";
import {
  DATA_ANALYST_DETAIL_FIXTURE,
  GRADUATE_ROADMAP_FIXTURE,
  STUDENT_ROADMAP_FIXTURE,
  mockPathPulseApi,
} from "./fixtures/verticalSliceFixtures";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
  "Access-Control-Expose-Headers": "Retry-After",
};

const COMPARE_GRADUATE_ROADMAP: RoadmapResponse = {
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
        "Builds reliable ETL pipelines, analytical warehouses, and orchestration systems for data teams.",
      last_verified: "2026-02-01",
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: false,
      momentum: {
        momentum_score: 66.2,
        tier: "orange",
        formula_version: "1.0",
        low_confidence_warning: false,
      },
    },
    {
      node_id: "skill_airflow",
      slug: "airflow",
      title: "Apache Airflow",
      mode: "graduate",
      node_type: "tool",
      summary: "Workflow orchestration and scheduled batch data pipelines.",
      last_verified: "2026-02-01",
      source_url: "https://airflow.apache.org/docs/",
      collected_at: "2026-02-01",
      is_mock: false,
      momentum: null,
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
    {
      edge_id: "edge_de_airflow",
      source_node_id: "role_data_engineer",
      target_node_id: "skill_airflow",
      edge_type: "requires",
      weight: 1.0,
      condition_label: "Orchestration",
      is_mock: false,
    },
  ],
};

const COMPARE_STUDENT_ROADMAP: RoadmapResponse = {
  ...STUDENT_ROADMAP_FIXTURE,
  nodes: [
    ...STUDENT_ROADMAP_FIXTURE.nodes.map((node) =>
      node.node_id === "degree_btech_be" ? { ...node, momentum: null } : node
    ),
    {
      node_id: "degree_bsc_ds_cs",
      slug: "bsc-data-science-cs",
      title: "B.Sc Data Science / CS",
      mode: "student",
      node_type: "degree",
      summary:
        "Three-to-four-year quantitative degree covering statistics, SQL, and Python.",
      last_verified: "2026-02-01",
      source_url: "https://study.iitm.ac.in/ds/",
      collected_at: "2026-02-01",
      is_mock: false,
      momentum: null,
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
  market_score: {
    ...DATA_ANALYST_DETAIL_FIXTURE.market_score!,
    momentum_score: 66.2,
    tier: "orange",
    growth_score: 68.0,
    competition_score: 62.0,
    salary_score: 74.0,
    resilience_score: 70.0,
    confidence_score: 75.0,
    is_mock: false,
  },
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

const DATA_ENGINEER_FORECAST: NodeForecastResponse = {
  node_id: "role_data_engineer",
  forecast_available: true,
  model_type: "ridge_linear_v1",
  horizon_years: 3,
  sample_size: 6,
  backtest_mape: 2.1,
  unit: "index_base_100",
  source_url: "https://www.ncs.gov.in/",
  collected_at: "2026-02-01",
  has_mock_data: false,
  limitation_note: "Backtested on 2-year holdout (n=6).",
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
      demand_index: 148.0,
      ci_lower: 140.0,
      ci_upper: 156.0,
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: false,
    },
  ],
};

async function installCompareOverrides(page: Page) {
  await page.route("**/api/v1/roadmaps**", async (route) => {
    const url = new URL(route.request().url());
    const mode = url.searchParams.get("mode");
    const body =
      mode === "student" ? COMPARE_STUDENT_ROADMAP : COMPARE_GRADUATE_ROADMAP;
    await route.fulfill({
      status: 200,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  });

  await page.route("**/api/v1/nodes/role_data_engineer", async (route) => {
    await route.fulfill({
      status: 200,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify(DATA_ENGINEER_DETAIL),
    });
  });

  await page.route(
    "**/api/v1/nodes/role_data_engineer/forecast",
    async (route) => {
      await route.fulfill({
        status: 200,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify(DATA_ENGINEER_FORECAST),
      });
    }
  );

  await page.route("**/api/v1/roi/calculate", async (route) => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const payload = route.request().postDataJSON() as RoiCalculateRequest;
    const response: RoiCalculateResponse = {
      node_id: payload.node_id,
      tier_key: payload.tier_key,
      tier_label:
        payload.tier_key === "govt"
          ? "Government Engineering College"
          : "Self-Paced / Public MOOCs",
      duration_months: payload.tier_key === "govt" ? 48 : 6,
      tuition_used_inr: payload.tier_key === "govt" ? 250000 : 7500,
      total_outlay_inr: payload.tier_key === "govt" ? 634000 : 55500,
      entry_salary_p25_inr: 350000,
      entry_salary_median_inr: payload.tier_key === "govt" ? 750000 : 550000,
      entry_salary_p75_inr: 1100000,
      estimated_monthly_savings_inr:
        payload.tier_key === "govt" ? 18750 : 13750,
      payback_months_p25: payload.tier_key === "govt" ? 50 : 8,
      payback_months_median: payload.tier_key === "govt" ? 34 : 5,
      payback_months_p75: payload.tier_key === "govt" ? 24 : 3,
      source_url: "https://www.nirfindia.org/",
      collected_at: "2026-02-01",
      is_mock: false,
      has_mock_data: false,
    };
    await route.fulfill({
      status: 200,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify(response),
    });
  });
}

test.describe("UI/UX Overhaul & Side-by-Side Compare (P2-04)", () => {
  test("renders safe JSX markdown, compact [1]/[2] superscript citations with adjacent/comma parsing, zero chunk_ leakage, and whitespace-normal prose", async ({
    page,
  }) => {
    await mockPathPulseApi(page);

    const richAnswer: AdvisorQueryResponse = {
      answer:
        "Entry-level **Data Analysts** earn around **INR 5.5 LPA** [chunk_da_a][chunk_da_b] .\nWrapped line continues cleanly [chunk_da_a, chunk_da_b] ,\nwithout raw IDs [chunk_unlisted_99].\n* **SQL** for analytics queries\n- **Power BI** for executive dashboards",
      refused: false,
      cached: false,
      has_mock_data: false,
      citations: [
        {
          chunk_id: "chunk_da_a",
          node_id: "role_data_analyst",
          title: "NCS India Data Analyst Profile",
          source_url: "https://www.ncs.gov.in/",
          collected_at: "2026-02-01",
        },
        {
          chunk_id: "chunk_da_b",
          node_id: null,
          title: "NIRF Placement Benchmark",
          source_url: "https://www.nirfindia.org/",
          collected_at: "2026-02-01",
        },
      ],
    };

    await page.route("**/api/v1/advisor/query", async (route) => {
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify(richAnswer),
      });
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");

    await page.getByTestId("advisor-trigger-button").click();
    const drawer = page.getByTestId("ai-advisor-drawer");
    await drawer.getByTestId("advisor-starter-data-analyst-overview").click();

    const answerCard = drawer.getByTestId("advisor-answer-card");
    await expect(answerCard).toBeVisible();

    // Real JSX <strong> and <ul><li> elements inside rendered prose
    const answerProse = answerCard.getByTestId("advisor-answer-prose");
    await expect(
      answerProse.locator("strong", { hasText: "Data Analysts" })
    ).toBeVisible();
    await expect(answerProse.locator("ul li")).toHaveCount(2);

    // Zero raw chunk_* leakage anywhere in visible text
    const bodyText = await answerCard.innerText();
    expect(bodyText).not.toContain("chunk_da_a");
    expect(bodyText).not.toContain("chunk_da_b");
    expect(bodyText).not.toContain("chunk_unlisted_99");
    expect(bodyText).not.toContain(" .");
    expect(bodyText).not.toContain(" ,");

    // Prose uses whitespace-normal
    const whiteSpace = await answerCard
      .locator("p")
      .first()
      .evaluate((el) => window.getComputedStyle(el).whiteSpace);
    expect(whiteSpace).toBe("normal");

    // Clicking superscript [1] highlights matching source card (data-testid preserved)
    await answerCard.getByTestId("advisor-inline-citation-1").first().click();
    await expect(
      answerCard.getByTestId("advisor-citation-chunk_da_a")
    ).toHaveAttribute("data-highlighted", "true");
    await expect(
      answerCard.getByTestId("advisor-citation-chunk_da_a")
    ).toContainText("NCS India Data Analyst Profile");
    await expect(
      answerCard.getByTestId("advisor-citation-chunk_da_a")
    ).toContainText("Verified: 2026-02-01");
  });

  test("handles onboarding starter goals, Compare ROI tab switch on already-open drawer, mobile wrapping, and localStorage dismissal", async ({
    page,
  }) => {
    await mockPathPulseApi(page);
    await installCompareOverrides(page);

    // Verify clean wrapping on 390px mobile
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    const starterBar = page.getByTestId("onboarding-starter-bar");
    await expect(starterBar).toBeVisible();
    const hasOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth
    );
    expect(hasOverflow).toBe(false);

    // Switch to laptop viewport and test goal jumps
    await page.setViewportSize({ width: 1280, height: 720 });
    await starterBar.getByTestId("starter-goal-after_school").click();
    await expect(page.getByRole("tab", { name: /Student/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    const drawer = page.getByTestId("node-inspector-drawer");
    await expect(drawer).toBeVisible();
    await expect(
      drawer.getByRole("heading", { name: "Class 12 PCM" })
    ).toBeVisible();

    // Clicking Compare ROI switches an already-open drawer to the ROI tab
    await starterBar.getByTestId("starter-goal-compare_roi").click();
    await expect(drawer.getByTestId("drawer-tab-roi")).toHaveAttribute(
      "aria-selected",
      "true"
    );

    // Dismiss persists across reload; shareable URL legitimately restores ?mode=student
    await page.getByTestId("onboarding-dismiss-button").click();
    await expect(starterBar).toBeHidden();
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Student Pathways" })
    ).toBeVisible();
    await expect(starterBar).toHaveCount(0);
  });

  test("shows tier filters only in graduate mode, supports Fit View and dimming, and compares two nodes side by side with Escape focus restore", async ({
    page,
  }) => {
    await mockPathPulseApi(page);
    await installCompareOverrides(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");

    // Tier filters visible in graduate mode + Fit View button
    await expect(page.getByTestId("tier-filter-group")).toBeVisible();
    await expect(page.getByTestId("fit-view-button")).toBeVisible();
    await expect(page.getByTestId("momentum-color-key")).toContainText(
      "Green: High Growth"
    );

    // Filter to High Growth -> orange role dims
    await page.getByTestId("tier-filter-green").click();
    await expect(
      page.getByTestId("roadmap-node-role_data_engineer")
    ).toHaveAttribute("data-dimmed", "true");
    await page.getByTestId("tier-filter-all").click();

    // Open Data Analyst & launch CompareModal
    await page
      .getByTestId("roadmap-node-role_data_analyst")
      .getByRole("button", { name: /Data Analyst/i })
      .first()
      .click();

    const drawer = page.getByTestId("node-inspector-drawer");
    const compareButton = drawer.getByTestId("compare-with-button");
    await expect(compareButton).toBeVisible();
    await compareButton.click();

    const compareModal = page.getByTestId("compare-modal");
    await expect(compareModal).toBeVisible();
    await expect(
      compareModal.getByTestId("compare-roi-assumptions")
    ).toContainText("8,000");
    await expect(
      compareModal.getByTestId("compare-section-skills")
    ).toContainText("SQL & Relational Modeling");
    await expect(
      compareModal.getByTestId("compare-section-skills")
    ).toContainText("Apache Airflow");
    await expect(
      compareModal.getByTestId("compare-section-roi")
    ).toContainText("34 mos");

    // Escape closes ONLY CompareModal and restores focus to trigger while drawer stays open
    await page.keyboard.press("Escape");
    await expect(compareModal).toBeHidden();
    await expect(drawer).toBeVisible();
    await expect(compareButton).toBeFocused();

    // Student mode hides tier filters and shows friendly note in CompareModal
    await page.getByRole("tab", { name: /Student/i }).click();
    await expect(page.getByTestId("tier-filter-group")).toHaveCount(0);

    await page
      .getByTestId("roadmap-node-degree_btech_be")
      .getByRole("button", { name: /B\.Tech/i })
      .first()
      .click();
    await drawer.getByTestId("compare-with-button").click();
    await expect(
      page.getByTestId("compare-section-score")
    ).toContainText("Applies to graduate job roles");
  });
});
