import { expect, test } from "@playwright/test";
import { mockPathPulseApi } from "./fixtures/verticalSliceFixtures";

test.describe("Methodology & Data Health Page (P2-06)", () => {
  test("navigates from toolbar without shrinking GlobalSearchBar at 1024px and 1280px", async ({
    page,
  }) => {
    await mockPathPulseApi(page);

    for (const viewport of [
      { width: 1024, height: 768 },
      { width: 1280, height: 720 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/");

      const searchInput = page.getByTestId("global-search-input");
      await expect(searchInput).toBeVisible();
      const box = await searchInput.boundingBox();
      expect(box).not.toBeNull();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(240);

      const methodologyLink = page.getByTestId("methodology-toolbar-link");
      await expect(methodologyLink).toBeVisible();
    }

    await page.getByTestId("methodology-toolbar-link").click();
    await expect(page).toHaveURL(/\/methodology$/);
    await expect(
      page.getByRole("heading", { name: "Methodology & Data Health", exact: true })
    ).toBeVisible();

    await expect(page.getByTestId("back-to-roadmap-link")).toBeVisible();
    await page.getByTestId("back-to-roadmap-link").click();
    await expect(page).toHaveURL(/^https?:\/\/[^/]+\/(\?mode=graduate)?$/);
  });

  test("renders live data health, RAG policy, sandbox re-ranking, all-zero guard, reset, sorting, and source search", async ({
    page,
  }) => {
    await mockPathPulseApi(page);
    await page.goto("/methodology");

    // Demo data banner propagates has_mock_data
    await expect(page.getByTestId("demo-data-banner")).toBeVisible();
    await expect(page.getByTestId("count-nodes")).toHaveText("70");
    await expect(page.getByTestId("count-edges")).toHaveText("140");
    await expect(page.getByTestId("count-scored-roles")).toHaveText("3");
    await expect(page.getByTestId("count-chunks")).toHaveText("124");
    await expect(page.getByTestId("rag-policy-card")).toContainText(
      "gemini-embedding-001"
    );
    await expect(page.getByTestId("rag-policy-card")).toContainText("0.65");

    // Default weights produce exact rank delta 0
    await expect(page.getByTestId("sandbox-delta-role_ai_ml_engineer")).toHaveText("0");
    await expect(page.getByTestId("sandbox-delta-role_data_analyst")).toHaveText("0");
    await expect(page.getByTestId("sandbox-delta-role_manual_qa_tester")).toHaveText("0");

    // Push Resilience (A) to 100 and zero out G, C, S, D -> triggers green guardrail on Data Analyst (A=85, G=41.39 < 55)
    await page.getByTestId("sandbox-slider-G").fill("0");
    await page.getByTestId("sandbox-slider-C").fill("0");
    await page.getByTestId("sandbox-slider-S").fill("0");
    await page.getByTestId("sandbox-slider-D").fill("0");
    await page.getByTestId("sandbox-slider-A").fill("100");

    await expect(page.getByTestId("sandbox-score-role_data_analyst")).toHaveText("85.00");
    await expect(
      page.getByTestId("sandbox-guardrail-role_data_analyst")
    ).toBeVisible();

    // All-zero guard prevents NaN and displays amber notice
    await page.getByTestId("sandbox-slider-A").fill("0");
    await expect(page.getByTestId("sandbox-zero-guard")).toBeVisible();
    await expect(page.getByTestId("sandbox-score-role_data_analyst")).not.toContainText(
      "NaN"
    );
    await expect(page.getByTestId("sandbox-score-role_ai_ml_engineer")).toHaveText("83.03");

    // Reset restores official weights and delta 0
    await page.getByTestId("sandbox-reset-button").click();
    await expect(page.getByTestId("sandbox-zero-guard")).toHaveCount(0);
    await expect(page.getByTestId("sandbox-delta-role_data_analyst")).toHaveText("0");

    // Backtest scorecard sorting toggles aria-sort
    const mapeHeader = page.locator('th[aria-sort]').filter({ hasText: "Holdout MAPE" });
    await expect(mapeHeader).toHaveAttribute("aria-sort", "ascending");
    await page.getByTestId("sort-mape").click();
    await expect(mapeHeader).toHaveAttribute("aria-sort", "descending");

    // Source directory search matches target_tables (roi_profiles) and enforces http(s) links
    await page.getByTestId("sources-search-input").fill("roi_profiles");
    await expect(page.getByTestId("source-card-nirf_india")).toBeVisible();
    await expect(page.getByTestId("source-card-ncs_india")).toHaveCount(0);

    const sourceLink = page
      .getByTestId("source-card-nirf_india")
      .getByRole("link", { name: /Visit Source/i });
    await expect(sourceLink).toHaveAttribute("href", /^https?:\/\//);

    // Clear search and test cadence filter
    await page.getByTestId("sources-search-clear").click();
    await page.getByTestId("sources-cadence-quarterly").click();
    await expect(page.getByTestId("source-card-ncs_india")).toBeVisible();
    await expect(page.getByTestId("source-card-nirf_india")).toHaveCount(0);
  });

  test("has zero horizontal overflow on 390x844 mobile viewport", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockPathPulseApi(page);
    await page.goto("/methodology");

    await expect(page.getByTestId("data-health-section")).toBeVisible();
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
  });
});
