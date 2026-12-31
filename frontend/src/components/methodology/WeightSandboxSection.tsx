"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, RotateCcw, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { MomentumBadge, TIER_CONFIG } from "@/components/MomentumBadge";
import type {
  FactorKey,
  MethodologyFormulaConfig,
  MethodologyRoleRow,
  MomentumTier,
} from "@/types/api";

const FACTOR_ORDER: readonly FactorKey[] = ["G", "C", "S", "A", "D"];

export interface WeightSandboxSectionProps {
  formula: MethodologyFormulaConfig;
  roles: readonly MethodologyRoleRow[];
}

interface SimulatedRoleRow {
  role: MethodologyRoleRow;
  simulatedScore: number;
  simulatedTier: MomentumTier;
  guardrailTriggered: boolean;
  simulatedRank: number;
  rankDelta: number;
}

function roundToTwoDecimals(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function compareAscii(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function classifyTier(
  compositeScore: number,
  growthScore: number,
  formula: MethodologyFormulaConfig
): { tier: MomentumTier; guardrailTriggered: boolean } {
  const { green_composite_min, green_growth_min, orange_composite_min } =
    formula.thresholds;
  if (compositeScore >= green_composite_min && growthScore >= green_growth_min) {
    return { tier: "green", guardrailTriggered: false };
  }
  if (compositeScore >= green_composite_min && growthScore < green_growth_min) {
    return { tier: "orange", guardrailTriggered: true };
  }
  if (compositeScore >= orange_composite_min) {
    return { tier: "orange", guardrailTriggered: false };
  }
  return { tier: "red", guardrailTriggered: false };
}

function toInitialSliderState(
  defaultWeights: Record<FactorKey, number>
): Record<FactorKey, number> {
  return {
    G: Math.round(defaultWeights.G * 100),
    C: Math.round(defaultWeights.C * 100),
    S: Math.round(defaultWeights.S * 100),
    A: Math.round(defaultWeights.A * 100),
    D: Math.round(defaultWeights.D * 100),
  };
}

function getFactorScore(role: MethodologyRoleRow, key: FactorKey): number {
  switch (key) {
    case "G":
      return role.growth_score;
    case "C":
      return role.competition_score;
    case "S":
      return role.salary_score;
    case "A":
      return role.resilience_score;
    case "D":
      return role.confidence_score;
  }
}

export function WeightSandboxSection({
  formula,
  roles,
}: WeightSandboxSectionProps) {
  const initialWeights = useMemo(
    () => toInitialSliderState(formula.default_weights),
    [formula.default_weights]
  );
  const [sliderWeights, setSliderWeights] =
    useState<Record<FactorKey, number>>(initialWeights);

  const factorSpecByKey = useMemo(() => {
    const map = new Map<
      FactorKey,
      { name: string; rationale: string; defaultWeight: number }
    >();
    for (const spec of formula.factors) {
      map.set(spec.key, {
        name: spec.name,
        rationale: spec.rationale,
        defaultWeight: spec.weight,
      });
    }
    return map;
  }, [formula.factors]);

  const { rawSum, allZero, isOfficial, normalizedWeights } = useMemo(() => {
    const sum = FACTOR_ORDER.reduce((acc, key) => acc + sliderWeights[key], 0);
    const zero = sum === 0;
    const official = FACTOR_ORDER.every(
      (key) => sliderWeights[key] === initialWeights[key]
    );
    const normalized: Record<FactorKey, number> =
      zero || official
        ? { ...formula.default_weights }
        : {
            G: sliderWeights.G / sum,
            C: sliderWeights.C / sum,
            S: sliderWeights.S / sum,
            A: sliderWeights.A / sum,
            D: sliderWeights.D / sum,
          };

    return {
      rawSum: sum,
      allZero: zero,
      isOfficial: official,
      normalizedWeights: normalized,
    };
  }, [formula.default_weights, initialWeights, sliderWeights]);

  const simulatedRows = useMemo<SimulatedRoleRow[]>(() => {
    const scored = roles.map((role) => {
      if (allZero || isOfficial) {
        const officialTierCheck = classifyTier(
          roundToTwoDecimals(role.momentum_score),
          roundToTwoDecimals(role.growth_score),
          formula
        );
        return {
          role,
          simulatedScore: roundToTwoDecimals(role.momentum_score),
          simulatedTier: role.tier,
          guardrailTriggered: officialTierCheck.guardrailTriggered,
        };
      }

      const rawScore =
        normalizedWeights.G * role.growth_score +
        normalizedWeights.C * role.competition_score +
        normalizedWeights.S * role.salary_score +
        normalizedWeights.A * role.resilience_score +
        normalizedWeights.D * role.confidence_score;
      const simulatedScore = roundToTwoDecimals(rawScore);
      const { tier, guardrailTriggered } = classifyTier(
        simulatedScore,
        roundToTwoDecimals(role.growth_score),
        formula
      );

      return {
        role,
        simulatedScore,
        simulatedTier: tier,
        guardrailTriggered,
      };
    });

    // Deterministic tie-break matching backend: (-rounded_score, node_id).
    scored.sort((a, b) => {
      if (b.simulatedScore !== a.simulatedScore) {
        return b.simulatedScore - a.simulatedScore;
      }
      return compareAscii(a.role.node_id, b.role.node_id);
    });

    return scored.map((entry, idx) => {
      const simulatedRank = idx + 1;
      return {
        ...entry,
        simulatedRank,
        rankDelta: entry.role.official_rank - simulatedRank,
      };
    });
  }, [allZero, formula, isOfficial, normalizedWeights, roles]);

  const shiftedCount = useMemo(
    () =>
      simulatedRows.filter(
        (row) => row.rankDelta !== 0 || row.simulatedTier !== row.role.tier
      ).length,
    [simulatedRows]
  );

  const handleSliderChange = (key: FactorKey, rawValue: string) => {
    const parsed = Number.parseInt(rawValue, 10);
    const clamped = Number.isFinite(parsed)
      ? Math.min(100, Math.max(0, parsed))
      : 0;
    setSliderWeights((prev) => ({
      ...prev,
      [key]: clamped,
    }));
  };

  const handleReset = () => {
    setSliderWeights({ ...initialWeights });
  };

  return (
    <section
      aria-labelledby="weight-sandbox-heading"
      data-testid="weight-sandbox-section"
      className="print-section rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <SlidersHorizontal
              className="h-5 w-5 text-[#0F172A]"
              aria-hidden="true"
            />
            <h2
              id="weight-sandbox-heading"
              className="text-lg font-bold tracking-tight text-[#0F172A]"
            >
              Interactive &ldquo;How Momentum Works&rdquo; Sandbox
            </h2>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Formula{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-900">
              {formula.formula_version}
            </code>
            :{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800">
              {formula.formula_expression}
            </code>
            . Drag any slider to normalize weights to <strong>1.00</strong> and
            stress-test graduate role rankings.
          </p>
        </div>

        <button
          type="button"
          data-testid="sandbox-reset-button"
          data-print-hide="true"
          onClick={handleReset}
          disabled={isOfficial}
          className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-900 transition hover:border-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Reset to Official Weights</span>
        </button>
      </div>

      {/* All-zero guard banner */}
      {allZero && (
        <div
          role="status"
          aria-live="polite"
          data-testid="sandbox-zero-guard"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#D97706] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E] sm:text-sm"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]"
            aria-hidden="true"
          />
          <p>
            <strong>All-zero guard active:</strong> All five weights are set to
            0. To avoid undefined scores, rankings temporarily fall back to the
            official default weights until at least one slider is above 0.
          </p>
        </div>
      )}

      {/* Sliders Grid */}
      <div
        data-print-hide="true"
        className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5"
      >
        {FACTOR_ORDER.map((key) => {
          const spec = factorSpecByKey.get(key);
          const label = spec?.name ?? key;
          const rationale = spec?.rationale ?? "";
          const normalized = normalizedWeights[key];

          return (
            <div
              key={key}
              className="rounded-xl border border-slate-200 bg-slate-50 p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <label
                  htmlFor={`sandbox-slider-${key}`}
                  className="text-xs font-bold text-[#0F172A]"
                >
                  <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded bg-[#0F172A] font-mono text-[11px] font-bold text-white">
                    {key}
                  </span>
                  {label}
                </label>
              </div>

              <div className="mt-2 flex items-center justify-between text-xs text-slate-600">
                <span>
                  Input:{" "}
                  <strong className="font-mono text-slate-900">
                    {sliderWeights[key]}
                  </strong>
                </span>
                <span
                  data-testid={`sandbox-norm-${key}`}
                  className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#0F172A] ring-1 ring-slate-200"
                >
                  {normalized.toFixed(2)}
                </span>
              </div>

              <div className="mt-1 flex min-h-[44px] items-center">
                <input
                  id={`sandbox-slider-${key}`}
                  data-testid={`sandbox-slider-${key}`}
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={sliderWeights[key]}
                  aria-valuetext={`${sliderWeights[key]} raw weight, normalized ${normalized.toFixed(2)}`}
                  onChange={(event) => handleSliderChange(key, event.target.value)}
                  className="h-2 w-full cursor-pointer accent-[#0F172A]"
                />
              </div>

              {rationale && (
                <p className="mt-1 text-[11px] leading-snug text-slate-500">
                  {rationale}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Print-safe active weight summary */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
        <span className="font-mono">
          Active weights:{" "}
          {FACTOR_ORDER.map(
            (key) => `${key}=${normalizedWeights[key].toFixed(2)}`
          ).join(" · ")}{" "}
          (sum=
          {FACTOR_ORDER.reduce(
            (acc, key) => acc + normalizedWeights[key],
            0
          ).toFixed(2)}
          , raw input={rawSum})
        </span>
        <span className="font-semibold text-[#0F172A]">
          {allZero
            ? "Previewing official weights (all-zero guard)"
            : isOfficial
              ? "Official baseline active"
              : `${shiftedCount} role${shiftedCount === 1 ? "" : "s"} shifted rank or tier`}
        </span>
      </div>

      {/* Green Guardrail Rules */}
      <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#065F46]">
          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Deterministic Tier Guardrail Rules</span>
        </div>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-emerald-950">
          {formula.guardrail_rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </div>

      {/* Live Re-ranked Table */}
      <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200">
        <table
          data-testid="sandbox-ranking-table"
          className="w-full min-w-[760px] border-collapse text-left text-xs sm:text-sm"
        >
          <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <tr className="border-b border-slate-200">
              <th scope="col" className="px-3 py-3">
                Rank
              </th>
              <th scope="col" className="px-3 py-3">
                Delta
              </th>
              <th scope="col" className="px-3 py-3">
                Graduate Role
              </th>
              <th scope="col" className="px-3 py-3 text-right">
                Official
              </th>
              <th scope="col" className="px-3 py-3 text-right">
                Sandbox
              </th>
              <th scope="col" className="px-3 py-3">
                Tier &amp; Guardrail
              </th>
              {FACTOR_ORDER.map((key) => (
                <th key={key} scope="col" className="px-2 py-3 text-right">
                  {key}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {simulatedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={11}
                  className="px-4 py-6 text-center text-sm text-slate-500"
                >
                  No scored graduate roles are available yet.
                </td>
              </tr>
            ) : (
              simulatedRows.map((entry) => {
                const { role, simulatedRank, simulatedScore, simulatedTier, rankDelta } =
                  entry;
                const tierChanged = simulatedTier !== role.tier;
                const deltaLabel =
                  rankDelta > 0 ? `+${rankDelta}` : `${rankDelta}`;
                const deltaClass =
                  rankDelta > 0
                    ? "bg-emerald-50 text-[#065F46] border-emerald-200"
                    : rankDelta < 0
                      ? "bg-red-50 text-[#991B1B] border-red-200"
                      : "bg-slate-100 text-slate-600 border-slate-200";

                return (
                  <tr
                    key={role.node_id}
                    data-testid={`sandbox-row-${role.node_id}`}
                    className="transition hover:bg-slate-50/70"
                  >
                    <td className="px-3 py-2.5 font-mono text-xs font-bold tabular-nums text-[#0F172A]">
                      #{simulatedRank}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        data-testid={`sandbox-delta-${role.node_id}`}
                        className={`inline-flex min-w-[36px] justify-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${deltaClass}`}
                      >
                        {deltaLabel}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="block font-semibold text-[#0F172A]">
                        {role.title}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        Official #{role.official_rank}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-slate-600">
                      {role.momentum_score.toFixed(2)}
                    </td>
                    <td
                      data-testid={`sandbox-score-${role.node_id}`}
                      className="px-3 py-2.5 text-right font-mono text-sm font-bold tabular-nums text-[#0F172A]"
                    >
                      {simulatedScore.toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-col items-start gap-1">
                        <MomentumBadge
                          tier={simulatedTier}
                          lowConfidenceWarning={role.low_confidence_warning}
                        />
                        {tierChanged && (
                          <span className="text-[11px] font-semibold text-slate-700">
                            Shift: {TIER_CONFIG[role.tier].label.split(" ")[0]} →{" "}
                            {TIER_CONFIG[simulatedTier].label.split(" ")[0]}
                          </span>
                        )}
                        {entry.guardrailTriggered && (
                          <span
                            data-testid={`sandbox-guardrail-${role.node_id}`}
                            className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#92400E]"
                          >
                            <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                            Green Guardrail Active (G &lt;{" "}
                            {formula.thresholds.green_growth_min.toFixed(0)})
                          </span>
                        )}
                      </div>
                    </td>
                    {FACTOR_ORDER.map((key) => (
                      <td
                        key={key}
                        className="px-2 py-2.5 text-right font-mono text-xs tabular-nums text-slate-600"
                      >
                        {getFactorScore(role, key).toFixed(1)}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
