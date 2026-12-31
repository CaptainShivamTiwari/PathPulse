import type { Metadata, Viewport } from "next";
import "./globals.css";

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

function resolveApiOrigin(): string | null {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  const candidate =
    configured && configured.length > 0 ? configured : "http://127.0.0.1:8000";
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

const SITE_URL = resolveSiteUrl();
const API_ORIGIN = resolveApiOrigin();

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "PathPulse — Career Intelligence",
  description:
    "Data-first STEM career roadmaps, market momentum scores, and citation-locked AI guidance.",
  applicationName: "PathPulse",
  manifest: "/manifest.json",
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: "PathPulse",
    title: "PathPulse — Career Intelligence",
    description:
      "Data-first Indian STEM career roadmaps, explainable Market Momentum scores, 95% CI demand forecasts, ROI calculator, and citation-locked AI guidance.",
    locale: "en_IN",
    images: [
      {
        url: "/icons/icon-512x512.png",
        width: 512,
        height: 512,
        alt: "PathPulse Career Intelligence logo",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: "PathPulse — Career Intelligence",
    description:
      "Data-first STEM career roadmaps, market momentum scores, and citation-locked AI guidance.",
    images: ["/icons/icon-512x512.png"],
  },
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "PathPulse",
  },
};

export const viewport: Viewport = {
  themeColor: "#0F172A",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="h-full antialiased">
      <head>
        {API_ORIGIN && (
          <link rel="preconnect" href={API_ORIGIN} crossOrigin="anonymous" />
        )}
      </head>
      <body className="min-h-full bg-[#F8FAFC] text-[#0F172A]">{children}</body>
    </html>
  );
}
