"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Calculator,
  Clock,
  ExternalLink,
  IndianRupee,
  Loader2,
  MapPin,
} from "lucide-react";
import type { RoiPrintSnapshot } from "@/components/PrintCareerPlan";
import { ApiClientError, calculateNodeRoi } from "@/lib/api";
import type {
  RoiCalculateResponse,
  RoiProfileItem,
  RoiTierKey,
} from "@/types/api";

export interface RoiCalculatorTabProps {
  nodeId: string;
  nodeTitle: string;
  roiProfiles: RoiProfileItem[];
  detailLoading: boolean;
  detailError: string | null;
  onRetryDetail: () => void;
  onRoiResultMockChange?: (hasMockData: boolean) => void;
  onRoiSnapshotChange?: (snapshot: RoiPrintSnapshot) => void;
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

function formatPaybackDuration(months: number): string {
  if (months === 0) {
    return "0 mos (Immediate)";
  }
  if (months < 12) {
    return `${months} ${months === 1 ? "mo" : "mos"}`;
  }
  const years = (months / 12).toFixed(1);
  return `${months} mos (${years} yrs)`;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Unable to compute ROI payback right now. Please try again.";
}

export function RoiCalculatorTab({
  nodeId,
  nodeTitle,
  roiProfiles,
  detailLoading,
  detailError,
  onRetryDetail,
  onRoiResultMockChange,
  onRoiSnapshotChange,
}: RoiCalculatorTabProps) {
  const [selectedTier, setSelectedTier] = useState<RoiTierKey | null>(
    roiProfiles[0]?.tier_key ?? null
  );
  const effectiveTier: RoiTierKey =
    selectedTier && roiProfiles.some((p) => p.tier_key === selectedTier)
      ? selectedTier
      : (roiProfiles[0]?.tier_key ?? "govt");
  const [customTuitionInput, setCustomTuitionInput] = useState<string>("");
  const [monthlyLivingCostInput, setMonthlyLivingCostInput] =
    useState<string>("8000");
  const [savingsRateInput, setSavingsRateInput] = useState<string>("30");

  const [calculating, setCalculating] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [result, setResult] = useState<RoiCalculateResponse | null>(null);

  const requestControllerRef = useRef<AbortController | null>(null);
  const initialAutoCalculatedNodeRef = useRef<string | null>(null);

  const tierSelectId = useId();
  const customTuitionId = useId();
  const livingCostId = useId();
  const savingsRateId = useId();

  useEffect(() => {
    return () => {
      requestControllerRef.current?.abort();
      onRoiResultMockChange?.(false);
    };
  }, [onRoiResultMockChange]);

  const runCalculation = useCallback(
    async (params: {
      tierKey: RoiTierKey;
      customTuitionInr: number | null;
      monthlyLivingCostInr: number;
      savingsRatePct: number;
    }) => {
      requestControllerRef.current?.abort();
      const controller = new AbortController();
      requestControllerRef.current = controller;

      setCalculating(true);
      setCalcError(null);

      try {
        const response = await calculateNodeRoi(
          {
            node_id: nodeId,
            tier_key: params.tierKey,
            custom_tuition_inr: params.customTuitionInr,
            monthly_living_cost_inr: params.monthlyLivingCostInr,
            savings_rate_pct: params.savingsRatePct,
          },
          controller.signal
        );
        if (controller.signal.aborted) {
          return;
        }
        setResult(response);
        onRoiResultMockChange?.(response.has_mock_data || response.is_mock);
        onRoiSnapshotChange?.({
          nodeId,
          result: response,
          monthlyLivingCostInr: params.monthlyLivingCostInr,
          savingsRatePct: params.savingsRatePct,
          customTuitionInr: params.customTuitionInr,
        });
      } catch (error: unknown) {
        if (controller.signal.aborted) {
          return;
        }
        setCalcError(getErrorMessage(error));
      } finally {
        if (!controller.signal.aborted) {
          setCalculating(false);
        }
      }
    },
    [nodeId, onRoiResultMockChange, onRoiSnapshotChange]
  );

  useEffect(() => {
    if (
      detailLoading ||
      detailError !== null ||
      roiProfiles.length === 0 ||
      initialAutoCalculatedNodeRef.current === nodeId
    ) {
      return;
    }
    initialAutoCalculatedNodeRef.current = nodeId;
    void runCalculation({
      tierKey: roiProfiles[0].tier_key,
      customTuitionInr: null,
      monthlyLivingCostInr: 8000,
      savingsRatePct: 30,
    });
  }, [detailLoading, detailError, nodeId, roiProfiles, runCalculation]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (roiProfiles.length === 0) {
      return;
    }

    const trimmedTuition = customTuitionInput.trim();
    let parsedCustomTuition: number | null = null;
    if (trimmedTuition.length > 0) {
      const candidate = Number(trimmedTuition);
      if (
        !Number.isFinite(candidate) ||
        !Number.isInteger(candidate) ||
        candidate < 0 ||
        candidate > 50000000
      ) {
        setValidationError(
          "Custom tuition must be a whole number of INR (0 or greater)."
        );
        return;
      }
      parsedCustomTuition = candidate;
    }

    const trimmedLiving = monthlyLivingCostInput.trim();
    const parsedLiving = trimmedLiving.length === 0 ? 0 : Number(trimmedLiving);
    if (
      !Number.isFinite(parsedLiving) ||
      !Number.isInteger(parsedLiving) ||
      parsedLiving < 0 ||
      parsedLiving > 500000
    ) {
      setValidationError(
        "Monthly living cost must be a whole number between 0 and 5,00,000 INR."
      );
      return;
    }

    const parsedSavings = Number(savingsRateInput.trim());
    if (
      !Number.isFinite(parsedSavings) ||
      parsedSavings < 1 ||
      parsedSavings > 100
    ) {
      setValidationError("Savings rate must be between 1% and 100%.");
      return;
    }

    setValidationError(null);
    void runCalculation({
      tierKey: effectiveTier,
      customTuitionInr: parsedCustomTuition,
      monthlyLivingCostInr: parsedLiving,
      savingsRatePct: parsedSavings,
    });
  };

  if (detailLoading) {
    return (
      <div className="space-y-3" aria-busy="true">
        <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
        <div className="h-44 w-full animate-pulse rounded-xl bg-slate-100" />
        <div className="h-32 w-full animate-pulse rounded-xl bg-slate-100" />
      </div>
    );
  }

  if (detailError) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
        <p className="font-semibold">
          Unable to load ROI &amp; salary benchmarks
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
    );
  }

  if (roiProfiles.length === 0) {
    return (
      <section
        aria-label="ROI profiles empty state"
        data-testid="roi-empty-state"
        className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700"
      >
        <div className="flex items-start gap-2.5">
          <Calculator
            className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"
            aria-hidden="true"
          />
          <div>
            <h3 className="text-sm font-bold text-[#0F172A]">
              No ROI &amp; Payback Profile Available
            </h3>
            <p className="mt-1 leading-relaxed text-slate-600">
              <strong>{nodeTitle}</strong> does not have verified tuition or
              entry-level salary bands attached yet. Select a degree or job role
              node (such as <em>Data Analyst</em> or <em>B.Tech / B.E.</em>) to
              model months-to-payback.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const activeProfile =
    roiProfiles.find((profile) => profile.tier_key === effectiveTier) ??
    roiProfiles[0];

  return (
    <div className="space-y-5" data-testid="roi-calculator-tab">
      {/* Interactive ROI & Payback Calculator Form */}
      <section
        aria-labelledby="roi-calculator-heading"
        data-testid="roi-calculator-section"
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h3
            id="roi-calculator-heading"
            className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
          >
            <Calculator
              className="h-3.5 w-3.5 text-sky-700"
              aria-hidden="true"
            />
            <span>ROI &amp; Payback Calculator</span>
          </h3>
          {activeProfile.is_mock && (
            <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
              DEMO BASELINE
            </span>
          )}
        </div>

        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          Model total INR outlay (tuition + living cost over{" "}
          <strong>{formatDuration(activeProfile.duration_months)}</strong>)
          against verified P25 / Median / P75 entry salaries.
        </p>

        <form onSubmit={handleSubmit} className="mt-3.5 space-y-3" noValidate>
          <div>
            <label
              htmlFor={tierSelectId}
              className="block text-[11px] font-semibold text-slate-700"
            >
              Education / Upskilling Tier
            </label>
            <select
              id={tierSelectId}
              value={effectiveTier}
              onChange={(event) => {
                setSelectedTier(event.target.value as RoiTierKey);
                setValidationError(null);
              }}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            >
              {roiProfiles.map((profile) => (
                <option key={profile.tier_key} value={profile.tier_key}>
                  {profile.tier_label} ({formatInr(profile.tuition_min_inr)} –{" "}
                  {formatInr(profile.tuition_max_inr)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor={customTuitionId}
                className="block text-[11px] font-semibold text-slate-700"
              >
                Custom Tuition (INR, optional)
              </label>
              <input
                id={customTuitionId}
                type="number"
                min={0}
                max={50000000}
                step={1000}
                value={customTuitionInput}
                onChange={(event) => setCustomTuitionInput(event.target.value)}
                placeholder={`Midpoint: ${formatInr(
                  Math.round(
                    (activeProfile.tuition_min_inr +
                      activeProfile.tuition_max_inr) /
                      2
                  )
                )}`}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
              <span className="mt-0.5 block text-[10px] text-slate-500">
                Enter <code>0</code> for 100% scholarship; blank uses tier
                midpoint.
              </span>
            </div>

            <div>
              <label
                htmlFor={livingCostId}
                className="block text-[11px] font-semibold text-slate-700"
              >
                Monthly Living Cost (INR)
              </label>
              <input
                id={livingCostId}
                type="number"
                min={0}
                max={500000}
                step={500}
                value={monthlyLivingCostInput}
                onChange={(event) =>
                  setMonthlyLivingCostInput(event.target.value)
                }
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
              <span className="mt-0.5 block text-[10px] text-slate-500">
                Applied across {activeProfile.duration_months} months.
              </span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label
                htmlFor={savingsRateId}
                className="block text-[11px] font-semibold text-slate-700"
              >
                Post-Placement Savings Rate (%)
              </label>
              <span className="font-mono text-xs font-bold text-[#0F172A]">
                {savingsRateInput || "—"}%
              </span>
            </div>
            <div className="mt-1 flex items-center gap-3">
              <input
                type="range"
                aria-label="Post-placement savings rate slider"
                min={1}
                max={100}
                step={1}
                value={
                  Number.isFinite(Number(savingsRateInput))
                    ? Math.min(100, Math.max(1, Number(savingsRateInput)))
                    : 30
                }
                onChange={(event) => setSavingsRateInput(event.target.value)}
                className="h-2 flex-1 cursor-pointer accent-[#0F172A]"
              />
              <input
                id={savingsRateId}
                type="number"
                min={1}
                max={100}
                step={1}
                value={savingsRateInput}
                onChange={(event) => setSavingsRateInput(event.target.value)}
                className="min-h-[44px] w-20 rounded-lg border border-slate-300 bg-white px-2.5 text-center font-mono text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
          </div>

          {validationError && (
            <p
              role="alert"
              data-testid="roi-validation-error"
              className="flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-[#991B1B]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{validationError}</span>
            </p>
          )}

          {calcError && (
            <p
              role="alert"
              data-testid="roi-calc-error"
              className="flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-[#991B1B]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{calcError}</span>
            </p>
          )}

          <button
            type="submit"
            disabled={calculating}
            data-testid="roi-calculate-button"
            className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-4 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            {calculating ? (
              <>
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
                <span>Calculating Payback...</span>
              </>
            ) : (
              <>
                <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Calculate Payback</span>
              </>
            )}
          </button>
        </form>

        {/* Computed Payback Result Card */}
        {result && (
          <div
            data-testid="roi-calculation-result"
            className="mt-4 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div>
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Estimated Median Payback
                </span>
                <span
                  data-testid="roi-payback-median"
                  className="font-mono text-base font-bold text-[#0F172A]"
                >
                  {formatPaybackDuration(result.payback_months_median)}
                </span>
              </div>

              {result.is_mock && (
                <span className="inline-flex items-center gap-1 rounded border border-[#D97706] bg-[#FFFBEB] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#92400E]">
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  <span>DEMO DATA</span>
                </span>
              )}
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg bg-slate-50 p-2">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Tuition Used
                </span>
                <span
                  data-testid="roi-tuition-used"
                  className="mt-0.5 block font-mono font-bold text-[#0F172A]"
                >
                  {formatInr(result.tuition_used_inr)}
                </span>
              </div>

              <div className="rounded-lg bg-slate-50 p-2">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Total Outlay
                </span>
                <span
                  data-testid="roi-total-outlay"
                  className="mt-0.5 block font-mono font-bold text-[#0F172A]"
                >
                  {formatInr(result.total_outlay_inr)}
                </span>
              </div>

              <div className="rounded-lg bg-slate-50 p-2">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Median Entry Salary
                </span>
                <span className="mt-0.5 block font-mono font-bold text-[#065F46]">
                  {formatLpa(result.entry_salary_median_inr)}
                </span>
              </div>

              <div className="rounded-lg bg-slate-50 p-2">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Est. Monthly Savings
                </span>
                <span
                  data-testid="roi-monthly-savings"
                  className="mt-0.5 block font-mono font-bold text-[#065F46]"
                >
                  {formatInr(result.estimated_monthly_savings_inr)}/mo
                </span>
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-center font-mono text-[11px]">
              <div>
                <span className="block font-sans text-[10px] font-semibold text-slate-500">
                  P25 (Slow)
                </span>
                <strong
                  data-testid="roi-payback-p25"
                  className="text-slate-900"
                >
                  {result.payback_months_p25} mos
                </strong>
              </div>
              <div>
                <span className="block font-sans text-[10px] font-semibold text-slate-500">
                  Median
                </span>
                <strong className="text-[#065F46]">
                  {result.payback_months_median} mos
                </strong>
              </div>
              <div>
                <span className="block font-sans text-[10px] font-semibold text-slate-500">
                  P75 (Fast)
                </span>
                <strong
                  data-testid="roi-payback-p75"
                  className="text-slate-900"
                >
                  {result.payback_months_p75} mos
                </strong>
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>Collected: {result.collected_at}</span>
              <a
                href={result.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#0F172A] underline underline-offset-2 hover:text-sky-700"
              >
                <span>ROI Source</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          </div>
        )}
      </section>

      {/* Verified INR Tuition & Entry Salary Profiles Reference */}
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
          {roiProfiles.map((profile) => (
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
                    <span>{formatDuration(profile.duration_months)}</span>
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
                  <strong>{formatLpa(profile.entry_salary_p25_inr)}</strong>
                </span>
                <span>
                  Median:{" "}
                  <strong>{formatLpa(profile.entry_salary_median_inr)}</strong>
                </span>
                <span>
                  P75:{" "}
                  <strong>{formatLpa(profile.entry_salary_p75_inr)}</strong>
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
    </div>
  );
}
