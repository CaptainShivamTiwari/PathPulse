import { expect, test } from "@playwright/test";
import { mockPathPulseApi } from "./fixtures/verticalSliceFixtures";

test.describe("AI Career Advisor Drawer & Global Search Polish (P2-02)", () => {
  test("keeps search input clear of Ctrl+K badge on laptop widths and prevents horizontal overflow on mobile", async ({
    page,
  }) => {
    await mockPathPulseApi(page);

    for (const viewport of [
      { width: 1280, height: 720 },
      { width: 1024, height: 768 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/");
      await expect(
        page.getByRole("heading", { name: "Graduate Job Roles" })
      ).toBeVisible();

      const searchInput = page.getByTestId("global-search-input");
      const kbdBadge = page.locator("kbd", { hasText: "Ctrl+K" });
      await expect(searchInput).toBeVisible();
      await expect(kbdBadge).toBeVisible();

      const metrics = await searchInput.evaluate((el) => {
        const style = window.getComputedStyle(el);
        return {
          width: el.getBoundingClientRect().width,
          paddingRight: Number.parseFloat(style.paddingRight),
        };
      });
      const kbdBox = await kbdBadge.boundingBox();
      expect(kbdBox).not.toBeNull();
      expect(metrics.width).toBeGreaterThanOrEqual(240);
      expect(metrics.paddingRight).toBeGreaterThanOrEqual(
        (kbdBox?.width ?? 0) + 16
      );
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Graduate Job Roles" })
    ).toBeVisible();

    const hasHorizontalOverflow = await page.evaluate(() => {
      return (
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth
      );
    });
    expect(hasHorizontalOverflow).toBe(false);
  });

  test("handles starter prompts (node_id: null), scoped node queries, citations, cross-mode jump, refusal, 429 countdown, 503 error, jump error, and Escape focus restore", async ({
    page,
  }) => {
    const apiRecorder = await mockPathPulseApi(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");

    // Select Data Analyst first so NodeInspectorDrawer is open behind the advisor
    const dataAnalystNode = page.getByTestId("roadmap-node-role_data_analyst");
    await dataAnalystNode
      .getByRole("button", { name: /Data Analyst/i })
      .first()
      .click();
    const inspectorDrawer = page.getByTestId("node-inspector-drawer");
    await expect(inspectorDrawer).toBeVisible();

    // Open AI Career Advisor Drawer
    const advisorTrigger = page.getByTestId("advisor-trigger-button");
    await advisorTrigger.click();

    const advisorDrawer = page.getByTestId("ai-advisor-drawer");
    await expect(advisorDrawer).toBeVisible();
    const questionInput = advisorDrawer.getByTestId("advisor-question-input");
    await expect(questionInput).toBeFocused();

    // Guardrail #2: Ctrl+K must NOT steal focus behind the open Advisor modal
    await page.keyboard.press("Control+k");
    await expect(questionInput).toBeFocused();

    // Guardrail #1: Starter prompt chip sends node_id: null even when Data Analyst is selected
    await advisorDrawer
      .getByTestId("advisor-starter-data-analyst-overview")
      .click();
    await expect(advisorDrawer.getByTestId("advisor-answer-card")).toBeVisible();
    await expect(advisorDrawer.getByTestId("advisor-answer-card")).toContainText(
      "INR 5.5 LPA"
    );
    await expect(advisorDrawer.getByTestId("advisor-cache-badge")).toContainText(
      "Fresh"
    );

    const citationItem = advisorDrawer.getByTestId(
      "advisor-citation-chunk_role_data_analyst_01"
    );
    await expect(citationItem).toBeVisible();
    await expect(citationItem).toContainText("Verified: 2026-02-01");
    await expect(
      citationItem.getByRole("link", { name: /Source/i })
    ).toHaveAttribute("href", "https://www.ncs.gov.in/");

    expect(apiRecorder.advisorQueries[0]).toEqual({
      question:
        "What are the core skills and entry-level salary range for a Data Analyst in India?",
      node_id: null,
    });

    // Explicit manual query with "Ask about Data Analyst" toggle ON passes node_id
    await questionInput.fill("Summarize Data Analyst market momentum");
    await advisorDrawer.getByTestId("advisor-submit-button").click();
    await expect.poll(() => apiRecorder.advisorQueries.length).toBe(2);
    expect(apiRecorder.advisorQueries[1]).toEqual({
      question: "Summarize Data Analyst market momentum",
      node_id: "role_data_analyst",
    });

    // Unverified question renders calm refusal card
    await questionInput.fill("What is the 2026 IIT Bombay cutoff?");
    await advisorDrawer.getByTestId("advisor-submit-button").click();
    const refusedCard = advisorDrawer.getByTestId("advisor-refused-card").last();
    await expect(refusedCard).toBeVisible();
    await expect(refusedCard).toContainText("Verified source not found");

    // Failed cross-mode jump shows inline error without closing AdvisorDrawer
    await questionInput.fill("Tell me about broken-node details");
    await advisorDrawer.getByTestId("advisor-submit-button").click();
    await advisorDrawer.getByTestId("advisor-jump-missing_node_id").last().click();
    await expect(advisorDrawer.getByTestId("advisor-jump-error")).toBeVisible();
    await expect(advisorDrawer).toBeVisible();

    // Cross-mode citation jump switches to Student mode & opens JEE Main
    await advisorDrawer.getByTestId("advisor-starter-jee-vs-cuet").click();
    await expect(advisorDrawer.getByTestId("advisor-cache-badge").last()).toContainText(
      "Cached"
    );
    await advisorDrawer.getByTestId("advisor-jump-exam_jee_main").last().click();
    await expect(page.getByRole("tab", { name: /Student/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await expect(
      inspectorDrawer.getByRole("heading", { name: "JEE Main" })
    ).toBeVisible();

    // Escape closes ONLY AdvisorDrawer and restores focus to trigger button
    await page.keyboard.press("Escape");
    await expect(advisorDrawer).toBeHidden();
    await expect(inspectorDrawer).toBeVisible();
    await expect(advisorTrigger).toBeFocused();

    // HTTP 503 displays friendly error + retry button
    await advisorTrigger.click();
    await questionInput.fill("Trigger service-down error");
    await advisorDrawer.getByTestId("advisor-submit-button").click();
    const errorAlert = advisorDrawer.getByTestId("advisor-error-alert");
    await expect(errorAlert).toBeVisible();
    await expect(errorAlert).toContainText("Advisor temporarily unavailable");
    await expect(
      advisorDrawer.getByTestId("advisor-retry-button")
    ).toBeVisible();

    // HTTP 429 displays Retry-After countdown and disables submit button
    await questionInput.fill("Trigger rate-limit response");
    await advisorDrawer.getByTestId("advisor-submit-button").click();
    const rateLimitAlert = advisorDrawer.getByTestId(
      "advisor-rate-limit-alert"
    );
    await expect(rateLimitAlert).toBeVisible();
    await expect(
      advisorDrawer.getByTestId("advisor-retry-countdown")
    ).toContainText("Retry available in");
    await expect(
      advisorDrawer.getByTestId("advisor-submit-button")
    ).toBeDisabled();
  });
});
