"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Calculator,
  CheckCircle2,
  LineChart,
  Loader2,
  Pin,
  TrendingUp,
  X,
} from "lucide-react";
import { MomentumBadge } from "@/components/MomentumBadge";
import { calculateNodeRoi } from "@/lib/api";
import { buildComparisonPairKey } from "@/lib/savedComparisons";
import type {
  AudienceMode,
  NodeDetailResponse,
  NodeForecastResponse,
  RoadmapEdgeItem,
  RoadmapNodeItem,
  RoiCalculateResponse,
  RoiProfileItem,
  RoiTierKey,
} from "@/types/api";

const DEFAULT_MONTHLY_LIVING_COST_INR = 8000;
const DEFAULT_SAVINGS_RATE_PCT = 30;
const ROI_TIER_ORDER: readonly RoiTierKey[] = ["govt", "private", "self_paced"];
const ROI_TIER_LABELS: Record<RoiTierKey, string> = {
  govt: "Govt College",
  private: "Private College",
  self_paced: "Self-Paced / MOOC",
};

const INR_FORMATTER = new Intl.NumberFormat("en-IN");

export interface CompareModalProps {
  isOpen: boolean;
  mode: AudienceMode;
  primaryNode: RoadmapNodeItem;
  initialSecondaryNodeId?: string | null;
  allNodes: readonly RoadmapNodeItem[];
  allEdges: readonly RoadmapEdgeItem[];
  comparableNodes: readonly RoadmapNodeItem[];
  nodeDetailsById: Record<string, NodeDetailResponse>;
  forecastsById: Record<string, NodeForecastResponse | null>;
  detailErrorsById: Record<string, string>;
  forecastErrorsById: Record<string, string>;
  pinnedPairKeys?: ReadonlySet<string>;
  onTogglePinComparison?: (
    nodeA: RoadmapNodeItem,
    nodeB: RoadmapNodeItem
  ) => void;
  onEnsureNodeData: (nodeId: string) => void;
  onCompareMockChange: (hasMock: boolean) => void;
  onClose: () => void;
}

interface NodeRoiResultsState {
  results: Partial<Record<RoiTierKey, RoiCalculateResponse>>;
  loading: boolean;
  error: string | null;
}

function formatLpa(amount: number): string {
  if (amount < 100000) {
    return `₹${INR_FORMATTER.format(amount)}`;
  }
  return `₹${(amount / 100000).toFixed(1)} LPA`;
}

function formatTuitionRange(profile: RoiProfileItem): string {
  if (profile.tuition_min_inr === 0 && profile.tuition_max_inr === 0) {
    return "₹0";
  }
  if (profile.tuition_min_inr === profile.tuition_max_inr) {
    return formatLpa(profile.tuition_min_inr);
  }
  return `${formatLpa(profile.tuition_min_inr)} – ${formatLpa(profile.tuition_max_inr)}`;
}

function formatPaybackMonths(months: number): string {
  if (months === 0) {
    return "0 mos";
  }
  if (months < 12) {
    return `${months} mos`;
  }
  return `${months} mos (${(months / 12).toFixed(1)} yrs)`;
}

function collectRequiredSkillMap(
  nodeId: string,
  allNodes: readonly RoadmapNodeItem[],
  allEdges: readonly RoadmapEdgeItem[]
): Map<string, string> {
  const nodeById = new Map<string, RoadmapNodeItem>();
  for (const node of allNodes) {
    nodeById.set(node.node_id, node);
  }
  const skills = new Map<string, string>();
  for (const edge of allEdges) {
    if (edge.source_node_id !== nodeId || edge.edge_type !== "requires") {
      continue;
    }
    const target = nodeById.get(edge.target_node_id);
    if (target && (target.node_type === "skill" || target.node_type === "tool")) {
      skills.set(target.node_id, target.title);
    }
  }
  return skills;
}

function getForecastSummary(forecast: NodeForecastResponse | null | undefined) {
  if (!forecast || forecast.points.length === 0) {
    return null;
  }
  const historical = forecast.points.filter((p) => !p.is_forecast);
  const projected = forecast.points.filter((p) => p.is_forecast);
  const latestHistorical = historical[historical.length - 1] ?? null;
  const horizonPoint = projected[projected.length - 1] ?? null;
  const deltaPct =
    latestHistorical && horizonPoint && latestHistorical.demand_index > 0
      ? ((horizonPoint.demand_index - latestHistorical.demand_index) /
          latestHistorical.demand_index) *
        100
      : null;

  return {
    forecastAvailable: forecast.forecast_available,
    latestHistorical,
    horizonPoint,
    deltaPct,
    sampleSize: forecast.sample_size,
    backtestMape: forecast.backtest_mape,
  };
}

const SCORE_METRICS: ReadonlyArray<{
  key: "G" | "C" | "S" | "A" | "D";
  label: string;
  read: (detail: NodeDetailResponse) => number | null;
}> = [
  { key: "G", label: "Hiring Growth", read: (d) => d.market_score?.growth_score ?? null },
  {
    key: "C",
    label: "Competition Balance",
    read: (d) => d.market_score?.competition_score ?? null,
  },
  {
    key: "S",
    label: "Entry Salary",
    read: (d) => d.market_score?.salary_score ?? null,
  },
  {
    key: "A",
    label: "Automation Resilience",
    read: (d) => d.market_score?.resilience_score ?? null,
  },
  {
    key: "D",
    label: "Data Confidence",
    read: (d) => d.market_score?.confidence_score ?? null,
  },
];

function ScoreColumn({
  node,
  detail,
  loading,
  error,
}: {
  node: RoadmapNodeItem;
  detail: NodeDetailResponse | null;
  loading: boolean;
  error: string | null;
}) {
  const momentum = node.momentum;
  const score = detail?.market_score ?? null;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
      <p className="text-xs font-bold text-[#0F172A]">{node.title}</p>
      {loading && !detail ? (
        <div className="mt-2 h-16 animate-pulse rounded-lg bg-slate-200" />
      ) : error && !detail ? (
        <p className="mt-2 text-xs text-red-800">{error}</p>
      ) : !momentum && !score ? (
        <p className="mt-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
          Applies to graduate job roles. Degree pathways focus on ROI, exams, and
          specializations.
        </p>
      ) : (
        <div className="mt-2 space-y-2.5">
          {momentum && (
            <MomentumBadge
              tier={momentum.tier}
              score={score?.momentum_score ?? momentum.momentum_score}
              lowConfidenceWarning={
                score?.low_confidence_warning ?? momentum.low_confidence_warning
              }
            />
          )}
          {detail && score && (
            <dl className="space-y-1.5 border-t border-slate-200 pt-2">
              {SCORE_METRICS.map((metric) => {
                const value = metric.read(detail);
                if (value === null) {
                  return null;
                }
                const pct = Math.max(0, Math.min(100, value));
                return (
                  <div key={metric.key} className="space-y-0.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <dt className="text-slate-600">{metric.label}</dt>
                      <dd className="font-mono font-semibold text-slate-900">
                        {value.toFixed(1)}
                      </dd>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-[#0F172A]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </dl>
          )}
        </div>
      )}
    </div>
  );
}

function ForecastColumn({
  node,
  forecast,
  hasLoaded,
  error,
}: {
  node: RoadmapNodeItem;
  forecast: NodeForecastResponse | null | undefined;
  hasLoaded: boolean;
  error: string | null;
}) {
  const summary = getForecastSummary(forecast);

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
      <p className="text-xs font-bold text-[#0F172A]">{node.title}</p>
      {!hasLoaded ? (
        <div className="mt-2 h-14 animate-pulse rounded-lg bg-slate-200" />
      ) : error ? (
        <p className="mt-2 text-xs text-red-800">{error}</p>
      ) : !summary ? (
        <p className="mt-2 text-xs text-slate-600">
          No historical demand outlook is published for this item yet.
        </p>
      ) : (
        <div className="mt-2 space-y-1.5 text-xs text-slate-700">
          {summary.latestHistorical && (
            <p>
              Latest Observed ({summary.latestHistorical.period_year}):{" "}
              <strong className="font-mono text-[#0F172A]">
                {summary.latestHistorical.demand_index.toFixed(1)}
              </strong>
            </p>
          )}
          {summary.forecastAvailable && summary.horizonPoint ? (
            <>
              <p>
                {summary.horizonPoint.period_year} Outlook:{" "}
                <strong className="font-mono text-[#0F172A]">
                  {summary.horizonPoint.demand_index.toFixed(1)}
                </strong>
                {summary.deltaPct !== null && (
                  <span
                    className={`ml-1.5 font-mono text-[11px] font-semibold ${
                      summary.deltaPct >= 0
                        ? "text-emerald-800"
                        : "text-red-800"
                    }`}
                  >
                    ({summary.deltaPct >= 0 ? "+" : ""}
                    {summary.deltaPct.toFixed(1)}%)
                  </span>
                )}
              </p>
              {summary.horizonPoint.ci_lower !== null &&
                summary.horizonPoint.ci_upper !== null && (
                  <p className="font-mono text-[11px] text-sky-900">
                    95% range: [{summary.horizonPoint.ci_lower.toFixed(1)} –{" "}
                    {summary.horizonPoint.ci_upper.toFixed(1)}]
                  </p>
                )}
            </>
          ) : (
            <p className="text-slate-600">
              3-year projection omitted (fewer than 4 historical years).
            </p>
          )}
          <p className="text-[11px] text-slate-500">
            n = {summary.sampleSize} yrs
            {summary.backtestMape !== null
              ? ` • Backtest error: ${summary.backtestMape.toFixed(2)}%`
              : ""}
          </p>
        </div>
      )}
    </div>
  );
}

function RoiColumn({
  node,
  detail,
  roiState,
}: {
  node: RoadmapNodeItem;
  detail: NodeDetailResponse | null;
  roiState: NodeRoiResultsState;
}) {
  const profiles = detail?.roi_profiles ?? [];

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
      <p className="text-xs font-bold text-[#0F172A]">{node.title}</p>
      {!detail ? (
        <div className="mt-2 h-16 animate-pulse rounded-lg bg-slate-200" />
      ) : profiles.length === 0 ? (
        <p className="mt-2 text-xs text-slate-600">
          No fee or salary ROI profiles attached to this item yet.
        </p>
      ) : (
        <div className="mt-2 space-y-2">
          {roiState.error && (
            <p className="text-[11px] text-amber-900">{roiState.error}</p>
          )}
          {ROI_TIER_ORDER.map((tierKey) => {
            const profile = profiles.find((p) => p.tier_key === tierKey);
            if (!profile) {
              return null;
            }
            const calc = roiState.results[tierKey];
            return (
              <div
                key={tierKey}
                className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-semibold text-[#0F172A]">
                    {ROI_TIER_LABELS[tierKey]}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {profile.duration_months} mos
                  </span>
                </div>
                <div className="mt-1.5 grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <span className="block text-slate-500">Tuition</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {formatTuitionRange(profile)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-500">Median Salary</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {formatLpa(profile.entry_salary_median_inr)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-500">Breakeven</span>
                    <span className="font-mono font-semibold text-emerald-900">
                      {calc ? (
                        formatPaybackMonths(calc.payback_months_median)
                      ) : roiState.loading ? (
                        <Loader2
                          className="inline h-3.5 w-3.5 animate-spin text-slate-400"
                          aria-label="Calculating breakeven"
                        />
                      ) : (
                        "—"
                      )}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function CompareModal({
  isOpen,
  mode,
  primaryNode,
  initialSecondaryNodeId = null,
  allNodes,
  allEdges,
  comparableNodes,
  nodeDetailsById,
  forecastsById,
  detailErrorsById,
  forecastErrorsById,
  pinnedPairKeys,
  onTogglePinComparison,
  onEnsureNodeData,
  onCompareMockChange,
  onClose,
}: CompareModalProps) {
  const candidates = useMemo(
    () => comparableNodes.filter((n) => n.node_id !== primaryNode.node_id),
    [comparableNodes, primaryNode.node_id]
  );

  const [selectedSecondaryId, setSelectedSecondaryId] = useState<string>(
    initialSecondaryNodeId &&
      candidates.some((item) => item.node_id === initialSecondaryNodeId)
      ? initialSecondaryNodeId
      : (candidates[0]?.node_id ?? "")
  );
  const secondaryNodeId = useMemo(() => {
    if (
      selectedSecondaryId &&
      candidates.some((item) => item.node_id === selectedSecondaryId)
    ) {
      return selectedSecondaryId;
    }
    return candidates[0]?.node_id ?? "";
  }, [candidates, selectedSecondaryId]);

  const secondaryNode = useMemo(
    () => candidates.find((n) => n.node_id === secondaryNodeId) ?? null,
    [candidates, secondaryNodeId]
  );

  const [primaryRoiState, setPrimaryRoiState] = useState<NodeRoiResultsState>({
    results: {},
    loading: false,
    error: null,
  });
  const [secondaryRoiState, setSecondaryRoiState] =
    useState<NodeRoiResultsState>({
      results: {},
      loading: false,
      error: null,
    });

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const selectId = useId();

  // Focus trap, Escape layering, and focus restoration
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const previousFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }

      if (event.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) {
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (!dialogRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
          return;
        }

        if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previousFocused?.focus();
    };
  }, [isOpen, onClose]);

  // Ensure cached details & forecasts exist for both selected nodes
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    onEnsureNodeData(primaryNode.node_id);
    if (secondaryNodeId) {
      onEnsureNodeData(secondaryNodeId);
    }
  }, [isOpen, primaryNode.node_id, secondaryNodeId, onEnsureNodeData]);

  const primaryDetail = nodeDetailsById[primaryNode.node_id] ?? null;
  const secondaryDetail = secondaryNodeId
    ? (nodeDetailsById[secondaryNodeId] ?? null)
    : null;
  const primaryForecast = forecastsById[primaryNode.node_id];
  const secondaryForecast = secondaryNodeId
    ? forecastsById[secondaryNodeId]
    : undefined;

  const primaryHasForecastLoaded = Object.prototype.hasOwnProperty.call(
    forecastsById,
    primaryNode.node_id
  );
  const secondaryHasForecastLoaded = secondaryNodeId
    ? Object.prototype.hasOwnProperty.call(forecastsById, secondaryNodeId)
    : false;

  // Fetch backend-calculated ROI breakeven months for both nodes with AbortController
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const controller = new AbortController();

    const loadRoiForDetail = async (
      detail: NodeDetailResponse | null,
      setState: (next: NodeRoiResultsState) => void
    ): Promise<boolean> => {
      if (!detail || detail.roi_profiles.length === 0) {
        if (!controller.signal.aborted) {
          setState({ results: {}, loading: false, error: null });
        }
        return false;
      }

      setState({ results: {}, loading: true, error: null });
      const entries = await Promise.all(
        detail.roi_profiles.map(async (profile) => {
          try {
            const response = await calculateNodeRoi(
              {
                node_id: detail.node_id,
                tier_key: profile.tier_key,
                custom_tuition_inr: null,
                monthly_living_cost_inr: DEFAULT_MONTHLY_LIVING_COST_INR,
                savings_rate_pct: DEFAULT_SAVINGS_RATE_PCT,
              },
              controller.signal
            );
            return { tierKey: profile.tier_key, response, failed: false };
          } catch (error: unknown) {
            if (error instanceof Error && error.name === "AbortError") {
              throw error;
            }
            return { tierKey: profile.tier_key, response: null, failed: true };
          }
        })
      );

      if (controller.signal.aborted) {
        return false;
      }

      const nextResults: Partial<Record<RoiTierKey, RoiCalculateResponse>> = {};
      let anyFailed = false;
      let anyMock = false;
      for (const entry of entries) {
        if (entry.response) {
          nextResults[entry.tierKey] = entry.response;
          if (entry.response.has_mock_data || entry.response.is_mock) {
            anyMock = true;
          }
        } else if (entry.failed) {
          anyFailed = true;
        }
      }

      setState({
        results: nextResults,
        loading: false,
        error: anyFailed
          ? "Some breakeven estimates could not be calculated right now."
          : null,
      });
      return anyMock;
    };

    void Promise.all([
      loadRoiForDetail(primaryDetail, setPrimaryRoiState),
      loadRoiForDetail(secondaryDetail, setSecondaryRoiState),
    ])
      .then(([pMock, sMock]) => {
        if (controller.signal.aborted) {
          return;
        }
        const detailOrForecastMock = Boolean(
          primaryDetail?.has_mock_data ||
            secondaryDetail?.has_mock_data ||
            primaryForecast?.has_mock_data ||
            secondaryForecast?.has_mock_data
        );
        onCompareMockChange(pMock || sMock || detailOrForecastMock);
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === "AbortError") {
          return;
        }
      });

    return () => {
      controller.abort();
      onCompareMockChange(false);
    };
  }, [
    isOpen,
    primaryDetail,
    secondaryDetail,
    primaryForecast,
    secondaryForecast,
    onCompareMockChange,
  ]);

  const skillComparison = useMemo(() => {
    if (!secondaryNode) {
      return null;
    }
    const primarySkills = collectRequiredSkillMap(
      primaryNode.node_id,
      allNodes,
      allEdges
    );
    const secondarySkills = collectRequiredSkillMap(
      secondaryNode.node_id,
      allNodes,
      allEdges
    );

    const shared: Array<{ id: string; title: string }> = [];
    const onlyPrimary: Array<{ id: string; title: string }> = [];
    const onlySecondary: Array<{ id: string; title: string }> = [];

    primarySkills.forEach((title, id) => {
      if (secondarySkills.has(id)) {
        shared.push({ id, title });
      } else {
        onlyPrimary.push({ id, title });
      }
    });
    secondarySkills.forEach((title, id) => {
      if (!primarySkills.has(id)) {
        onlySecondary.push({ id, title });
      }
    });

    const sortByTitle = (a: { title: string }, b: { title: string }) =>
      a.title.localeCompare(b.title);
    shared.sort(sortByTitle);
    onlyPrimary.sort(sortByTitle);
    onlySecondary.sort(sortByTitle);

    return { shared, onlyPrimary, onlySecondary };
  }, [allEdges, allNodes, primaryNode.node_id, secondaryNode]);

  const activePairKey = secondaryNode
    ? buildComparisonPairKey(primaryNode.node_id, secondaryNode.node_id)
    : null;
  const isCurrentPairPinned = Boolean(
    activePairKey && pinnedPairKeys?.has(activePairKey)
  );

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-4"
      data-testid="compare-modal-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="compare-modal-title"
        data-testid="compare-modal"
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 bg-[#0F172A] px-4 py-3.5 text-white sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ArrowLeftRight
                className="h-4 w-4 shrink-0 text-sky-300"
                aria-hidden="true"
              />
              <h2
                id="compare-modal-title"
                className="text-base font-bold sm:text-lg"
              >
                Side-by-Side Comparison
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-300">
              Comparing{" "}
              <strong className="text-white">{primaryNode.title}</strong> against
              another {mode === "student" ? "degree or specialization" : "role"}.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {secondaryNode && onTogglePinComparison && (
              <button
                type="button"
                data-testid="compare-pin-button"
                aria-pressed={isCurrentPairPinned}
                onClick={() => onTogglePinComparison(primaryNode, secondaryNode)}
                className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                  isCurrentPairPinned
                    ? "border-sky-300 bg-sky-500/25 text-white hover:bg-sky-500/35"
                    : "border-white/25 bg-white/10 text-white hover:bg-white/20"
                }`}
              >
                <Pin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{isCurrentPairPinned ? "Pinned" : "Pin Comparison"}</span>
              </button>
            )}
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close comparison modal"
              data-testid="compare-modal-close"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-xl bg-white/15 text-white transition hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
          {candidates.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              No second comparable{" "}
              {mode === "student" ? "degree or specialization" : "role"} is
              loaded in the active roadmap yet.
            </div>
          ) : (
            <>
              {/* Picker Row */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                  <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Option A (Current)
                  </span>
                  <span className="mt-1 block text-sm font-bold text-[#0F172A]">
                    {primaryNode.title}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2">
                  <label
                    htmlFor={selectId}
                    className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
                  >
                    Option B (Compare With)
                  </label>
                  <select
                    id={selectId}
                    data-testid="compare-secondary-select"
                    value={secondaryNodeId}
                    onChange={(event) =>
                      setSelectedSecondaryId(event.target.value)
                    }
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-[#0F172A] focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  >
                    {candidates.map((candidate) => (
                      <option key={candidate.node_id} value={candidate.node_id}>
                        {candidate.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {secondaryNode && (
                <>
                  {/* 1. Hiring & Growth Score */}
                  <section
                    aria-labelledby="compare-score-heading"
                    data-testid="compare-section-score"
                    className="space-y-2.5"
                  >
                    <h3
                      id="compare-score-heading"
                      className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
                    >
                      <TrendingUp
                        className="h-3.5 w-3.5 text-emerald-700"
                        aria-hidden="true"
                      />
                      <span>Hiring &amp; Growth Score</span>
                    </h3>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <ScoreColumn
                        node={primaryNode}
                        detail={primaryDetail}
                        loading={!primaryDetail}
                        error={detailErrorsById[primaryNode.node_id] ?? null}
                      />
                      <ScoreColumn
                        node={secondaryNode}
                        detail={secondaryDetail}
                        loading={!secondaryDetail}
                        error={detailErrorsById[secondaryNode.node_id] ?? null}
                      />
                    </div>
                  </section>

                  {/* 2. 3-Year Demand Outlook */}
                  <section
                    aria-labelledby="compare-forecast-heading"
                    data-testid="compare-section-forecast"
                    className="space-y-2.5"
                  >
                    <h3
                      id="compare-forecast-heading"
                      className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
                    >
                      <LineChart
                        className="h-3.5 w-3.5 text-sky-700"
                        aria-hidden="true"
                      />
                      <span>3-Year Demand Outlook</span>
                    </h3>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <ForecastColumn
                        node={primaryNode}
                        forecast={primaryForecast}
                        hasLoaded={primaryHasForecastLoaded}
                        error={forecastErrorsById[primaryNode.node_id] ?? null}
                      />
                      <ForecastColumn
                        node={secondaryNode}
                        forecast={secondaryForecast}
                        hasLoaded={secondaryHasForecastLoaded}
                        error={
                          forecastErrorsById[secondaryNode.node_id] ?? null
                        }
                      />
                    </div>
                  </section>

                  {/* 3. ROI & Payback */}
                  <section
                    aria-labelledby="compare-roi-heading"
                    data-testid="compare-section-roi"
                    className="space-y-2.5"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3
                        id="compare-roi-heading"
                        className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
                      >
                        <Calculator
                          className="h-3.5 w-3.5 text-indigo-700"
                          aria-hidden="true"
                        />
                        <span>Govt / Private / Self-Paced ROI &amp; Payback</span>
                      </h3>
                      <span
                        data-testid="compare-roi-assumptions"
                        className="text-[11px] text-slate-500"
                      >
                        Assumes ₹
                        {INR_FORMATTER.format(DEFAULT_MONTHLY_LIVING_COST_INR)}
                        /mo living cost &amp; {DEFAULT_SAVINGS_RATE_PCT}%
                        savings rate (default)
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <RoiColumn
                        node={primaryNode}
                        detail={primaryDetail}
                        roiState={primaryRoiState}
                      />
                      <RoiColumn
                        node={secondaryNode}
                        detail={secondaryDetail}
                        roiState={secondaryRoiState}
                      />
                    </div>
                  </section>

                  {/* 4. Connected Skills (Shared vs Unique) */}
                  {skillComparison && (
                    <section
                      aria-labelledby="compare-skills-heading"
                      data-testid="compare-section-skills"
                      className="space-y-2.5"
                    >
                      <h3
                        id="compare-skills-heading"
                        className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
                      >
                        <CheckCircle2
                          className="h-3.5 w-3.5 text-emerald-700"
                          aria-hidden="true"
                        />
                        <span>Connected Skills (Shared vs. Unique)</span>
                      </h3>
                      {skillComparison.shared.length === 0 &&
                      skillComparison.onlyPrimary.length === 0 &&
                      skillComparison.onlySecondary.length === 0 ? (
                        <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                          {mode === "student"
                            ? "Degree pathways link to exams and specializations rather than role skill trees."
                            : "No connected skill nodes found in the active roadmap graph."}
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                            <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-900">
                              Shared ({skillComparison.shared.length})
                            </span>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {skillComparison.shared.length > 0 ? (
                                skillComparison.shared.map((skill) => (
                                  <span
                                    key={skill.id}
                                    className="rounded-full border border-emerald-300 bg-white px-2.5 py-0.5 text-xs font-medium text-emerald-950"
                                  >
                                    {skill.title}
                                  </span>
                                ))
                              ) : (
                                <span className="text-xs text-emerald-900/70">
                                  None
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-700">
                              Only in {primaryNode.title} (
                              {skillComparison.onlyPrimary.length})
                            </span>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {skillComparison.onlyPrimary.length > 0 ? (
                                skillComparison.onlyPrimary.map((skill) => (
                                  <span
                                    key={skill.id}
                                    className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-800"
                                  >
                                    {skill.title}
                                  </span>
                                ))
                              ) : (
                                <span className="text-xs text-slate-500">
                                  None
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3">
                            <span className="text-[11px] font-bold uppercase tracking-wide text-sky-900">
                              Only in {secondaryNode.title} (
                              {skillComparison.onlySecondary.length})
                            </span>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {skillComparison.onlySecondary.length > 0 ? (
                                skillComparison.onlySecondary.map((skill) => (
                                  <span
                                    key={skill.id}
                                    className="rounded-full border border-sky-300 bg-white px-2.5 py-0.5 text-xs font-medium text-sky-950"
                                  >
                                    {skill.title}
                                  </span>
                                ))
                              ) : (
                                <span className="text-xs text-sky-900/70">
                                  None
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </section>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
