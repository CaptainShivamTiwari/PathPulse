import { expect, test } from "@playwright/test";
import { mockPathPulseApi } from "./fixtures/verticalSliceFixtures";

test.describe("Vertical Slice #1 — Data Analyst End-to-End", () => {
  test("canvas loads, toggles Student/Graduate modes, opens Data Analyst drawer, badge modal, forecast chart + citations, and submits flag", async ({
    page,
  }) => {
    const apiRecorder = await mockPathPulseApi(page);

    await page.goto("/");

    // 1. Canvas loads in Graduate mode with Demo Data Guardrail + BackendStatus
    await expect(
      page.getByRole("heading", { name: "Graduate Job Roles" })
    ).toBeVisible();
    await expect(page.getByText(/API Online.*DB Connected/i)).toBeVisible();

    const demoBanner = page.getByTestId("demo-data-banner");
    await expect(demoBanner).toBeVisible();
    await expect(demoBanner).toContainText("DEMO DATA — NOT VERIFIED");

    const dataAnalystNode = page.getByTestId("roadmap-node-role_data_analyst");
    await expect(dataAnalystNode).toBeVisible();
    await expect(page.getByTestId("roadmap-node-skill_sql")).toBeVisible();

    // 2. Mode toggle: Graduate -> Student Pathways -> Graduate Job Roles
    const studentTab = page.getByRole("tab", { name: /Student/i });
    const graduateTab = page.getByRole("tab", { name: /Graduate/i });

    await studentTab.click();
    await expect(studentTab).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByTestId("roadmap-node-stage_class_12_pcm")
    ).toBeVisible();
    await expect(page.getByTestId("roadmap-node-exam_jee_main")).toBeVisible();

    await graduateTab.click();
    await expect(graduateTab).toHaveAttribute("aria-selected", "true");
    await expect(dataAnalystNode).toBeVisible();

    // 3. Click Data Analyst node -> Node Intelligence Drawer opens
    await dataAnalystNode
      .getByRole("button", { name: /Data Analyst/i })
      .first()
      .click();

    const drawer = page.getByTestId("node-inspector-drawer");
    await expect(drawer).toBeVisible();
    await expect(
      drawer.getByRole("heading", { name: "Data Analyst" })
    ).toBeVisible();
    await expect(drawer.getByText("Verified: 2026-02-01")).toBeVisible();

    const drawerSourceLink = drawer.getByRole("link", {
      name: "Source",
      exact: true,
    });
    await expect(drawerSourceLink).toHaveAttribute(
      "href",
      "https://www.ncs.gov.in/"
    );

    await expect(drawer.getByTestId("starter-projects-section")).toContainText(
      "UPI Cohort Retention Dashboard"
    );

    // 4. Switch to Forecast tab & verify Recharts Demand History + 95% CI Forecast Chart + Source Citation
    await drawer.getByTestId("drawer-tab-forecast").click();
    const forecastSection = drawer.getByTestId("demand-forecast-section");
    await expect(forecastSection).toBeVisible();
    await expect(
      forecastSection.locator("svg.recharts-surface").first()
    ).toBeVisible();
    await expect(forecastSection).toContainText("Historical (Observed)");
    await expect(forecastSection).toContainText("Ridge Forecast (Max 3-Yr)");
    await expect(forecastSection).toContainText("95% Confidence Interval");

    const forecastFooter = drawer.getByTestId("forecast-provenance-footer");
    await expect(forecastFooter).toContainText("Ridge Regression");
    await expect(forecastFooter).toContainText("n = 6 yrs");
    await expect(forecastFooter).toContainText("MAPE: 0.53%");
    await expect(forecastFooter).toContainText("Collected: 2026-02-01");

    const seriesSourceLink = forecastFooter.getByRole("link", {
      name: "Series Source",
    });
    await expect(seriesSourceLink).toHaveAttribute(
      "href",
      "https://www.ncs.gov.in/"
    );

    // 5. Switch to ROI tab, verify profiles & interactive ROI Payback Calculator (including 0 INR scholarship)
    await drawer.getByTestId("drawer-tab-roi").click();
    await expect(drawer.getByTestId("roi-profiles-section")).toContainText(
      "Self-Paced / Public MOOCs"
    );
    await expect(drawer.getByTestId("roi-calculation-result")).toBeVisible();
    await expect(drawer.getByTestId("roi-tuition-used")).toContainText("7,500");

    await drawer.getByLabel(/Custom Tuition/i).fill("0");
    await drawer.getByLabel(/Monthly Living Cost/i).fill("5000");
    await drawer
      .getByRole("spinbutton", { name: /Post-Placement Savings Rate/i })
      .fill("25");
    await drawer.getByTestId("roi-calculate-button").click();

    await expect(drawer.getByTestId("roi-tuition-used")).toHaveText("₹0");
    await expect(drawer.getByTestId("roi-total-outlay")).toContainText("30,000");
    expect(apiRecorder.roiCalculations).toContainEqual({
      node_id: "role_data_analyst",
      tier_key: "self_paced",
      custom_tuition_inr: 0,
      monthly_living_cost_inr: 5000,
      savings_rate_pct: 25,
    });

    // 6. Switch back to Overview tab & open Badge Explainability Modal
    await drawer.getByTestId("drawer-tab-overview").click();
    const badgeButton = dataAnalystNode.getByRole("button", {
      name: "Inspect Market Momentum score breakdown for Data Analyst",
    });
    await badgeButton.click();

    const modal = page.getByTestId("score-breakdown-modal");
    await expect(modal).toBeVisible();
    await expect(modal).toContainText("High Growth & Resilient");
    await expect(modal).toContainText("71.45");
    await expect(modal).toContainText("0.30*G + 0.25*C + 0.20*S + 0.15*A + 0.10*D");
    await expect(modal).toContainText("Hiring Growth Velocity");
    await expect(modal).toContainText("Supply / Competition Balance");
    await expect(modal).toContainText("Entry Salary Trajectory");
    await expect(modal).toContainText("Automation & Tooling Resilience");
    await expect(modal).toContainText("Data Confidence & Freshness");
    await expect(
      modal.getByRole("link", { name: "Primary Source" })
    ).toHaveAttribute("href", "https://www.ncs.gov.in/");

    // Escape closes modal without closing the drawer
    await page.keyboard.press("Escape");
    await expect(modal).toBeHidden();
    await expect(drawer).toBeVisible();

    // 7. Submit Flag Outdated Info form (POST /api/v1/flags)
    await drawer.getByTestId("flag-outdated-toggle").click();
    await drawer
      .getByLabel(/What needs updating\?/i)
      .fill("Verify 2026 entry-level analyst salary range.");
    await drawer
      .getByLabel(/Official Source URL/i)
      .fill("https://www.ncs.gov.in/");
    await drawer.getByTestId("flag-submit-button").click();

    await expect(drawer.getByTestId("flag-submit-success")).toContainText(
      "Flag #1"
    );
    expect(apiRecorder.submittedFlags).toEqual([
      {
        node_id: "role_data_analyst",
        reason: "outdated_fee",
        details: "Verify 2026 entry-level analyst salary range.",
        suggested_source_url: "https://www.ncs.gov.in/",
      },
    ]);

    // 8. Select node without ROI profiles (skill_sql) -> graceful empty state, no extra ROI request
    const roiCountBeforeSkill = apiRecorder.roiCalculations.length;
    await page
      .getByTestId("roadmap-node-skill_sql")
      .getByRole("button", { name: /SQL/i })
      .first()
      .click();
    await drawer.getByTestId("drawer-tab-roi").click();
    await expect(drawer.getByTestId("roi-empty-state")).toBeVisible();
    await expect(drawer.getByTestId("roi-calculation-result")).toHaveCount(0);
    expect(apiRecorder.roiCalculations.length).toBe(roiCountBeforeSkill);

    // Close inspector drawer before launching Skill-Gap Simulator
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();

    // 9. Skill-Gap Simulator: open modal, select Python as known, apply overlay, assert node states & reset
    await page.getByTestId("skill-gap-trigger-button").click();
    const skillGapModal = page.getByTestId("skill-gap-modal");
    await expect(skillGapModal).toBeVisible();

    await skillGapModal
      .getByTestId("skill-option-skill_python_analytics")
      .click();
    await skillGapModal.getByTestId("skill-gap-submit-button").click();
    await expect(skillGapModal).toBeHidden();

    const summaryBar = page.getByTestId("skill-gap-summary-bar");
    await expect(summaryBar).toBeVisible();
    await expect(summaryBar.getByTestId("skill-gap-readiness")).toHaveText(
      "33.33%"
    );
    await expect(
      summaryBar.getByTestId("skill-gap-completed-count")
    ).toHaveText("1");
    await expect(summaryBar.getByTestId("skill-gap-missing-count")).toHaveText(
      "2"
    );
    await expect(summaryBar.getByTestId("skill-gap-prep-weeks")).toHaveText(
      "6 weeks"
    );

    await expect(dataAnalystNode).toHaveAttribute(
      "data-overlay-state",
      "target"
    );
    await expect(
      page.getByTestId("roadmap-node-skill_python_analytics")
    ).toHaveAttribute("data-overlay-state", "completed");
    await expect(
      page.getByTestId("roadmap-node-skill_sql")
    ).toHaveAttribute("data-overlay-state", "missing");
    await expect(
      page.getByTestId("roadmap-node-tool_power_bi")
    ).toHaveAttribute("data-overlay-state", "missing");
    await expect(
      page.getByTestId("roadmap-node-proj_upi_cohort_dashboard")
    ).toHaveAttribute("data-overlay-state", "project");

    expect(apiRecorder.skillGapSimulations).toEqual([
      {
        current_background: "B.E. ECE",
        known_skill_ids: ["skill_python_analytics"],
        target_role_id: "role_data_analyst",
      },
    ]);

    await summaryBar.getByTestId("skill-gap-reset-button").click();
    await expect(summaryBar).toBeHidden();
    await expect(dataAnalystNode).not.toHaveAttribute("data-overlay-state");

    // 10. Global Fuzzy Search (Ctrl+K), mode/tier filtering, Escape close, and cross-mode jump + focus
    const searchInput = page.getByTestId("global-search-input");
    await page.keyboard.press("Control+k");
    await expect(searchInput).toBeFocused();

    // Fuzzy query with Graduate + Green tier filter
    await searchInput.fill("Analist");
    const searchDropdown = page.getByTestId("global-search-dropdown");
    await expect(searchDropdown).toBeVisible();
    await searchDropdown.getByTestId("search-filter-mode-graduate").click();
    await searchDropdown.getByTestId("search-filter-tier-green").click();

    const analystResult = searchDropdown.getByTestId(
      "search-result-role_data_analyst"
    );
    await expect(analystResult).toBeVisible();
    await expect(analystResult).toContainText("High Growth & Resilient");

    // Escape closes the open search dropdown cleanly
    await searchInput.press("Escape");
    await expect(searchDropdown).toBeHidden();

    // Reset filters, search "JEE", and press Enter to switch to Student mode + open JEE Main drawer
    await page.keyboard.press("Control+k");
    await expect(searchInput).toBeFocused();
    await searchInput.fill("JEE");
    await expect(searchDropdown).toBeVisible();
    await searchDropdown.getByTestId("search-filter-mode-all").click();
    await searchDropdown.getByTestId("search-filter-tier-all").click();

    const jeeResult = searchDropdown.getByTestId("search-result-exam_jee_main");
    await expect(jeeResult).toBeVisible();
    await expect(jeeResult).toContainText("Switch mode");

    await searchInput.focus();
    await searchInput.press("ArrowDown");
    await searchInput.press("ArrowUp");
    await searchInput.press("Enter");

    await expect(searchDropdown).toBeHidden();
    await expect(studentTab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("roadmap-node-exam_jee_main")).toBeVisible();
    await expect(drawer).toBeVisible();
    await expect(
      drawer.getByRole("heading", { name: "JEE Main" })
    ).toBeVisible();
    expect(apiRecorder.searchQueries.length).toBeGreaterThanOrEqual(2);
  });
});
