import type { MetadataRoute } from "next";

const DEFAULT_SITE_URL = "https://path-pulse-eight.vercel.app";

function resolveSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const candidate =
    configured && configured.length > 0 ? configured : DEFAULT_SITE_URL;
  try {
    return new URL(candidate).origin;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = resolveSiteUrl();
  return [
    {
      url: `${siteUrl}/`,
      lastModified: "2026-12-31",
      changeFrequency: "monthly",
      priority: 1,
    },
    {
      url: `${siteUrl}/methodology`,
      lastModified: "2026-12-31",
      changeFrequency: "monthly",
      priority: 0.8,
    },
  ];
}
