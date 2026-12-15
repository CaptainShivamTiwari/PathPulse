"use client";

import { useEffect } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Calendar,
  Clock,
  ExternalLink,
  FolderGit2,
  IndianRupee,
  MapPin,
  X,
} from "lucide-react";
import { DemandForecastChart } from "@/components/DemandForecastChart";
import { FlagOutdatedForm } from "@/components/FlagOutdatedForm";
import { MomentumBadge } from "@/components/MomentumBadge";
import type {
  NodeDetailResponse,
  NodeForecastResponse,
  RoadmapNodeItem,
} from "@/types/api";

export interface NodeInspectorDrawerProps {
  selectedRoadmapNode: RoadmapNodeItem;
  detail: NodeDetailResponse | null;
  detailLoading: boolean;
  detailError: string | null;
  forecast: NodeForecastResponse | null;
  forecastLoading: boolean;
  forecastError: string | null;
  isModalOpen: boolean;
  onClose: () => void;
  onRetryDetail: () => void;
  onRetryForecast: () => void;
  onInspectMomentum: (nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
}

const INR_FORMATTER = new Intl.NumberFormat("en-IN");

function formatInr(amount: number): string {
  return `₹${INR_FORMATTER.format(amount)}`;
}

function formatLpa(amount: number): string {
  if (amount < 100000) {
    return formatInr(amount);
  }
  const lpa = amount / 100000;
  return `₹${lpa.toFixed(1)} LPA`;
}

function formatDuration(months: number): string {
  if (months < 12) {
    return `${months} ${months === 1 ? "mo" : "mos"}`;
  }
  const years = months / 12;
  const formattedYears = Number.isInteger(years)
    ? `${years}`
    : years.toFixed(1);
  return `${months} mos (${formattedYears} ${years === 1 ? "yr" : "yrs"})`;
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

export function NodeInspectorDrawer({
  selectedRoadmapNode,
  detail,
  detailLoading,
  detailError,
  forecast,
  forecastLoading,
  forecastError,
  isModalOpen,
  onClose,
  onRetryDetail,
  onRetryForecast,
  onInspectMomentum,
  onSelectNode,
}: NodeInspectorDrawerProps) {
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

  const metadataHubCities = readStringListMetadata(detail?.metadata, "hub_cities");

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
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-4 sm:p-5">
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
        </header>

        {/* Scrollable Intelligence Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
          {/* Summary */}
          <p className="text-sm leading-relaxed text-slate-700">
            {activeSummary}
          </p>

          {/* Clickable Market Momentum Badge */}
          {selectedRoadmapNode.momentum && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <span className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Market Momentum (Click for Glass-Box Math)
              </span>
              <MomentumBadge
                tier={selectedRoadmapNode.momentum.tier}
                score={selectedRoadmapNode.momentum.momentum_score}
                lowConfidenceWarning={
                  selectedRoadmapNode.momentum.low_confidence_warning
                }
                onClick={() => onInspectMomentum(selectedRoadmapNode.node_id)}
                ariaLabel={`Open Glass-Box Market Momentum breakdown for ${activeTitle}`}
              />
            </div>
          )}

          {/* Demand Trend & 3-Year Forecast Chart */}
          <DemandForecastChart
            forecast={forecast}
            loading={forecastLoading}
            error={forecastError}
            onRetry={onRetryForecast}
          />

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
                className="mt-2 inline-flex min-h-[36px] cursor-pointer items-center rounded-lg border border-amber-300 bg-white px-2.5 font-semibold text-amber-900 hover:bg-amber-100"
              >
                Retry Details
              </button>
            </div>
          )}

          {!detailLoading && !detailError && detail && (
            <>
              {/* INR ROI & Salary Profile Cards */}
              {detail.roi_profiles.length > 0 && (
                <section
                  aria-labelledby="roi-profiles-heading"
                  data-testid="roi-profiles-section"
                  className="space-y-2.5"
                >
                  <h3
                    id="roi-profiles-heading"
                    className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
                  >
                    <IndianRupee
                      className="h-3.5 w-3.5 text-emerald-700"
                      aria-hidden="true"
                    />
                    <span>INR Tuition &amp; Entry Salary Profiles</span>
                  </h3>

                  <div className="space-y-2.5">
                    {detail.roi_profiles.map((profile) => (
                      <article
                        key={profile.tier_key}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-[#0F172A]">
                            {profile.tier_label}
                          </h4>
                          <div className="flex items-center gap-1.5">
                            {profile.is_mock && (
                              <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
                                DEMO
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700">
                              <Clock
                                className="h-3 w-3 text-slate-400"
                                aria-hidden="true"
                              />
                              <span>
                                {formatDuration(profile.duration_months)}
                              </span>
                            </span>
                          </div>
                        </div>

                        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Tuition / Upskilling Cost
                            </span>
                            <span className="mt-0.5 block font-mono text-xs font-bold text-[#0F172A]">
                              {formatInr(profile.tuition_min_inr)} –{" "}
                              {formatInr(profile.tuition_max_inr)}
                            </span>
                          </div>

                          <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Entry Median Salary
                            </span>
                            <span className="mt-0.5 block font-mono text-xs font-bold text-[#065F46]">
                              {formatLpa(profile.entry_salary_median_inr)}
                              <span className="ml-1 font-normal text-slate-500">
                                ({formatInr(profile.entry_salary_median_inr)})
                              </span>
                            </span>
                          </div>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700">
                          <span>
                            P25:{" "}
                            <strong>
                              {formatLpa(profile.entry_salary_p25_inr)}
                            </strong>
                          </span>
                          <span>
                            Median:{" "}
                            <strong>
                              {formatLpa(profile.entry_salary_median_inr)}
                            </strong>
                          </span>
                          <span>
                            P75:{" "}
                            <strong>
                              {formatLpa(profile.entry_salary_p75_inr)}
                            </strong>
                          </span>
                        </div>

                        {profile.hub_cities.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            <MapPin
                              className="h-3 w-3 shrink-0 text-slate-400"
                              aria-hidden="true"
                            />
                            {profile.hub_cities.map((city) => (
                              <span
                                key={city}
                                className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700"
                              >
                                {city}
                              </span>
                            ))}
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                </section>
              )}

              {/* Hub Cities Fallback from Node Metadata when no ROI profiles exist */}
              {detail.roi_profiles.length === 0 &&
                metadataHubCities.length > 0 && (
                  <section aria-labelledby="hub-cities-heading">
                    <h3
                      id="hub-cities-heading"
                      className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
                    >
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Indian Hub Cities</span>
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {metadataHubCities.map((city) => (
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

          {/* Flag Outdated Info Collapsible Form */}
          <FlagOutdatedForm
            key={selectedRoadmapNode.node_id}
            nodeId={selectedRoadmapNode.node_id}
            nodeTitle={activeTitle}
          />
        </div>
      </aside>
    </div>
  );
}
