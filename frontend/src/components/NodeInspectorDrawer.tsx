"use client";

import { useEffect, useRef } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRightLeft,
  Bookmark,
  BookmarkCheck,
  Calculator,
  Calendar,
  ExternalLink,
  FolderGit2,
  LayoutList,
  LineChart,
  Link2,
  MapPin,
  Printer,
  X,
} from "lucide-react";
import { DemandForecastChart } from "@/components/DemandForecastChart";
import { FlagOutdatedForm } from "@/components/FlagOutdatedForm";
import { MomentumBadge } from "@/components/MomentumBadge";
import type { RoiPrintSnapshot } from "@/components/PrintCareerPlan";
import { RoiCalculatorTab } from "@/components/RoiCalculatorTab";
import { StudyPlanSection } from "@/components/StudyPlanSection";
import type { StudyPlanResult } from "@/lib/studyPlan";
import type {
  NodeDetailResponse,
  NodeForecastResponse,
  RoadmapNodeItem,
} from "@/types/api";

export type DrawerTab = "overview" | "forecast" | "roi";

const DRAWER_TABS: readonly {
  id: DrawerTab;
  label: string;
}[] = [
  { id: "overview", label: "Overview" },
  { id: "forecast", label: "Forecast" },
  { id: "roi", label: "ROI" },
];

export interface NodeInspectorDrawerProps {
  selectedRoadmapNode: RoadmapNodeItem;
  detail: NodeDetailResponse | null;
  detailLoading: boolean;
  detailError: string | null;
  forecast: NodeForecastResponse | null;
  forecastLoading: boolean;
  forecastError: string | null;
  isModalOpen: boolean;
  activeTab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  canCompare?: boolean;
  onOpenCompare?: () => void;
  isBookmarked?: boolean;
  onToggleBookmark?: () => void;
  onCopyShareLink?: () => void;
  onPrintSummary?: () => void;
  onClose: () => void;
  onRetryDetail: () => void;
  onRetryForecast: () => void;
  onInspectMomentum: (nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
  onRoiResultMockChange?: (hasMockData: boolean) => void;
  onRoiSnapshotChange?: (snapshot: RoiPrintSnapshot) => void;
  studyPlan?: StudyPlanResult | null;
  completedStudyKeys?: ReadonlySet<string>;
  onToggleStudyStep?: (progressKey: string) => void;
  onResetStudyPlan?: () => void;
  focusStudyPlanNonce?: number;
}

function readStringListMetadata(
  metadata: Record<string, unknown> | undefined,
  key: string
): string[] {
  if (!metadata) {
    return [];
  }
  const value = metadata[key];
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

function collectOverviewHubCities(detail: NodeDetailResponse | null): string[] {
  if (!detail) {
    return [];
  }
  const metadataCities = readStringListMetadata(detail.metadata, "hub_cities");
  if (metadataCities.length > 0) {
    return metadataCities;
  }
  const profileCities = new Set<string>();
  for (const profile of detail.roi_profiles) {
    for (const city of profile.hub_cities) {
      profileCities.add(city);
    }
  }
  return Array.from(profileCities);
}

export function NodeInspectorDrawer({
  selectedRoadmapNode,
  detail,
  detailLoading,
  detailError,
  forecast,
  forecastLoading,
  forecastError,
  isModalOpen,
  activeTab,
  onTabChange,
  canCompare = false,
  onOpenCompare,
  isBookmarked = false,
  onToggleBookmark,
  onCopyShareLink,
  onPrintSummary,
  onClose,
  onRetryDetail,
  onRetryForecast,
  onInspectMomentum,
  onSelectNode,
  onRoiResultMockChange,
  onRoiSnapshotChange,
  studyPlan = null,
  completedStudyKeys,
  onToggleStudyStep,
  onResetStudyPlan,
  focusStudyPlanNonce = 0,
}: NodeInspectorDrawerProps) {
  const tabRefs = useRef<Record<DrawerTab, HTMLButtonElement | null>>({
    overview: null,
    forecast: null,
    roi: null,
  });
  const studyPlanAnchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (focusStudyPlanNonce <= 0 || activeTab !== "overview") {
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      studyPlanAnchorRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [activeTab, focusStudyPlanNonce]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isModalOpen) {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isModalOpen, onClose]);

  const handleTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentIndex: number
  ) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") {
      return;
    }
    event.preventDefault();
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const nextIndex =
      (currentIndex + delta + DRAWER_TABS.length) % DRAWER_TABS.length;
    const nextTab = DRAWER_TABS[nextIndex].id;
    onTabChange(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  const activeTitle = detail?.title ?? selectedRoadmapNode.title;
  const activeNodeType = detail?.node_type ?? selectedRoadmapNode.node_type;
  const activeSummary = detail?.summary ?? selectedRoadmapNode.summary;
  const activeLastVerified =
    detail?.last_verified ?? selectedRoadmapNode.last_verified;
  const activeCollectedAt =
    detail?.collected_at ?? selectedRoadmapNode.collected_at;
  const activeSourceUrl = detail?.source_url ?? selectedRoadmapNode.source_url;
  const hasProvisionalData = Boolean(
    selectedRoadmapNode.is_mock ||
      detail?.is_mock ||
      detail?.has_mock_data ||
      forecast?.has_mock_data
  );

  const overviewHubCities = collectOverviewHubCities(detail);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center lg:static lg:inset-auto lg:z-auto lg:block lg:w-[460px] lg:shrink-0">
      {/* Mobile / Tablet Backdrop */}
      <div
        aria-hidden="true"
        data-testid="drawer-backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs lg:hidden"
      />

      {/* Responsive Drawer Container */}
      <aside
        aria-label={`Node Intelligence Drawer for ${activeTitle}`}
        data-testid="node-inspector-drawer"
        className="relative z-10 flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl lg:sticky lg:top-[76px] lg:max-h-[calc(100vh-96px)] lg:rounded-2xl lg:shadow-sm"
      >
        {/* Mobile Sheet Drag Handle */}
        <div
          aria-hidden="true"
          className="mx-auto mt-2.5 h-1.5 w-12 rounded-full bg-slate-300 lg:hidden"
        />

        {/* Header & Provenance */}
        <header className="border-b border-slate-200 p-4 pb-3 sm:p-5 sm:pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                  {activeNodeType}
                </span>
                {hasProvisionalData && (
                  <span
                    data-testid="drawer-provisional-badge"
                    className="inline-flex items-center gap-1 rounded border border-[#D97706] bg-[#FFFBEB] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#92400E]"
                  >
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    <span>PROVISIONAL / DEMO DATA</span>
                  </span>
                )}
              </div>

              <h2 className="mt-2 text-lg font-bold leading-snug text-[#0F172A]">
                {activeTitle}
              </h2>

              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Verified: {activeLastVerified}</span>
                </span>
                <span>Collected: {activeCollectedAt}</span>
                <a
                  href={activeSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#0F172A] underline underline-offset-2 hover:text-sky-700"
                >
                  <span>Source</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close node intelligence drawer"
              data-testid="drawer-close-button"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          {(onToggleBookmark || onCopyShareLink || onPrintSummary) && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {onToggleBookmark && (
                <button
                  type="button"
                  data-testid="drawer-bookmark-button"
                  aria-pressed={isBookmarked}
                  onClick={onToggleBookmark}
                  className={`inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    isBookmarked
                      ? "border-sky-600 bg-sky-50 text-sky-950 hover:bg-sky-100"
                      : "border-slate-300 bg-white text-slate-800 hover:border-slate-900 hover:bg-slate-50"
                  }`}
                >
                  {isBookmarked ? (
                    <BookmarkCheck
                      className="h-3.5 w-3.5 shrink-0 text-sky-700"
                      aria-hidden="true"
                    />
                  ) : (
                    <Bookmark
                      className="h-3.5 w-3.5 shrink-0 text-slate-600"
                      aria-hidden="true"
                    />
                  )}
                  <span>{isBookmarked ? "Bookmarked" : "Bookmark"}</span>
                </button>
              )}

              {onCopyShareLink && (
                <button
                  type="button"
                  data-testid="drawer-copy-link-button"
                  onClick={onCopyShareLink}
                  aria-label="Copy shareable link to this node"
                  className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 transition hover:border-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Copy Link</span>
                </button>
              )}

              {onPrintSummary && (
                <button
                  type="button"
                  data-testid="drawer-print-button"
                  onClick={onPrintSummary}
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 transition hover:border-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  <Printer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Export / Print Summary</span>
                </button>
              )}
            </div>
          )}

          {canCompare && onOpenCompare && (
            <div className="mt-2.5">
              <button
                type="button"
                data-testid="compare-with-button"
                onClick={onOpenCompare}
                className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-xs font-semibold text-[#0F172A] transition hover:border-slate-900 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 text-sky-700" aria-hidden="true" />
                <span>Compare with...</span>
              </button>
            </div>
          )}

          {/* Drawer Section Tabs: [Overview] [Forecast] [ROI] */}
          <div
            role="tablist"
            aria-label="Node inspector sections"
            className="mt-3 grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1"
          >
            {DRAWER_TABS.map((tab, index) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`drawer-tab-${tab.id}`}
                  data-testid={`drawer-tab-${tab.id}`}
                  aria-selected={selected}
                  aria-controls={`drawer-panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => onTabChange(tab.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    selected
                      ? "bg-[#0F172A] text-white shadow-xs"
                      : "text-slate-700 hover:text-slate-900"
                  }`}
                >
                  {tab.id === "overview" && (
                    <LayoutList className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {tab.id === "forecast" && (
                    <LineChart className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {tab.id === "roi" && (
                    <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </header>

        {/* Scrollable Intelligence Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
          {activeTab === "overview" && (
            <div
              role="tabpanel"
              id="drawer-panel-overview"
              aria-labelledby="drawer-tab-overview"
              className="space-y-5"
            >
              {/* Summary */}
              <p className="text-sm leading-relaxed text-slate-700">
                {activeSummary}
              </p>

              {/* Clickable Hiring & Growth Score Badge */}
              {selectedRoadmapNode.momentum && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <span className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Hiring &amp; Growth Score (Click for how this score works)
                  </span>
                  <MomentumBadge
                    tier={selectedRoadmapNode.momentum.tier}
                    score={selectedRoadmapNode.momentum.momentum_score}
                    lowConfidenceWarning={
                      selectedRoadmapNode.momentum.low_confidence_warning
                    }
                    onClick={() =>
                      onInspectMomentum(selectedRoadmapNode.node_id)
                    }
                    ariaLabel={`Open Hiring & Growth Score breakdown for ${activeTitle}`}
                  />
                </div>
              )}

              {/* Detail Enrichment Loading / Error */}
              {detailLoading && (
                <div className="space-y-3" aria-busy="true">
                  <div className="h-4 w-36 animate-pulse rounded bg-slate-200" />
                  <div className="h-24 w-full animate-pulse rounded-xl bg-slate-100" />
                  <div className="h-20 w-full animate-pulse rounded-xl bg-slate-100" />
                </div>
              )}

              {!detailLoading && detailError && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                  <p className="font-semibold">
                    Unable to fetch full ROI &amp; project metadata
                  </p>
                  <p className="mt-0.5">{detailError}</p>
                  <button
                    type="button"
                    onClick={onRetryDetail}
                    className="mt-2 inline-flex min-h-[44px] cursor-pointer items-center rounded-lg border border-amber-300 bg-white px-3 font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    Retry Details
                  </button>
                </div>
              )}

              {!detailLoading && !detailError && detail && (
                <>
                  {/* Hub Cities */}
                  {overviewHubCities.length > 0 && (
                    <section aria-labelledby="hub-cities-heading">
                      <h3
                        id="hub-cities-heading"
                        className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
                      >
                        <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Indian Hub Cities</span>
                      </h3>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {overviewHubCities.map((city) => (
                          <span
                            key={city}
                            className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700"
                          >
                            {city}
                          </span>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Starter Projects */}
                  {detail.starter_projects.length > 0 && (
                    <section
                      aria-labelledby="starter-projects-heading"
                      data-testid="starter-projects-section"
                    >
                      <h3
                        id="starter-projects-heading"
                        className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
                      >
                        <FolderGit2
                          className="h-3.5 w-3.5 text-indigo-700"
                          aria-hidden="true"
                        />
                        <span>Starter Portfolio Projects</span>
                      </h3>
                      <ul className="mt-2 space-y-2">
                        {detail.starter_projects.map((proj) => (
                          <li
                            key={proj.node_id ?? proj.title}
                            className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-semibold text-[#0F172A]">
                                {proj.title}
                              </span>
                              {proj.source_url && (
                                <a
                                  href={proj.source_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex shrink-0 items-center gap-1 font-semibold text-sky-800 underline underline-offset-2 hover:text-sky-950"
                                >
                                  <span>Brief</span>
                                  <ExternalLink
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                </a>
                              )}
                            </div>
                            {proj.summary && (
                              <p className="mt-1 leading-relaxed text-slate-600">
                                {proj.summary}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {/* Recommended Adjacent Pivots */}
                  {detail.pivot_suggestions.length > 0 && (
                    <section
                      aria-labelledby="adjacent-pivots-heading"
                      data-testid="adjacent-pivots-section"
                    >
                      <h3
                        id="adjacent-pivots-heading"
                        className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
                      >
                        <ArrowRightLeft
                          className="h-3.5 w-3.5 text-slate-600"
                          aria-hidden="true"
                        />
                        <span>Recommended Adjacent Pivots</span>
                      </h3>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {detail.pivot_suggestions.map((pivot) => (
                          <button
                            key={pivot.node_id}
                            type="button"
                            onClick={() => onSelectNode(pivot.node_id)}
                            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-900 transition hover:border-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                          >
                            <span>{pivot.title}</span>
                            {pivot.momentum_score !== null && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                                {pivot.momentum_score.toFixed(1)}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}

              {/* Deterministic Week-by-Week Action Plan */}
              {studyPlan &&
                studyPlan.steps.length > 0 &&
                completedStudyKeys &&
                onToggleStudyStep &&
                onResetStudyPlan && (
                  <div ref={studyPlanAnchorRef}>
                    <StudyPlanSection
                      plan={studyPlan}
                      completedKeys={completedStudyKeys}
                      onToggleStep={onToggleStudyStep}
                      onResetPlan={onResetStudyPlan}
                    />
                  </div>
                )}

              {/* Flag Outdated Info Collapsible Form */}
              <FlagOutdatedForm
                key={selectedRoadmapNode.node_id}
                nodeId={selectedRoadmapNode.node_id}
                nodeTitle={activeTitle}
              />
            </div>
          )}

          {activeTab === "forecast" && (
            <div
              role="tabpanel"
              id="drawer-panel-forecast"
              aria-labelledby="drawer-tab-forecast"
            >
              <DemandForecastChart
                forecast={forecast}
                loading={forecastLoading}
                error={forecastError}
                onRetry={onRetryForecast}
              />
            </div>
          )}

          {activeTab === "roi" && (
            <div
              role="tabpanel"
              id="drawer-panel-roi"
              aria-labelledby="drawer-tab-roi"
            >
              <RoiCalculatorTab
                key={selectedRoadmapNode.node_id}
                nodeId={selectedRoadmapNode.node_id}
                nodeTitle={activeTitle}
                roiProfiles={detail?.roi_profiles ?? []}
                detailLoading={detailLoading}
                detailError={detailError}
                onRetryDetail={onRetryDetail}
                onRoiResultMockChange={onRoiResultMockChange}
                onRoiSnapshotChange={onRoiSnapshotChange}
              />
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
