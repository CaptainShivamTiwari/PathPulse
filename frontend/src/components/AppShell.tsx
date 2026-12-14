"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import {
  Compass,
  GitBranch,
  GraduationCap,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import type { AudienceMode, MomentumPreviewItem } from "@/types/api";
import { BackendStatus } from "@/components/BackendStatus";
import { MomentumBadge } from "@/components/MomentumBadge";

interface ModeDescriptor {
  label: string;
  shortLabel: string;
  headline: string;
  description: string;
  flowStages: readonly string[];
}

const MODE_CONTENT: Record<AudienceMode, ModeDescriptor> = {
  student: {
    label: "Student Pathways",
    shortLabel: "Student",
    headline: "Class 10/12 PCM -> Exams -> Degrees -> Specializations",
    description:
      "Explore verified Indian STEM degree routes (B.Tech/B.E., B.Sc CS/DS, BCA, Polytechnic), entrance exams (JEE, GATE, CUET, State CETs), fee tiers, and ROI payback timelines.",
    flowStages: [
      "Class 12 PCM Foundation",
      "Entrance Exams (JEE / CUET / CET)",
      "Core STEM Degrees",
      "Specializations & ROI",
    ],
  },
  graduate: {
    label: "Graduate Job Roles",
    shortLabel: "Graduate",
    headline: "Role Trees -> Core Skills -> Tools -> Portfolio Projects",
    description:
      "Inspect 15–20 STEM & Tech roles with deterministic Market Momentum tiers, Ridge 3-year demand forecasts, Skill-Gap bridge overlays, and starter portfolio projects.",
    flowStages: [
      "Target Role (e.g., Data Analyst)",
      "Core Technical Skills",
      "Production Tooling",
      "Verified Starter Projects",
    ],
  },
};

const BADGE_PREVIEWS: readonly MomentumPreviewItem[] = [
  {
    tier: "green",
    sampleTitle: "Data Analyst (Sample Preview)",
    sampleScore: 76.4,
    summary:
      "Strong hiring growth velocity, balanced entry competition, and resilient analytical tooling demand.",
  },
  {
    tier: "orange",
    sampleTitle: "Frontend Engineer (Sample Preview)",
    sampleScore: 54.8,
    summary:
      "High applicant saturation at entry level; viable with strong TypeScript, testing, and portfolio proof.",
  },
  {
    tier: "red",
    sampleTitle: "Manual QA / Routine Support (Sample Preview)",
    sampleScore: 32.5,
    summary:
      "Contracting entry-level demand from automation shifts; adjacent upskilling paths recommended.",
    pivotSuggestions: ["QA Automation Engineer", "Data Analyst"],
  },
];

export function AppShell() {
  const [mode, setMode] = useState<AudienceMode>("student");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [advisorOpen, setAdvisorOpen] = useState<boolean>(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const advisorTriggerRef = useRef<HTMLButtonElement | null>(null);
  const studentTabRef = useRef<HTMLButtonElement | null>(null);
  const graduateTabRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const handleGlobalKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (event.key === "Escape" && advisorOpen) {
        event.preventDefault();
        setAdvisorOpen(false);
        advisorTriggerRef.current?.focus();
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [advisorOpen]);

  const handleModeKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    current: AudienceMode
  ) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const next: AudienceMode = current === "student" ? "graduate" : "student";
      setMode(next);
      if (next === "student") {
        studentTabRef.current?.focus();
      } else {
        graduateTabRef.current?.focus();
      }
    }
  };

  const activeContent = MODE_CONTENT[mode];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Top Application Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand Logo */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F172A] text-white shadow-sm">
              <svg
                viewBox="0 0 32 32"
                className="h-6 w-6"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M4 17H9L12.5 9L17 23L20.5 14L23 17H28"
                  stroke="#38BDF8"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="28" cy="17" r="2.2" fill="#10B981" />
              </svg>
            </div>
            <div>
              <span className="block text-lg font-bold tracking-tight text-[#0F172A]">
                PathPulse
              </span>
              <span className="hidden text-xs font-medium text-slate-500 sm:block">
                Career Intelligence Platform
              </span>
            </div>
          </div>

          {/* Accessible Audience Mode Toggle */}
          <div
            role="tablist"
            aria-label="Audience mode"
            className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1"
          >
            <button
              ref={studentTabRef}
              type="button"
              role="tab"
              id="tab-student"
              aria-selected={mode === "student"}
              aria-controls="workspace-panel"
              tabIndex={mode === "student" ? 0 : -1}
              onClick={() => setMode("student")}
              onKeyDown={(e) => handleModeKeyDown(e, "student")}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                mode === "student"
                  ? "bg-[#0F172A] text-white shadow-sm"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              <GraduationCap className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">{MODE_CONTENT.student.shortLabel}</span>
              <span className="hidden sm:inline">{MODE_CONTENT.student.label}</span>
            </button>

            <button
              ref={graduateTabRef}
              type="button"
              role="tab"
              id="tab-graduate"
              aria-selected={mode === "graduate"}
              aria-controls="workspace-panel"
              tabIndex={mode === "graduate" ? 0 : -1}
              onClick={() => setMode("graduate")}
              onKeyDown={(e) => handleModeKeyDown(e, "graduate")}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                mode === "graduate"
                  ? "bg-[#0F172A] text-white shadow-sm"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              <GitBranch className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">{MODE_CONTENT.graduate.shortLabel}</span>
              <span className="hidden sm:inline">{MODE_CONTENT.graduate.label}</span>
            </button>
          </div>

          {/* Search Bar & AI Advisor Placeholder + Live Backend Status */}
          <div className="flex w-full flex-wrap items-center justify-between gap-2 lg:w-auto lg:justify-end">
            <div className="relative flex-1 sm:w-64 lg:flex-initial">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setSearchQuery("");
                    searchInputRef.current?.blur();
                  }
                }}
                aria-label="Global search across courses, exams, roles, and skills"
                placeholder="Search paths, exams, roles..."
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pl-9 pr-16 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-500">
                Ctrl+K
              </kbd>
            </div>

            <button
              ref={advisorTriggerRef}
              type="button"
              aria-expanded={advisorOpen}
              aria-controls="ai-advisor-placeholder"
              onClick={() => setAdvisorOpen((prev) => !prev)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-900 bg-[#0F172A] px-3.5 text-sm font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <Sparkles className="h-4 w-4 text-sky-300" aria-hidden="true" />
              <span>AI Advisor</span>
            </button>

            <BackendStatus />
          </div>
        </div>

        {/* Search Input Placeholder Feedback */}
        {searchQuery.trim().length > 0 && (
          <div className="border-t border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-700 sm:px-6">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-2">
              <span>
                Search query <strong className="font-semibold">&ldquo;{searchQuery}&rdquo;</strong>{" "}
                — Global fuzzy search (<code>GET /api/v1/search</code>) will connect in Phase 3 (T-17).
              </span>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="font-semibold text-slate-900 underline underline-offset-2"
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </header>

      {/* AI Advisor Placeholder Banner */}
      {advisorOpen && (
        <section
          id="ai-advisor-placeholder"
          aria-label="AI Advisor placeholder"
          className="border-b border-sky-200 bg-sky-50 px-4 py-3 text-sm text-slate-800 sm:px-6"
        >
          <div className="mx-auto flex max-w-7xl items-start justify-between gap-4">
            <div className="flex items-start gap-2.5">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
              <div>
                <p className="font-semibold text-slate-900">
                  AI Career Advisor Drawer Placeholder (Phase 2 — T-14)
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Citation-locked RAG Q&amp;A backed by PostgreSQL + <code>pgvector</code> will
                  open here with strict record citations and refusal rules. Press{" "}
                  <kbd className="rounded border border-sky-300 bg-white px-1 font-mono text-[11px]">
                    Escape
                  </kbd>{" "}
                  to dismiss.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setAdvisorOpen(false);
                advisorTriggerRef.current?.focus();
              }}
              aria-label="Close AI Advisor placeholder"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-600 hover:bg-sky-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {/* Main Workspace Placeholder */}
      <main
        id="workspace-panel"
        role="tabpanel"
        aria-labelledby={mode === "student" ? "tab-student" : "tab-graduate"}
        className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6"
      >
        {/* Active Mode Summary & Roadmap Workspace Shell */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
                <Compass className="h-3.5 w-3.5 text-slate-700" aria-hidden="true" />
                <span>Active Workspace: {activeContent.label}</span>
              </div>
              <h1 className="mt-3 text-xl font-bold tracking-tight text-[#0F172A] sm:text-2xl">
                {activeContent.label}
              </h1>
              <p className="mt-1 font-mono text-xs font-medium text-slate-600">
                {activeContent.headline}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {activeContent.description}
              </p>
            </div>

            <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600">
              Shell Scaffold (T-03) • Interactive React Flow in T-09
            </span>
          </div>

          {/* Interactive Canvas Placeholder */}
          <div
            className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50/80 p-5"
            style={{
              backgroundImage:
                "radial-gradient(circle, #CBD5E1 1px, transparent 1px)",
              backgroundSize: "20px 20px",
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {activeContent.flowStages.map((stage, index) => (
                <div
                  key={stage}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Stage {index + 1}
                  </span>
                  <p className="mt-1 text-sm font-semibold text-slate-900">{stage}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* WCAG AA Market Momentum Badges Preview */}
        <section
          aria-labelledby="momentum-preview-heading"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="momentum-preview-heading"
                className="text-base font-bold text-[#0F172A]"
              >
                Market Momentum Badges — WCAG AA Accessibility Preview
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Static UI design-system preview verifying color contrast, Lucide semantic icons,
                text labels, and non-fatalistic pivot chips prior to ETL scoring integration.
              </p>
            </div>
            <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600">
              3 Deterministic Tiers
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            {BADGE_PREVIEWS.map((item) => (
              <article
                key={item.tier}
                className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4"
              >
                <div className="space-y-3">
                  <MomentumBadge
                    tier={item.tier}
                    score={item.sampleScore}
                    showHexHint
                  />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      {item.sampleTitle}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      {item.summary}
                    </p>
                  </div>
                </div>

                {item.pivotSuggestions && item.pivotSuggestions.length > 0 && (
                  <div className="border-t border-slate-200 pt-2.5">
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Recommended Adjacent Pivots
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {item.pivotSuggestions.map((pivot) => (
                        <span
                          key={pivot}
                          className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-800"
                        >
                          {pivot}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
