import { expect, test } from "@playwright/test";
import type { AdvisorQueryResponse } from "@/types/api";
import { mockPathPulseApi } from "./fixtures/verticalSliceFixtures";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
  "Access-Control-Expose-Headers": "Retry-After",
};

test.describe("Cold-Start Wake-Up, URLs, Bookmarks, Print & Advisor Polish (P2-05)", () => {
  test("restores valid shareable URL state, safely cleans stale params, preserves skills across student mode, and copies share link with toast", async ({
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

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(
      "/?mode=graduate&node=role_data_analyst&tier=green&skills=skill_python_analytics,skill_python_analytics,nonexistent_skill"
    );

    const drawer = page.getByTestId("node-inspector-drawer");
    await expect(drawer).toBeVisible();
    await expect(
      drawer.getByRole("heading", { name: "Data Analyst" })
    ).toBeVisible();
    await expect(page.getByTestId("tier-filter-green")).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // Invalid/duplicate skills cleaned, valid skill kept
    await expect
      .poll(() => new URL(page.url()).searchParams.get("skills"))
      .toBe("skill_python_analytics");

    // Copy Share Link computes URL directly from state and shows toast
    await page.getByTestId("copy-share-link-button").click();
    await expect(page.getByTestId("app-toast")).toContainText(
      "Share link copied!"
    );
    const copiedUrls = await page.evaluate(
      () => (window as unknown as { __copiedTexts: string[] }).__copiedTexts
    );
    expect(copiedUrls[0]).toContain("mode=graduate");
    expect(copiedUrls[0]).toContain("node=role_data_analyst");
    expect(copiedUrls[0]).toContain("tier=green");
    expect(copiedUrls[0]).toContain("skills=skill_python_analytics");

    // Switching to Student mode preserves skills param untouched
    await page.getByRole("tab", { name: /Student/i }).click();
    await expect
      .poll(() => new URL(page.url()).searchParams.get("mode"))
      .toBe("student");
    expect(new URL(page.url()).searchParams.get("skills")).toBe(
      "skill_python_analytics"
    );

    // Bogus / stale URL params fail safely and get cleaned
    await page.goto(
      "/?mode=bogus&node=nonexistent_node&tier=purple&skills=skill_python_analytics"
    );
    await expect(
      page.getByRole("heading", { name: "Graduate Job Roles" })
    ).toBeVisible();
    await expect(drawer).toHaveCount(0);
    await expect
      .poll(() => new URL(page.url()).searchParams.get("mode"))
      .toBe("graduate");
    expect(new URL(page.url()).searchParams.get("node")).toBeNull();
    expect(new URL(page.url()).searchParams.get("tier")).toBeNull();
  });

  test("persists bookmarks across reload, keeps header compact at 1024px-1280px and 390px, preserves Escape layering, and triggers print summary", async ({
    page,
  }) => {
    await mockPathPulseApi(page);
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

    // Check compact header width budget at 1024px & 1280px
    for (const viewport of [
      { width: 1024, height: 768 },
      { width: 1280, height: 720 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/");
      await expect(
        page.getByRole("heading", { name: "Graduate Job Roles" })
      ).toBeVisible();
      const searchBox = await page
        .getByTestId("global-search-input")
        .boundingBox();
      expect(searchBox?.width ?? 0).toBeGreaterThanOrEqual(240);
    }

    // Bookmark Data Analyst from NodeInspectorDrawer
    await page
      .getByTestId("roadmap-node-role_data_analyst")
      .getByRole("button", { name: /Data Analyst/i })
      .first()
      .click();
    const drawer = page.getByTestId("node-inspector-drawer");
    await expect(drawer).toBeVisible();

    const bookmarkBtn = drawer.getByTestId("drawer-bookmark-button");
    await bookmarkBtn.click();
    await expect(bookmarkBtn).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("saved-bookmarks-count")).toContainText("1");

    // Export / Print Summary triggers window.print() after DOM commit
    await drawer.getByTestId("drawer-print-button").click();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { __printCount: number }).__printCount
        )
      )
      .toBe(1);
    const printPlan = page.getByTestId("print-career-plan");
    await expect(printPlan).toHaveAttribute("data-print-scope", "node");
    await expect(printPlan.getByTestId("print-roi-assumptions")).toContainText(
      "₹8,000/mo living cost, 30% savings baseline"
    );

    // Reload and verify bookmark persisted in localStorage
    await page.reload();
    await expect(page.getByTestId("saved-bookmarks-count")).toContainText("1");

    // Open Saved popover and verify Escape closes ONLY popover (not drawer)
    await page
      .getByTestId("roadmap-node-role_data_analyst")
      .getByRole("button", { name: /Data Analyst/i })
      .first()
      .click();
    await expect(drawer).toBeVisible();
    const savedBtn = page.getByTestId("saved-bookmarks-button");
    await savedBtn.click();
    const popover = page.getByTestId("saved-bookmarks-popover");
    await expect(popover).toBeVisible();
    await expect(
      popover.getByTestId("saved-bookmark-item-role_data_analyst")
    ).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(popover).toBeHidden();
    await expect(drawer).toBeVisible();
    await expect(savedBtn).toBeFocused();

    // Mobile 390px has zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Graduate Job Roles" })
    ).toBeVisible();
    const hasOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth
    );
    expect(hasOverflow).toBe(false);
  });

  test("renames starter chip to High-Growth and copies clean plain-text answer with numbered sources and zero chunk_ leakage", async ({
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

    const responsePayload: AdvisorQueryResponse = {
      answer:
        "Entry-level **Data Analysts** earn **INR 5.5 LPA** [chunk_da_1][chunk_da_2] .\n* Strong demand for **SQL** [chunk_da_1, chunk_unknown_99]",
      refused: false,
      cached: false,
      has_mock_data: false,
      citations: [
        {
          chunk_id: "chunk_da_1",
          node_id: "role_data_analyst",
          title: "NCS India Data Analyst Profile",
          source_url: "https://www.ncs.gov.in/",
          collected_at: "2026-02-01",
        },
        {
          chunk_id: "chunk_da_2",
          node_id: null,
          title: "NIRF Placement Report",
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
        body: JSON.stringify(responsePayload),
      });
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");
    await page.getByTestId("advisor-trigger-button").click();

    const drawer = page.getByTestId("ai-advisor-drawer");
    await expect(
      drawer.getByTestId("advisor-starter-green-tier-pivots")
    ).toContainText("Best High-Growth roles to pivot");

    await drawer.getByTestId("advisor-starter-green-tier-pivots").click();
    await expect(drawer.getByTestId("advisor-answer-card")).toBeVisible();

    const copyBtn = drawer.getByTestId("advisor-copy-answer-button");
    const box = await copyBtn.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);

    await copyBtn.click();
    await expect(copyBtn).toContainText("Copied");

    const copiedTexts = await page.evaluate(
      () => (window as unknown as { __copiedTexts: string[] }).__copiedTexts
    );
    expect(copiedTexts).toHaveLength(1);
    const copied = copiedTexts[0];
    expect(copied).toContain("[1] NCS India Data Analyst Profile — https://www.ncs.gov.in/");
    expect(copied).toContain("[2] NIRF Placement Report — https://www.nirfindia.org/");
    expect(copied).not.toContain("chunk_da_1");
    expect(copied).not.toContain("chunk_da_2");
    expect(copied).not.toContain("chunk_unknown_99");
    expect(copied).not.toContain("**");
  });

  test("shows calm amber cold-start wake-up UX before recovering automatically on retry", async ({
    page,
  }) => {
    await mockPathPulseApi(page);

    let healthAttempts = 0;
    let roadmapAttempts = 0;

    await page.route("**/health", async (route) => {
      healthAttempts += 1;
      if (healthAttempts <= 1) {
        await route.fulfill({
          status: 503,
          headers: CORS_HEADERS,
          body: JSON.stringify({ detail: "Starting" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "ok",
          database: "connected",
          environment: "production",
          last_etl_update: "2026-02-01",
        }),
      });
    });

    await page.route("**/api/v1/roadmaps**", async (route) => {
      roadmapAttempts += 1;
      if (roadmapAttempts <= 1) {
        await route.fulfill({
          status: 503,
          headers: CORS_HEADERS,
          body: JSON.stringify({ detail: "Service waking up" }),
        });
        return;
      }
      await route.fallback();
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");

    // Calm amber wake-up UX replaces red error flash
    await expect(page.getByTestId("roadmap-waking-card")).toBeVisible();
    await expect(page.getByTestId("roadmap-waking-card")).toContainText(
      "Waking up live server..."
    );
    await expect(page.getByTestId("backend-status-waking")).toContainText(
      "Waking up live server..."
    );
    await expect(page.getByText("Unable to Load Roadmap Graph")).toHaveCount(0);

    // Recovers automatically on next retry
    await expect(
      page.getByTestId("roadmap-node-role_data_analyst")
    ).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("roadmap-waking-card")).toHaveCount(0);
  });
});
