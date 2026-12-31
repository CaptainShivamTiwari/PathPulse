"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Database,
  Loader2,
  Printer,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { DemoDataBanner } from "@/components/DemoDataBanner";
import { OfflineBanner } from "@/components/OfflineBanner";
import { BacktestScorecardTable } from "@/components/methodology/BacktestScorecardTable";
import { SourceAuthoritiesDirectory } from "@/components/methodology/SourceAuthoritiesDirectory";
import { WeightSandboxSection } from "@/components/methodology/WeightSandboxSection";
import {
  ApiClientError,
  COLD_START_RETRY_DELAY_MS,
  COLD_START_WINDOW_MS,
  fetchMethodology,
  isBrowserOffline,
  isColdStartRetryableError,
} from "@/lib/api";
import type { MethodologyResponse } from "@/types/api";

const WAKING_BANNER_DELAY_MS = 4_000;

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const timerId = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timerId);
      resolve(false);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Unable to load methodology metrics from PathPulse API.";
}

function formatDateTimeUtc(isoValue: string | null): string {
  if (!isoValue) {
    return "Not yet recorded";
  }
  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) {
    return isoValue;
  }
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function resolveProvisionalFields(data: MethodologyResponse | null): string[] {
  if (!data) {
    return [];
  }
  const flags = data.health.mock_table_flags;
  const fields: string[] = [];
  if (flags.nodes) fields.push("Nodes");
  if (flags.edges) fields.push("Edges");
  if (flags.roi_profiles) fields.push("ROI Profiles");
  if (flags.market_scores) fields.push("Market Momentum Scores");
  if (flags.demand_timeseries) fields.push("Demand Time-Series");
  if (flags.knowledge_chunks) fields.push("RAG Knowledge Chunks");
  if (data.sources.some((source) => source.is_mock)) {
    fields.push("Source Authorities");
  }
  return fields;
}

export function MethodologyView() {
  const [data, setData] = useState<MethodologyResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [waking, setWaking] = useState<boolean>(false);
  const [wakeStartedAt, setWakeStartedAt] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const handleRetry = useCallback(() => {
    setLoading(true);
    setWaking(false);
    setWakeStartedAt(null);
    setError(null);
    setReloadNonce((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const startedAt = Date.now();
    let enteredWaking = false;

    const wakingTimer = window.setTimeout(() => {
      if (!controller.signal.aborted && !enteredWaking && !isBrowserOffline()) {
        enteredWaking = true;
        setNowMs(Date.now());
        setWaking(true);
        setWakeStartedAt(startedAt);
      }
    }, WAKING_BANNER_DELAY_MS);

    const loadMethodology = async () => {
      try {
        while (!controller.signal.aborted) {
          try {
            const payload = await fetchMethodology(controller.signal);
            if (controller.signal.aborted) {
              return;
            }
            window.clearTimeout(wakingTimer);
            setData(payload);
            setError(null);
            setLoading(false);
            setWaking(false);
            setWakeStartedAt(null);
            return;
          } catch (fetchError: unknown) {
            if (controller.signal.aborted) {
              return;
            }
            const elapsedMs = Date.now() - startedAt;
            const canRetry =
              isColdStartRetryableError(fetchError) &&
              elapsedMs < COLD_START_WINDOW_MS;

            if (!canRetry) {
              window.clearTimeout(wakingTimer);
              setError(formatErrorMessage(fetchError));
              setWaking(false);
              setWakeStartedAt(null);
              setLoading(false);
              return;
            }

            if (!enteredWaking) {
              enteredWaking = true;
              setNowMs(Date.now());
              setWaking(true);
              setWakeStartedAt(startedAt);
            }

            const remainingMs = Math.max(0, COLD_START_WINDOW_MS - elapsedMs);
            const delayMs = Math.min(COLD_START_RETRY_DELAY_MS, remainingMs);
            if (delayMs <= 0) {
              window.clearTimeout(wakingTimer);
              setError(formatErrorMessage(fetchError));
              setWaking(false);
              setWakeStartedAt(null);
              setLoading(false);
              return;
            }

            const shouldContinue = await sleepWithAbort(
              delayMs,
              controller.signal
            );
            if (!shouldContinue) {
              return;
            }
          }
        }
      } finally {
        window.clearTimeout(wakingTimer);
      }
    };

    void loadMethodology();

    return () => {
      window.clearTimeout(wakingTimer);
      controller.abort();
    };
  }, [reloadNonce]);

  useEffect(() => {
    if (!waking) {
      return;
    }
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [waking]);

  const elapsedSeconds =
    waking && wakeStartedAt !== null
      ? Math.max(0, Math.floor((nowMs - wakeStartedAt) / 1000))
      : 0;

  const provisionalFields = resolveProvisionalFields(data);
  const lastVerifiedDate = data?.health.last_etl_update
    ? data.health.last_etl_update.slice(0, 10)
    : null;

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F8FAFC] text-[#0F172A]">
      <a
        href="#main-content"
        data-print-hide="true"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#0F172A] focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:outline-2 focus:outline-offset-2 focus:outline-sky-400"
      >
        Skip to main content
      </a>
      {/* Sticky Top Header */}
      <header
        data-print-hide="true"
        className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur"
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/"
              data-testid="back-to-roadmap-link"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-900 transition hover:border-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Back to Roadmap</span>
            </Link>

            <div>
              <h1 className="text-base font-bold tracking-tight text-[#0F172A] sm:text-lg">
                Methodology &amp; Data Health
              </h1>
              <p className="hidden text-xs text-slate-600 sm:block">
                Glass-box formulas, live PostgreSQL metrics, backtests &amp; verified sources
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRetry}
              disabled={loading}
              aria-label="Refresh methodology metrics"
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900 transition hover:border-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 shrink-0 ${loading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              disabled={!data}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-slate-900 bg-[#0F172A] px-3.5 text-xs font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Print Summary</span>
            </button>
          </div>
        </div>
      </header>

      <OfflineBanner lastVerifiedDate={lastVerifiedDate} />
      <DemoDataBanner
        visible={data?.health.has_mock_data ?? false}
        provisionalFields={provisionalFields}
      />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-5 focus:outline-none sm:px-6 sm:py-6"
      >
        {/* Print-only title */}
        <div className="print-only hidden border-b border-slate-300 pb-3">
          <h1 className="text-xl font-bold text-[#0F172A]">
            PathPulse — Methodology &amp; Data Health Report
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            Generated: {formatDateTimeUtc(data?.generated_at ?? null)} · Formula{" "}
            {data?.formula.formula_version ?? "—"}
          </p>
        </div>

        {/* Loading / Cold-start waking state */}
        {loading && (
          <section
            aria-busy="true"
            aria-live="polite"
            data-testid={waking ? "methodology-waking" : "methodology-loading"}
            className={`rounded-2xl border p-6 shadow-xs ${
              waking
                ? "border-amber-300 bg-amber-50 text-amber-950"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Loader2
                  className={`mt-0.5 h-5 w-5 shrink-0 animate-spin ${
                    waking ? "text-amber-700" : "text-slate-500"
                  }`}
                  aria-hidden="true"
                />
                <div>
                  <h2 className="text-sm font-bold sm:text-base">
                    {waking
                      ? `Waking up live server... (${elapsedSeconds}s)`
                      : "Loading live methodology & data health metrics..."}
                  </h2>
                  <p className="mt-1 text-xs opacity-90 sm:text-sm">
                    {waking
                      ? "The free-tier backend may take up to 60 seconds after inactivity. We are retrying automatically."
                      : "Querying PostgreSQL counts, formula guardrails, holdout backtests, and verified sources."}
                  </p>
                </div>
              </div>

              {waking && (
                <button
                  type="button"
                  onClick={handleRetry}
                  className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-amber-400 bg-white px-3.5 text-xs font-semibold text-amber-950 hover:bg-amber-100"
                >
                  <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Retry Now</span>
                </button>
              )}
            </div>
          </section>
        )}

        {/* Error state */}
        {!loading && error && (
          <section
            role="alert"
            data-testid="methodology-error"
            className="rounded-2xl border border-red-200 bg-red-50 p-5 text-red-950"
          >
            <div className="flex items-start gap-3">
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0 text-red-700"
                aria-hidden="true"
              />
              <div>
                <h2 className="text-sm font-bold sm:text-base">
                  Could not load live methodology data
                </h2>
                <p className="mt-1 text-xs text-red-800 sm:text-sm">{error}</p>
                <button
                  type="button"
                  onClick={handleRetry}
                  className="mt-3 inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-red-300 bg-white px-3.5 text-xs font-semibold text-red-900 hover:bg-red-100"
                >
                  <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              </div>
            </div>
          </section>
        )}

        {!loading && !error && data && (
          <>
            {/* 1. Data Coverage & Freshness Summary */}
            <section
              aria-labelledby="data-health-heading"
              data-testid="data-health-section"
              className="print-section rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Database className="h-5 w-5 text-[#0F172A]" aria-hidden="true" />
                    <h2
                      id="data-health-heading"
                      className="text-lg font-bold tracking-tight text-[#0F172A]"
                    >
                      Live Data Coverage &amp; Freshness
                    </h2>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    Last ETL score run:{" "}
                    <strong data-testid="last-etl-update">
                      {formatDateTimeUtc(data.health.last_etl_update)}
                    </strong>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#059669] bg-[#ECFDF5] px-3 py-1 text-xs font-semibold text-[#065F46]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      DB Connected · pgvector{" "}
                      {data.health.pgvector_enabled ? "Enabled" : "Missing"}
                    </span>
                  </span>

                  <span
                    data-testid="provenance-mock-badge"
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                      data.health.has_mock_data
                        ? "border-[#D97706] bg-[#FFFBEB] text-[#92400E]"
                        : "border-[#059669] bg-[#ECFDF5] text-[#065F46]"
                    }`}
                  >
                    {data.health.has_mock_data ? (
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {data.health.has_mock_data
                        ? "is_mock: true (Demo Data Present)"
                        : "is_mock: false (Verified Live)"}
                    </span>
                  </span>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Graph Nodes
                  </span>
                  <span
                    data-testid="count-nodes"
                    className="mt-1 block font-mono text-2xl font-bold tabular-nums text-[#0F172A]"
                  >
                    {data.health.counts.nodes}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-600">
                    {data.health.counts.student_nodes} student ·{" "}
                    {data.health.counts.graduate_nodes} graduate
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Graph Edges
                  </span>
                  <span
                    data-testid="count-edges"
                    className="mt-1 block font-mono text-2xl font-bold tabular-nums text-[#0F172A]"
                  >
                    {data.health.counts.edges}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-600">
                    {data.health.counts.roi_profiles} ROI profiles
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Scored Roles
                  </span>
                  <span
                    data-testid="count-scored-roles"
                    className="mt-1 block font-mono text-2xl font-bold tabular-nums text-[#0F172A]"
                  >
                    {data.health.counts.scored_roles}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-600">
                    {data.health.counts.demand_timeseries_rows} series rows
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    RAG Chunks
                  </span>
                  <span
                    data-testid="count-chunks"
                    className="mt-1 block font-mono text-2xl font-bold tabular-nums text-[#0F172A]"
                  >
                    {data.health.counts.knowledge_chunks}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-600">
                    {data.rag.embedding_dimension}-d pgvector HNSW
                  </span>
                </div>

                <div className="col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:col-span-1">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Authorities
                  </span>
                  <span
                    data-testid="count-sources"
                    className="mt-1 block font-mono text-2xl font-bold tabular-nums text-[#0F172A]"
                  >
                    {data.health.counts.manifest_sources}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-600">
                    {data.sources_origin === "manifest"
                      ? "From manifest JSON"
                      : "From DB URLs"}
                  </span>
                </div>
              </div>

              {/* Plain-English RAG Grounding & Refusal Policy */}
              <div
                data-testid="rag-policy-card"
                className="mt-4 rounded-xl border border-sky-200 bg-sky-50/70 p-4"
              >
                <div className="flex items-center gap-2 text-sm font-bold text-[#0F172A]">
                  <Sparkles className="h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
                  <span>AI Advisor Grounding &amp; Refusal Policy</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-sky-950 sm:text-sm">
                  {data.rag.refusal_policy_note}
                </p>
                <dl className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg bg-white/90 px-3 py-2 ring-1 ring-sky-200/80">
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                      Embedding Model
                    </dt>
                    <dd className="mt-0.5 font-mono font-bold text-[#0F172A]">
                      {data.rag.embedding_model} ({data.rag.embedding_dimension}-d)
                    </dd>
                  </div>
                  <div className="rounded-lg bg-white/90 px-3 py-2 ring-1 ring-sky-200/80">
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                      Similarity Gate
                    </dt>
                    <dd className="mt-0.5 font-mono font-bold text-[#0F172A]">
                      &ge; {data.rag.similarity_threshold.toFixed(2)} (top {data.rag.top_k_chunks})
                    </dd>
                  </div>
                  <div className="rounded-lg bg-white/90 px-3 py-2 ring-1 ring-sky-200/80">
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                      Synthesis Model
                    </dt>
                    <dd className="mt-0.5 font-mono font-bold text-[#0F172A]">
                      {data.rag.generation_model}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-white/90 px-3 py-2 ring-1 ring-sky-200/80">
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                      Cache Policy
                    </dt>
                    <dd className="mt-0.5 font-mono font-bold text-[#0F172A]">
                      {data.rag.cache_ttl_days}d TTL · Gate refusals uncached
                    </dd>
                  </div>
                </dl>
                <p className="mt-2.5 text-xs text-slate-700">
                  Verbatim refusal message:{" "}
                  <em className="font-medium text-[#0F172A]">
                    &ldquo;{data.rag.refusal_message}&rdquo;
                  </em>
                </p>
              </div>
            </section>

            {/* 2. Interactive Weight Sandbox */}
            <WeightSandboxSection formula={data.formula} roles={data.roles} />

            {/* 3. Backtest Accuracy Scorecard */}
            <BacktestScorecardTable
              forecast={data.forecast}
              summary={data.backtest_summary}
              historicalYearSpan={data.health.historical_year_span}
              roles={data.roles}
            />

            {/* 4. Verified Source Authorities Directory */}
            <SourceAuthoritiesDirectory
              sources={data.sources}
              origin={data.sources_origin}
            />
          </>
        )}
      </main>
    </div>
  );
}
