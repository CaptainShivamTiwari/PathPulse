"use client";

import { useMemo } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TooltipContentProps } from "recharts";
import {
  AlertCircle,
  BarChart3,
  Calendar,
  ExternalLink,
  Info,
} from "lucide-react";
import type { NodeForecastResponse } from "@/types/api";

export interface DemandForecastChartProps {
  forecast: NodeForecastResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

interface ForecastChartDatum {
  period_year: number;
  isForecast: boolean;
  demandIndex: number;
  historicalIndex: number | null;
  forecastIndex: number | null;
  ciLower: number | null;
  ciUpper: number | null;
  ciRange: [number, number] | null;
}

function isChartDatum(value: unknown): value is ForecastChartDatum {
  return (
    typeof value === "object" &&
    value !== null &&
    "period_year" in value &&
    "demandIndex" in value &&
    "isForecast" in value
  );
}

function formatModelLabel(modelType: string | null): string {
  if (!modelType) {
    return "Observed Series Only";
  }
  if (modelType === "ridge_linear_v1") {
    return "Ridge Regression (ridge_linear_v1)";
  }
  return modelType;
}

function ForecastTooltip({ active, payload }: TooltipContentProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const rawPayload: unknown = payload[0]?.payload;
  if (!isChartDatum(rawPayload)) {
    return null;
  }

  return (
    <div
      role="status"
      className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2.5 text-xs shadow-lg backdrop-blur-xs"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono font-bold text-[#0F172A]">
          {rawPayload.period_year}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
            rawPayload.isForecast
              ? "bg-sky-100 text-sky-900"
              : "bg-blue-100 text-blue-900"
          }`}
        >
          {rawPayload.isForecast ? "Projected (Ridge)" : "Observed"}
        </span>
      </div>

      <p className="mt-1.5 text-slate-700">
        Demand Index:{" "}
        <strong className="font-mono font-bold text-[#0F172A]">
          {rawPayload.demandIndex.toFixed(1)}
        </strong>
      </p>

      {rawPayload.isForecast &&
        rawPayload.ciLower !== null &&
        rawPayload.ciUpper !== null && (
          <p className="mt-0.5 font-mono text-[11px] text-sky-900">
            95% CI: [{rawPayload.ciLower.toFixed(1)} –{" "}
            {rawPayload.ciUpper.toFixed(1)}]
          </p>
        )}
    </div>
  );
}

export function DemandForecastChart({
  forecast,
  loading,
  error,
  onRetry,
}: DemandForecastChartProps) {
  const { chartData, lastHistoricalYear, hasForecastSeries } = useMemo(() => {
    if (!forecast || forecast.points.length === 0) {
      return {
        chartData: [] as ForecastChartDatum[],
        lastHistoricalYear: null as number | null,
        hasForecastSeries: false,
      };
    }

    const sortedPoints = [...forecast.points].sort((a, b) =>
      a.period_year !== b.period_year
        ? a.period_year - b.period_year
        : Number(a.is_forecast) - Number(b.is_forecast)
    );

    const historicalPoints = sortedPoints.filter((pt) => !pt.is_forecast);
    const forecastPoints = sortedPoints.filter((pt) => pt.is_forecast);
    const lastHistorical =
      historicalPoints.length > 0
        ? historicalPoints[historicalPoints.length - 1]
        : null;
    const canPlotForecast =
      forecast.forecast_available && forecastPoints.length > 0;

    const data: ForecastChartDatum[] = sortedPoints.map((pt) => {
      const isBridgeYear =
        canPlotForecast &&
        !pt.is_forecast &&
        lastHistorical !== null &&
        pt.period_year === lastHistorical.period_year;

      let ciRange: [number, number] | null = null;
      if (
        canPlotForecast &&
        pt.is_forecast &&
        pt.ci_lower !== null &&
        pt.ci_upper !== null
      ) {
        ciRange = [pt.ci_lower, pt.ci_upper];
      } else if (isBridgeYear) {
        ciRange = [pt.demand_index, pt.demand_index];
      }

      return {
        period_year: pt.period_year,
        isForecast: pt.is_forecast,
        demandIndex: pt.demand_index,
        historicalIndex: pt.is_forecast ? null : pt.demand_index,
        forecastIndex: pt.is_forecast
          ? pt.demand_index
          : isBridgeYear
            ? pt.demand_index
            : null,
        ciLower: pt.ci_lower,
        ciUpper: pt.ci_upper,
        ciRange,
      };
    });

    return {
      chartData: data,
      lastHistoricalYear: lastHistorical?.period_year ?? null,
      hasForecastSeries: canPlotForecast,
    };
  }, [forecast]);

  if (loading) {
    return (
      <div
        aria-busy="true"
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
      >
        <div className="h-4 w-44 animate-pulse rounded bg-slate-200" />
        <div className="mt-3 h-52 w-full animate-pulse rounded-xl bg-slate-200/70" />
        <div className="mt-3 h-10 w-full animate-pulse rounded-lg bg-slate-200/60" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Unable to load demand forecast</p>
            <p className="mt-0.5">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-2 inline-flex min-h-[36px] cursor-pointer items-center rounded-lg border border-amber-300 bg-white px-2.5 font-semibold text-amber-900 hover:bg-amber-100"
            >
              Retry Forecast
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!forecast || chartData.length === 0) {
    return (
      <div
        data-testid="forecast-unavailable-note"
        className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600"
      >
        <Info
          className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"
          aria-hidden="true"
        />
        <p className="leading-relaxed">
          No historical demand time-series is attached to this node. Annual
          hiring curves and 3-year Ridge forecasts are published for core
          career roles and specializations.
        </p>
      </div>
    );
  }

  return (
    <section
      aria-labelledby="demand-forecast-heading"
      data-testid="demand-forecast-section"
      className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id="demand-forecast-heading"
          className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
        >
          <BarChart3 className="h-3.5 w-3.5 text-sky-700" aria-hidden="true" />
          <span>Demand Trend &amp; 3-Year Forecast</span>
        </h3>
        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
          {forecast.unit}
        </span>
      </div>

      {!forecast.forecast_available && (
        <div
          data-testid="forecast-insufficient-sample"
          className="mt-2.5 flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900"
        >
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {forecast.limitation_note ||
              "Forecast omitted: fewer than 4 historical data points available."}
          </span>
        </div>
      )}

      <div
        className="mt-3 h-[250px] w-full"
        role="img"
        aria-label={`Demand index chart for ${forecast.node_id} across ${chartData.length} annual points`}
      >
        <ResponsiveContainer width="100%" height="100%" minWidth={220}>
          <ComposedChart
            data={chartData}
            margin={{ top: 18, right: 12, left: 0, bottom: 4 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
            <XAxis
              dataKey="period_year"
              tick={{ fontSize: 11, fill: "#475569" }}
              tickLine={false}
              axisLine={{ stroke: "#CBD5E1" }}
            />
            <YAxis
              width={40}
              tick={{ fontSize: 11, fill: "#475569" }}
              tickLine={false}
              axisLine={{ stroke: "#CBD5E1" }}
              domain={["auto", "auto"]}
            />
            <Tooltip content={ForecastTooltip} />
            <Legend
              wrapperStyle={{ fontSize: "11px", paddingTop: "6px" }}
              iconSize={10}
            />

            {hasForecastSeries && lastHistoricalYear !== null && (
              <ReferenceLine
                x={lastHistoricalYear}
                stroke="#64748B"
                strokeDasharray="3 3"
                label={{
                  value: "Forecast Start",
                  position: "top",
                  fill: "#475569",
                  fontSize: 10,
                }}
              />
            )}

            {hasForecastSeries && (
              <Area
                type="monotone"
                dataKey="ciRange"
                name="95% Confidence Interval"
                fill="#38BDF8"
                fillOpacity={0.2}
                stroke="none"
                connectNulls={false}
                isAnimationActive={false}
              />
            )}

            <Line
              type="monotone"
              dataKey="historicalIndex"
              name="Historical (Observed)"
              stroke="#2563EB"
              strokeWidth={2.5}
              dot={{ r: 4, fill: "#2563EB", strokeWidth: 0 }}
              activeDot={{ r: 5 }}
              connectNulls={false}
              isAnimationActive={false}
            />

            {hasForecastSeries && (
              <Line
                type="monotone"
                dataKey="forecastIndex"
                name="Ridge Forecast (Max 3-Yr)"
                stroke="#0284C7"
                strokeWidth={2.5}
                strokeDasharray="6 4"
                dot={{
                  r: 4,
                  fill: "#FFFFFF",
                  stroke: "#0284C7",
                  strokeWidth: 2,
                }}
                activeDot={{ r: 5 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Transparent ML Provenance Footer */}
      <div
        data-testid="forecast-provenance-footer"
        className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-700"
      >
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Model
            </span>
            <span className="font-mono font-semibold text-slate-900">
              {formatModelLabel(forecast.model_type)}
            </span>
          </div>
          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Sample Size
            </span>
            <span className="font-mono font-semibold text-slate-900">
              n = {forecast.sample_size} yrs
            </span>
          </div>
          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Backtest Error
            </span>
            <span className="font-mono font-semibold text-slate-900">
              {forecast.backtest_mape !== null
                ? `MAPE: ${forecast.backtest_mape.toFixed(2)}%`
                : "N/A"}
            </span>
          </div>
        </div>

        <p className="leading-relaxed text-slate-600">
          {forecast.limitation_note}
        </p>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1">
            <Calendar className="h-3 w-3 text-slate-400" aria-hidden="true" />
            <span>Collected: {forecast.collected_at}</span>
          </span>
          <a
            href={forecast.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-[#0F172A] underline underline-offset-2 hover:text-sky-700"
          >
            <span>Series Source</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}
