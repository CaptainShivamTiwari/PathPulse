import { expect, test } from "@playwright/test";
import { mockPathPulseApi } from "./fixtures/verticalSliceFixtures";

interface WebManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

interface WebManifest {
  name: string;
  short_name: string;
  description: string;
  start_url: string;
  display: string;
  theme_color: string;
  background_color: string;
  icons: WebManifestIcon[];
}

test.describe("PWA Installability & Offline Shell Audit", () => {
  test("serves valid manifest, icons, registers /sw.js without console errors, and displays offline notice when disconnected", async ({
    context,
    page,
    request,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await mockPathPulseApi(page);
    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: "Graduate Job Roles" })
    ).toBeVisible();
    await expect(page.getByText(/API Online.*DB Connected/i)).toBeVisible();

    // 1. Verify HTML manifest & PWA metadata links
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      "href",
      "/manifest.json"
    );
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      "content",
      "#0F172A"
    );

    // 2. Verify manifest.json structure and all icon assets resolve 200 OK
    const manifestResponse = await request.get("/manifest.json");
    expect(manifestResponse.status()).toBe(200);
    const manifest = (await manifestResponse.json()) as WebManifest;
    expect(manifest.short_name).toBe("PathPulse");
    expect(manifest.start_url).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.theme_color).toBe("#0F172A");

    const requiredSizes = new Set(manifest.icons.map((icon) => icon.sizes));
    expect(requiredSizes.has("192x192")).toBe(true);
    expect(requiredSizes.has("512x512")).toBe(true);
    expect(
      manifest.icons.some(
        (icon) => icon.sizes === "512x512" && icon.purpose === "maskable"
      )
    ).toBe(true);

    for (const icon of manifest.icons) {
      const iconRes = await request.get(icon.src);
      expect(iconRes.status(), `Expected 200 for ${icon.src}`).toBe(200);
      const body = await iconRes.body();
      expect(body.byteLength).toBeGreaterThan(0);
    }

    // 3. Verify static-shell Service Worker registers cleanly without interfering with APIs
    const swUrl = await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) {
        return null;
      }
      const registration = await navigator.serviceWorker.ready;
      return registration.active?.scriptURL ?? null;
    });
    expect(swUrl).toBeTruthy();
    expect(swUrl).toMatch(/\/sw\.js$/);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);

    // 4. Verify offline banner stays hidden online and renders verified notice when offline
    await expect(page.getByTestId("offline-banner")).toHaveCount(0);

    await context.setOffline(true);
    await expect(page.getByTestId("offline-banner")).toBeVisible();
    await expect(page.getByTestId("offline-banner")).toContainText(
      "Offline — showing last cached view (verified 2026-02-01)."
    );

    await context.setOffline(false);
    await expect(page.getByTestId("offline-banner")).toHaveCount(0);
  });
});
