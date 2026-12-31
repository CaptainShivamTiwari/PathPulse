"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  ExternalLink,
  Info,
  X,
} from "lucide-react";
import { TIER_CONFIG, MomentumBadge } from "@/components/MomentumBadge";
import type {
  FactorKey,
  MarketScoreBreakdown,
  NodeDetailResponse,
} from "@/types/api";

export interface ScoreBreakdownModalProps {
  isOpen: boolean;
  nodeTitle: string;
  nodeId: string | null;
  detail: NodeDetailResponse | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onRetry: () => void;
  onSelectPivotNode: (nodeId: string) => void;
}

interface FactorDefinition {
  key: FactorKey;
  defaultName: string;
  defaultWeight: number;
  defaultRationale: string;
  extractScore: (score: MarketScoreBreakdown) => number;
}

const FACTOR_DEFINITIONS: readonly FactorDefinition[] = [
  {
    key: "G",
    defaultName: "Hiring Growth Velocity",
    defaultWeight: 0.3,
    defaultRationale:
      "3-year historical demand CAGR linearly normalized over [-10%, +25%].",
    extractScore: (s) => s.growth_score,
  },
  {
    key: "C",
    defaultName: "Supply / Competition Balance",
    defaultWeight: 0.25,
    defaultRationale:
      "Demand-to-supply ratio and relative 3-year growth balance.",
    extractScore: (s) => s.competition_score,
  },
  {
    key: "S",
    defaultName: "Entry Salary Trajectory",
    defaultWeight: 0.2,
    defaultRationale:
      "INR median entry salary benchmarked on 3–12 LPA + 3-year CAGR.",
    extractScore: (s) => s.salary_score,
  },
  {
    key: "A",
    defaultName: "Automation & Tooling Resilience",
    defaultWeight: 0.15,
    defaultRationale: "Task-level automation resistance percentage [0, 100].",
    extractScore: (s) => s.resilience_score,
  },
  {
    key: "D",
    defaultName: "Data Confidence & Freshness",
    defaultWeight: 0.1,
    defaultRationale:
      "Source diversity, sample depth, and 6-month freshness decay.",
    extractScore: (s) => s.confidence_score,
  },
];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatRawValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "—";
  }
  if (typeof value === "number") {
    return Number.isInteger(value) ? value.toLocaleString("en-IN") : value.toFixed(2);
  }
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  if (Array.isArray(value)) {
    return value.map((entry) => formatRawValue(entry)).join(" – ");
  }
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value);
}

function formatInputKey(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function ScoreBreakdownModal({
  isOpen,
  nodeTitle,
  nodeId,
  detail,
  loading,
  error,
  onClose,
  onRetry,
  onSelectPivotNode,
}: ScoreBreakdownModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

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
        onClose();
        return;
      }

      if (event.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) {
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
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

  if (!isOpen) {
    return null;
  }

  const score = detail?.market_score ?? null;
  const explanation = score?.explanation_json;
  const formulaText =
    typeof explanation?.formula === "string" && explanation.formula.trim()
      ? explanation.formula
      : "0.30*G + 0.25*C + 0.20*S + 0.15*A + 0.10*D";
  const compositeScore =
    typeof explanation?.composite_score === "number"
      ? explanation.composite_score
      : score?.momentum_score;

  const nestedRawInputs = isPlainRecord(explanation?.raw_inputs)
    ? explanation.raw_inputs
    : score?.raw_inputs;

  const tierVisual = score ? TIER_CONFIG[score.tier] : null;
  const headerAccentClass = tierVisual
    ? tierVisual.solidAccentClass
    : "bg-[#0F172A] text-white";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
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
        aria-labelledby="score-modal-title"
        aria-describedby="score-modal-subtitle"
        data-testid="score-breakdown-modal"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Modal Header */}
        <div
          className={`flex items-start justify-between gap-4 px-5 py-4 sm:px-6 ${headerAccentClass}`}
        >
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider opacity-90">
              How This Score Works — Hiring &amp; Growth Breakdown
            </p>
            <h2
              id="score-modal-title"
              className="mt-1 text-lg font-bold sm:text-xl"
            >
              {detail?.title ?? nodeTitle}
            </h2>
            <p
              id="score-modal-subtitle"
              className="mt-1 font-mono text-xs opacity-90"
            >
              {score
                ? `Formula ${score.formula_version}: ${formulaText}`
                : "Transparent weighted score breakdown"}
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close score breakdown modal"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-xl bg-white/15 text-white transition hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          {loading && (
            <div className="space-y-3 py-6" aria-busy="true">
              <div className="h-6 w-48 animate-pulse rounded bg-slate-200" />
              <div className="h-24 w-full animate-pulse rounded-xl bg-slate-100" />
              <div className="h-36 w-full animate-pulse rounded-xl bg-slate-100" />
            </div>
          )}

          {!loading && error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
                <div>
                  <p className="font-semibold">
                    Could not load Market Momentum breakdown
                  </p>
                  <p className="mt-1 text-xs text-red-800">{error}</p>
                  <button
                    type="button"
                    onClick={onRetry}
                    className="mt-3 inline-flex min-h-[44px] items-center rounded-lg border border-red-300 bg-white px-3 text-xs font-semibold text-red-900 hover:bg-red-100"
                  >
                    Retry{nodeId ? ` (${nodeId})` : ""}
                  </button>
                </div>
              </div>
            </div>
          )}

          {!loading && !error && !score && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              No precomputed Market Momentum score is attached to this node yet.
            </div>
          )}

          {!loading && !error && detail && score && (
            <>
              {/* Composite Summary Row */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <MomentumBadge
                  tier={score.tier}
                  score={compositeScore}
                  lowConfidenceWarning={score.low_confidence_warning}
                />

                <div className="text-right">
                  <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Hiring &amp; Growth Score
                  </span>
                  <span className="font-mono text-2xl font-bold tabular-nums text-[#0F172A]">
                    {(compositeScore ?? score.momentum_score).toFixed(2)}
                    <span className="text-sm font-medium text-slate-500">
                      {" "}
                      / 100
                    </span>
                  </span>
                </div>
              </div>

              {/* Low-Confidence Guardrail Notice */}
              {score.low_confidence_warning && (
                <div className="flex items-start gap-2.5 rounded-xl border border-[#D97706] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <p>
                    <strong>Limited Data Coverage:</strong> Data Confidence
                    score ({score.confidence_score.toFixed(1)}/100) is below
                    40.0. Interpret momentum projections cautiously until
                    additional public datasets are ingested.
                  </p>
                </div>
              )}

              {/* Mock Notice inside Modal */}
              {score.is_mock && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <p>
                    <strong>Provisional Demo Inputs:</strong> Underlying demand
                    and salary history inputs for this score are marked{" "}
                    <code>is_mock = true</code> pending full T-16 dataset
                    ingestion.
                  </p>
                </div>
              )}

              {/* 5 Sub-Score Progress Bars & Rationales */}
              <section aria-labelledby="subscores-heading" className="space-y-3">
                <h3
                  id="subscores-heading"
                  className="text-sm font-bold text-[#0F172A]"
                >
                  Weighted Sub-Scores (G, C, S, A, D)
                </h3>

                <div className="space-y-3">
                  {FACTOR_DEFINITIONS.map((def) => {
                    const factorObj = explanation?.factors?.[def.key];
                    const subScore =
                      typeof factorObj?.score === "number"
                        ? factorObj.score
                        : def.extractScore(score);
                    const weight =
                      typeof factorObj?.weight === "number"
                        ? factorObj.weight
                        : def.defaultWeight;
                    const name =
                      typeof factorObj?.name === "string"
                        ? factorObj.name
                        : def.defaultName;
                    const rationale =
                      typeof factorObj?.rationale === "string"
                        ? factorObj.rationale
                        : def.defaultRationale;

                    const clampedPct = Math.max(0, Math.min(100, subScore));
                    const factorRaw = isPlainRecord(nestedRawInputs)
                      ? nestedRawInputs[def.key]
                      : undefined;

                    return (
                      <div
                        key={def.key}
                        className="rounded-xl border border-slate-200 bg-white p-3.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-slate-900 font-mono text-xs font-bold text-white">
                              {def.key}
                            </span>
                            <span className="text-sm font-semibold text-slate-900">
                              {name}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                              {(weight * 100).toFixed(0)}% wt
                            </span>
                          </div>

                          <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                            {subScore.toFixed(1)} / 100
                          </span>
                        </div>

                        <div
                          className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100"
                          role="progressbar"
                          aria-label={`${name} score`}
                          aria-valuenow={Math.round(clampedPct)}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className="h-full rounded-full bg-[#0F172A] transition-all"
                            style={{ width: `${clampedPct}%` }}
                          />
                        </div>

                        <p className="mt-2 text-xs text-slate-600">
                          {rationale}
                        </p>

                        {isPlainRecord(factorRaw) &&
                          Object.keys(factorRaw).length > 0 && (
                            <dl className="mt-2.5 grid grid-cols-1 gap-1.5 rounded-lg bg-slate-50 p-2.5 text-[11px] sm:grid-cols-2">
                              {Object.entries(factorRaw).map(([k, v]) => (
                                <div
                                  key={k}
                                  className="flex items-center justify-between gap-2"
                                >
                                  <dt className="text-slate-500">
                                    {formatInputKey(k)}:
                                  </dt>
                                  <dd className="font-mono font-semibold text-slate-800">
                                    {formatRawValue(v)}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Red Tier / Adjacent Pivot Chips */}
              {(score.tier === "red" || detail.pivot_suggestions.length > 0) && (
                <section
                  aria-labelledby="pivots-heading"
                  className="rounded-xl border border-slate-200 bg-slate-50 p-4"
                >
                  <h3
                    id="pivots-heading"
                    className="text-xs font-bold uppercase tracking-wider text-slate-700"
                  >
                    Recommended Adjacent Pivots
                  </h3>
                  {detail.pivot_suggestions.length > 0 ? (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {detail.pivot_suggestions.map((pivot) => (
                        <button
                          key={pivot.node_id}
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectPivotNode(pivot.node_id);
                          }}
                          className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-900 transition hover:border-slate-900 hover:bg-slate-100"
                        >
                          <span>{pivot.title}</span>
                          {pivot.momentum_score !== null && (
                            <span className="font-mono text-[11px] text-slate-600">
                              {pivot.momentum_score.toFixed(1)}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1.5 text-xs text-slate-600">
                      Adjacent upskilling pivots will appear here when linked in
                      the role graph.
                    </p>
                  )}
                </section>
              )}

              {/* Provenance Footer */}
              <footer className="space-y-3 border-t border-slate-200 pt-4 text-xs text-slate-600">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" />
                      Collected: <strong>{score.collected_at}</strong>
                    </span>
                    <span>
                      Last Verified: <strong>{detail.last_verified}</strong>
                    </span>
                  </div>

                  <a
                    href={score.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-[#0F172A] transition hover:bg-slate-100"
                  >
                    <span>Primary Source</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </div>

                <div>
                  <Link
                    href="/methodology"
                    onClick={onClose}
                    data-testid="modal-methodology-link"
                    className="inline-flex min-h-[44px] items-center text-xs font-semibold text-sky-800 underline decoration-sky-300 underline-offset-2 transition hover:text-sky-950 hover:decoration-sky-700"
                  >
                    Explore full methodology &amp; weight sandbox &rarr;
                  </Link>
                </div>
              </footer>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
