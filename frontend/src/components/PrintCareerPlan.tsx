"use client";

import type { SavedBookmark } from "@/lib/bookmarks";
import type {
  FactorKey,
  MomentumTier,
  NodeDetailResponse,
  NodeForecastResponse,
  RoadmapEdgeItem,
  RoadmapNodeItem,
  RoiCalculateResponse,
  SkillGapSimulateResponse,
} from "@/types/api";

export type PrintScope = "node" | "saved";

export interface RoiPrintSnapshot {
  nodeId: string;
  result: RoiCalculateResponse;
  monthlyLivingCostInr: number;
  savingsRatePct: number;
  customTuitionInr: number | null;
}

export interface PrintCareerPlanProps {
  scope: PrintScope;
  generatedAt: string;
  selectedNode: RoadmapNodeItem | null;
  selectedDetail: NodeDetailResponse | null;
  selectedForecast: NodeForecastResponse | null;
  selectedRoiSnapshot: RoiPrintSnapshot | null;
  allNodes: readonly RoadmapNodeItem[];
  allEdges: readonly RoadmapEdgeItem[];
  skillGapResult: SkillGapSimulateResponse | null;
  bookmarks: readonly SavedBookmark[];
  nodeDetailsById: Record<string, NodeDetailResponse>;
  forecastsById: Record<string, NodeForecastResponse | null>;
}

const INR_FORMATTER = new Intl.NumberFormat("en-IN");

const TIER_LABELS: Record<MomentumTier, string> = {
  green: "High Growth & Resilient",
  orange: "Volatile / Skill-Dependent",
  red: "Contracting / Pivot Recommended",
};

const FACTOR_META: ReadonlyArray<{
  key: FactorKey;
  label: string;
  weightPct: string;
  readScore: (detail: NonNullable<NodeDetailResponse["market_score"]>) => number;
}> = [
  {
    key: "G",
    label: "Hiring Growth Velocity",
    weightPct: "30%",
    readScore: (ms) => ms.growth_score,
  },
  {
    key: "C",
    label: "Supply / Competition Balance",
    weightPct: "25%",
    readScore: (ms) => ms.competition_score,
  },
  {
    key: "S",
    label: "Entry Salary Trajectory",
    weightPct: "20%",
    readScore: (ms) => ms.salary_score,
  },
  {
    key: "A",
    label: "Automation & Tooling Resilience",
    weightPct: "15%",
    readScore: (ms) => ms.resilience_score,
  },
  {
    key: "D",
    label: "Data Confidence & Freshness",
    weightPct: "10%",
    readScore: (ms) => ms.confidence_score,
  },
];

function formatInr(amount: number): string {
  return `₹${INR_FORMATTER.format(amount)}`;
}

function formatLpa(amount: number): string {
  if (amount < 100000) {
    return formatInr(amount);
  }
  return `₹${(amount / 100000).toFixed(1)} LPA`;
}

function collectConnectedSkills(
  nodeId: string,
  allNodes: readonly RoadmapNodeItem[],
  allEdges: readonly RoadmapEdgeItem[]
): { nodeId: string; title: string; nodeType: string }[] {
  const nodeById = new Map<string, RoadmapNodeItem>();
  for (const node of allNodes) {
    nodeById.set(node.node_id, node);
  }
  const seen = new Set<string>();
  const skills: { nodeId: string; title: string; nodeType: string }[] = [];
  for (const edge of allEdges) {
    if (edge.source_node_id !== nodeId || edge.edge_type !== "requires") {
      continue;
    }
    const target = nodeById.get(edge.target_node_id);
    if (
      target &&
      (target.node_type === "skill" || target.node_type === "tool") &&
      !seen.has(target.node_id)
    ) {
      seen.add(target.node_id);
      skills.push({
        nodeId: target.node_id,
        title: target.title,
        nodeType: target.node_type,
      });
    }
  }
  return skills;
}

function getForecastDeltaLine(
  forecast: NodeForecastResponse | null | undefined
): string | null {
  if (!forecast || forecast.points.length === 0) {
    return null;
  }
  const historical = forecast.points.filter((p) => !p.is_forecast);
  const projected = forecast.points.filter((p) => p.is_forecast);
  const latestHist = historical[historical.length - 1] ?? null;
  const finalProj = projected[projected.length - 1] ?? null;
  if (!latestHist || !finalProj || latestHist.demand_index <= 0) {
    return null;
  }
  const pct =
    ((finalProj.demand_index - latestHist.demand_index) /
      latestHist.demand_index) *
    100;
  const sign = pct >= 0 ? "+" : "";
  return `${latestHist.period_year}: ${latestHist.demand_index.toFixed(1)} → ${finalProj.period_year} est.: ${finalProj.demand_index.toFixed(1)} (${sign}${pct.toFixed(1)}%)`;
}

function formatRoiAssumptionsLine(
  snapshot: RoiPrintSnapshot | null,
  nodeId: string
): string {
  if (snapshot && snapshot.nodeId === nodeId) {
    const tuitionPart =
      snapshot.customTuitionInr !== null
        ? `, custom tuition ${formatInr(snapshot.customTuitionInr)}`
        : ", tier midpoint tuition";
    return `Assumptions: ${formatInr(snapshot.monthlyLivingCostInr)}/mo living cost, ${snapshot.savingsRatePct}% savings rate${tuitionPart} (${snapshot.result.tier_label}).`;
  }
  return "Assumptions: ₹8,000/mo living cost, 30% savings baseline across tier tuition midpoints.";
}

export function PrintCareerPlan({
  scope,
  generatedAt,
  selectedNode,
  selectedDetail,
  selectedForecast,
  selectedRoiSnapshot,
  allNodes,
  allEdges,
  skillGapResult,
  bookmarks,
  nodeDetailsById,
  forecastsById,
}: PrintCareerPlanProps) {
  const connectedSkills = selectedNode
    ? collectConnectedSkills(selectedNode.node_id, allNodes, allEdges)
    : [];

  const matchingSkillGap =
    selectedNode &&
    skillGapResult &&
    skillGapResult.target_role_id === selectedNode.node_id
      ? skillGapResult
      : null;

  const nodeTitleById = new Map<string, string>();
  for (const node of allNodes) {
    nodeTitleById.set(node.node_id, node.title);
  }

  return (
    <article
      aria-hidden="true"
      data-testid="print-career-plan"
      data-print-scope={scope}
      className="print-only hidden bg-white text-[#0F172A]"
    >
      {/* Print Document Header */}
      <header className="border-b-2 border-[#0F172A] pb-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
              PathPulse — Career Intelligence Plan
            </p>
            <h1 className="mt-1 text-2xl font-bold text-[#0F172A]">
              {scope === "node" && selectedNode
                ? selectedDetail?.title ?? selectedNode.title
                : `Saved Career Shortlist (${bookmarks.length})`}
            </h1>
          </div>
          <div className="text-right text-[11px] text-slate-600">
            <p className="font-semibold text-[#0F172A]">
              Generated: {generatedAt || "—"}
            </p>
            <p>
              {scope === "node" && selectedNode
                ? `${selectedNode.mode.toUpperCase()} • ${selectedNode.node_type.toUpperCase()}`
                : "Local Browser Bookmarks"}
            </p>
          </div>
        </div>
      </header>

      {/* Single Node Summary Print View */}
      {scope === "node" && selectedNode && (
        <div className="mt-5 space-y-5 text-xs leading-relaxed">
          {/* Overview & Provenance */}
          <section className="print-section rounded-lg border border-slate-300 p-4">
            <p className="text-sm text-slate-800">
              {selectedDetail?.summary ?? selectedNode.summary}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200 pt-2 text-[11px] text-slate-600">
              <span>
                <strong>Verified:</strong>{" "}
                {selectedDetail?.last_verified ?? selectedNode.last_verified}
              </span>
              <span>
                <strong>Collected:</strong>{" "}
                {selectedDetail?.collected_at ?? selectedNode.collected_at}
              </span>
              <span>
                <strong>Source:</strong>{" "}
                {selectedDetail?.source_url ?? selectedNode.source_url}
              </span>
              {(selectedNode.is_mock ||
                selectedDetail?.is_mock ||
                selectedDetail?.has_mock_data ||
                selectedForecast?.has_mock_data) && (
                <span className="font-bold text-amber-800">
                  PROVISIONAL / DEMO DATA
                </span>
              )}
            </div>
          </section>

          {/* Hiring & Growth Score + Factors */}
          {selectedDetail?.market_score ? (
            <section className="print-section rounded-lg border border-slate-300 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-2">
                <h2 className="text-sm font-bold uppercase tracking-wide text-[#0F172A]">
                  Hiring &amp; Growth Score
                </h2>
                <p className="font-mono text-sm font-bold text-[#0F172A]">
                  {selectedDetail.market_score.momentum_score.toFixed(1)} / 100
                  — {TIER_LABELS[selectedDetail.market_score.tier]}
                </p>
              </div>
              <table className="mt-2.5 w-full border-collapse text-left text-[11px]">
                <thead>
                  <tr className="border-b border-slate-300 text-slate-600">
                    <th className="py-1.5 pr-3 font-semibold">Factor</th>
                    <th className="py-1.5 pr-3 font-semibold">Weight</th>
                    <th className="py-1.5 text-right font-semibold">Score</th>
                  </tr>
                </thead>
                <tbody>
                  {FACTOR_META.map((factor) => (
                    <tr
                      key={factor.key}
                      className="border-b border-slate-100 last:border-b-0"
                    >
                      <td className="py-1.5 pr-3 text-slate-800">
                        {factor.label} ({factor.key})
                      </td>
                      <td className="py-1.5 pr-3 font-mono text-slate-600">
                        {factor.weightPct}
                      </td>
                      <td className="py-1.5 text-right font-mono font-semibold text-[#0F172A]">
                        {factor
                          .readScore(selectedDetail.market_score!)
                          .toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {selectedDetail.market_score.low_confidence_warning && (
                <p className="mt-2 text-[11px] font-semibold text-amber-900">
                  Note: Limited Data Coverage — interpret this score cautiously.
                </p>
              )}
            </section>
          ) : selectedNode.momentum ? (
            <section className="print-section rounded-lg border border-slate-300 p-4">
              <h2 className="text-sm font-bold uppercase tracking-wide text-[#0F172A]">
                Hiring &amp; Growth Score
              </h2>
              <p className="mt-1 font-mono text-sm font-bold">
                {selectedNode.momentum.momentum_score.toFixed(1)} / 100 —{" "}
                {TIER_LABELS[selectedNode.momentum.tier]}
              </p>
            </section>
          ) : null}

          {/* 3-Year Demand Outlook */}
          {selectedForecast && selectedForecast.points.length > 0 && (
            <section className="print-section rounded-lg border border-slate-300 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-2">
                <h2 className="text-sm font-bold uppercase tracking-wide text-[#0F172A]">
                  3-Year Demand Outlook
                </h2>
                <span className="font-mono text-[11px] text-slate-600">
                  {selectedForecast.model_type ?? "historical"} • n=
                  {selectedForecast.sample_size}
                  {selectedForecast.backtest_mape !== null
                    ? ` • Holdout MAPE ${selectedForecast.backtest_mape.toFixed(2)}%`
                    : ""}
                </span>
              </div>
              <table className="mt-2.5 w-full border-collapse text-left text-[11px]">
                <thead>
                  <tr className="border-b border-slate-300 text-slate-600">
                    <th className="py-1.5 pr-3 font-semibold">Year</th>
                    <th className="py-1.5 pr-3 font-semibold">Type</th>
                    <th className="py-1.5 pr-3 text-right font-semibold">
                      Demand Index
                    </th>
                    <th className="py-1.5 text-right font-semibold">
                      95% Confidence Interval
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {selectedForecast.points.map((point) => (
                    <tr
                      key={`${point.period_year}-${point.is_forecast ? "f" : "h"}`}
                      className="border-b border-slate-100 last:border-b-0"
                    >
                      <td className="py-1 pr-3 font-mono font-semibold">
                        {point.period_year}
                      </td>
                      <td className="py-1 pr-3 text-slate-600">
                        {point.is_forecast ? "Forecast" : "Actual"}
                      </td>
                      <td className="py-1 pr-3 text-right font-mono">
                        {point.demand_index.toFixed(1)}
                      </td>
                      <td className="py-1 text-right font-mono text-slate-600">
                        {point.ci_lower !== null && point.ci_upper !== null
                          ? `${point.ci_lower.toFixed(1)} – ${point.ci_upper.toFixed(1)}`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-[10px] text-slate-600">
                {selectedForecast.limitation_note} Source:{" "}
                {selectedForecast.source_url}
              </p>
            </section>
          )}

          {/* ROI & Payback Assumptions */}
          {selectedDetail && selectedDetail.roi_profiles.length > 0 && (
            <section className="print-section rounded-lg border border-slate-300 p-4">
              <h2 className="text-sm font-bold uppercase tracking-wide text-[#0F172A]">
                ROI &amp; Payback Summary
              </h2>
              <p
                data-testid="print-roi-assumptions"
                className="mt-1 text-[11px] font-medium text-slate-700"
              >
                {formatRoiAssumptionsLine(
                  selectedRoiSnapshot,
                  selectedNode.node_id
                )}
              </p>

              {selectedRoiSnapshot &&
                selectedRoiSnapshot.nodeId === selectedNode.node_id && (
                  <div className="mt-2.5 grid grid-cols-4 gap-2 rounded border border-slate-300 bg-slate-50 p-2.5 text-[11px]">
                    <div>
                      <span className="block text-slate-500">Tuition Used</span>
                      <strong className="font-mono">
                        {formatInr(selectedRoiSnapshot.result.tuition_used_inr)}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-slate-500">Total Outlay</span>
                      <strong className="font-mono">
                        {formatInr(selectedRoiSnapshot.result.total_outlay_inr)}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-slate-500">
                        Monthly Savings
                      </span>
                      <strong className="font-mono">
                        {formatInr(
                          selectedRoiSnapshot.result
                            .estimated_monthly_savings_inr
                        )}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-slate-500">
                        Median Payback
                      </span>
                      <strong className="font-mono">
                        {selectedRoiSnapshot.result.payback_months_median} mos
                      </strong>
                    </div>
                  </div>
                )}

              <table className="mt-2.5 w-full border-collapse text-left text-[11px]">
                <thead>
                  <tr className="border-b border-slate-300 text-slate-600">
                    <th className="py-1.5 pr-3 font-semibold">Tier</th>
                    <th className="py-1.5 pr-3 font-semibold">Duration</th>
                    <th className="py-1.5 pr-3 font-semibold">Tuition Range</th>
                    <th className="py-1.5 text-right font-semibold">
                      Entry Salary (P25 / Med / P75)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {selectedDetail.roi_profiles.map((profile) => (
                    <tr
                      key={profile.tier_key}
                      className="border-b border-slate-100 last:border-b-0"
                    >
                      <td className="py-1.5 pr-3 font-semibold">
                        {profile.tier_label}
                      </td>
                      <td className="py-1.5 pr-3 font-mono">
                        {profile.duration_months} mos
                      </td>
                      <td className="py-1.5 pr-3 font-mono">
                        {formatInr(profile.tuition_min_inr)} –{" "}
                        {formatInr(profile.tuition_max_inr)}
                      </td>
                      <td className="py-1.5 text-right font-mono">
                        {formatLpa(profile.entry_salary_p25_inr)} /{" "}
                        <strong>
                          {formatLpa(profile.entry_salary_median_inr)}
                        </strong>{" "}
                        / {formatLpa(profile.entry_salary_p75_inr)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {/* Connected / Missing Skills Checklist */}
          {(matchingSkillGap || connectedSkills.length > 0) && (
            <section className="print-section rounded-lg border border-slate-300 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-2">
                <h2 className="text-sm font-bold uppercase tracking-wide text-[#0F172A]">
                  Skills Checklist
                </h2>
                {matchingSkillGap && (
                  <span className="font-mono text-[11px] font-semibold">
                    Readiness: {matchingSkillGap.readiness_pct}% • Est. Prep:{" "}
                    {matchingSkillGap.estimated_prep_weeks} wks
                  </span>
                )}
              </div>

              {matchingSkillGap ? (
                <div className="mt-2.5 grid grid-cols-2 gap-4 text-[11px]">
                  <div>
                    <h3 className="font-bold text-[#065F46]">
                      Completed Skills (
                      {matchingSkillGap.completed_skill_ids.length})
                    </h3>
                    <ul className="mt-1 space-y-1">
                      {matchingSkillGap.completed_skill_ids.map((id) => (
                        <li key={id} className="font-medium">
                          [x] {nodeTitleById.get(id) ?? id}
                        </li>
                      ))}
                      {matchingSkillGap.completed_skill_ids.length === 0 && (
                        <li className="text-slate-500">None checked yet.</li>
                      )}
                    </ul>
                  </div>
                  <div>
                    <h3 className="font-bold text-[#92400E]">
                      Missing Bridge Skills (
                      {matchingSkillGap.missing_bridge_skill_ids.length})
                    </h3>
                    <ul className="mt-1 space-y-1">
                      {matchingSkillGap.missing_bridge_skill_ids.map((id) => (
                        <li key={id} className="font-medium">
                          [ ] {nodeTitleById.get(id) ?? id}
                        </li>
                      ))}
                      {matchingSkillGap.missing_bridge_skill_ids.length ===
                        0 && (
                        <li className="text-slate-500">
                          All required bridge skills completed.
                        </li>
                      )}
                    </ul>
                  </div>
                </div>
              ) : (
                <ul className="mt-2.5 grid grid-cols-2 gap-1.5 text-[11px]">
                  {connectedSkills.map((skill) => (
                    <li key={skill.nodeId} className="font-medium">
                      [ ] {skill.title}{" "}
                      <span className="uppercase text-slate-500">
                        ({skill.nodeType})
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* Starter Portfolio Projects */}
          {selectedDetail && selectedDetail.starter_projects.length > 0 && (
            <section className="print-section rounded-lg border border-slate-300 p-4">
              <h2 className="border-b border-slate-200 pb-2 text-sm font-bold uppercase tracking-wide text-[#0F172A]">
                Starter Portfolio Projects
              </h2>
              <ul className="mt-2.5 space-y-1.5 text-[11px]">
                {selectedDetail.starter_projects.map((proj) => (
                  <li key={proj.node_id ?? proj.title}>
                    <strong>[ ] {proj.title}</strong>
                    {proj.summary ? ` — ${proj.summary}` : ""}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {/* Saved Bookmarks Shortlist Print View */}
      {scope === "saved" && (
        <div className="mt-5 space-y-4 text-xs leading-relaxed">
          <p className="text-[11px] text-slate-600">
            ROI baseline note: ₹8,000/mo living cost, 30% savings baseline
            unless adjusted individually inside the calculator.
          </p>
          {bookmarks.length === 0 ? (
            <p className="text-slate-600">No bookmarks saved yet.</p>
          ) : (
            bookmarks.map((bookmark) => {
              const detail = nodeDetailsById[bookmark.node_id] ?? null;
              const forecast = forecastsById[bookmark.node_id] ?? null;
              const deltaLine = getForecastDeltaLine(forecast);
              const score =
                detail?.market_score?.momentum_score ?? bookmark.momentum_score;
              const tier = detail?.market_score?.tier ?? bookmark.tier;
              return (
                <section
                  key={bookmark.node_id}
                  className="print-section rounded-lg border border-slate-300 p-3.5"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-sm font-bold text-[#0F172A]">
                      {detail?.title ?? bookmark.title}
                    </h2>
                    <span className="font-mono text-[11px] text-slate-600">
                      {bookmark.mode.toUpperCase()} •{" "}
                      {bookmark.node_type.toUpperCase()} • Saved{" "}
                      {bookmark.saved_at}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-700">
                    {detail?.summary ??
                      "Snapshot metadata from your saved list (live details could not be loaded at print time)."}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200 pt-2 font-mono text-[11px] text-slate-700">
                    {score !== null && tier && (
                      <span>
                        <strong>Score:</strong> {score.toFixed(1)}/100 (
                        {TIER_LABELS[tier]})
                      </span>
                    )}
                    {deltaLine && (
                      <span>
                        <strong>Outlook:</strong> {deltaLine}
                      </span>
                    )}
                    {detail && detail.roi_profiles.length > 0 && (
                      <span>
                        <strong>Entry Median:</strong>{" "}
                        {formatLpa(
                          detail.roi_profiles[0].entry_salary_median_inr
                        )}{" "}
                        ({detail.roi_profiles[0].tier_label})
                      </span>
                    )}
                    {detail && (
                      <span>
                        <strong>Verified:</strong> {detail.last_verified}
                      </span>
                    )}
                  </div>
                </section>
              );
            })
          )}
        </div>
      )}
    </article>
  );
}
