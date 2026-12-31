"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Info, LineChart } from "lucide-react";
import type {
  MethodologyBacktestSummary,
  MethodologyForecastConfig,
  MethodologyRoleRow,
} from "@/types/api";

type SortColumn =
  | "title"
  | "sample_size"
  | "backtest_mape"
  | "latest_demand_index"
  | "forecast_end_index";

type SortDirection = "asc" | "desc";

export interface BacktestScorecardTableProps {
  forecast: MethodologyForecastConfig;
  summary: MethodologyBacktestSummary;
  historicalYearSpan: string | null;
  roles: readonly MethodologyRoleRow[];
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

function renderSortIcon(
  column: SortColumn,
  activeColumn: SortColumn,
  direction: SortDirection
) {
  if (activeColumn !== column) {
    return <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />;
  }
  return direction === "asc" ? (
    <ArrowUp className="h-3.5 w-3.5 shrink-0 text-[#0F172A]" aria-hidden="true" />
  ) : (
    <ArrowDown className="h-3.5 w-3.5 shrink-0 text-[#0F172A]" aria-hidden="true" />
  );
}

export function BacktestScorecardTable({
  forecast,
  summary,
  historicalYearSpan,
  roles,
}: BacktestScorecardTableProps) {
  const [sortColumn, setSortColumn] = useState<SortColumn>("backtest_mape");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");

  const handleSort = (column: SortColumn) => {
    if (sortColumn === column) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    setSortColumn(column);
    setSortDirection(column === "title" || column === "backtest_mape" ? "asc" : "desc");
  };

  const sortedRoles = useMemo(() => {
    const copy = [...roles];
    const dir = sortDirection === "asc" ? 1 : -1;

    copy.sort((a, b) => {
      if (sortColumn === "title") {
        return compareAscii(a.title, b.title) * dir;
      }

      const valA = a[sortColumn];
      const valB = b[sortColumn];
      if (valA === null && valB === null) {
        return compareAscii(a.node_id, b.node_id);
      }
      if (valA === null) {
        return 1;
      }
      if (valB === null) {
        return -1;
      }
      if (valA !== valB) {
        return (valA - valB) * dir;
      }
      return compareAscii(a.node_id, b.node_id);
    });

    return copy;
  }, [roles, sortColumn, sortDirection]);

  const ariaSortFor = (column: SortColumn): "ascending" | "descending" | "none" => {
    if (sortColumn !== column) {
      return "none";
    }
    return sortDirection === "asc" ? "ascending" : "descending";
  };

  return (
    <section
      aria-labelledby="backtest-scorecard-heading"
      data-testid="backtest-scorecard-section"
      className="print-section rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6"
    >
      <div className="flex items-center gap-2">
        <LineChart className="h-5 w-5 text-[#0F172A]" aria-hidden="true" />
        <h2
          id="backtest-scorecard-heading"
          className="text-lg font-bold tracking-tight text-[#0F172A]"
        >
          Backtest Accuracy Scorecard ({forecast.model_type})
        </h2>
      </div>
      <p className="mt-1 text-sm text-slate-600">{forecast.holdout_policy_note}</p>

      {/* Summary Cards */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Mean Holdout MAPE
          </span>
          <span
            data-testid="scorecard-mean-mape"
            className="mt-1 block font-mono text-2xl font-bold tabular-nums text-[#0F172A]"
          >
            {summary.mean_mape !== null ? `${summary.mean_mape.toFixed(2)}%` : "N/A"}
          </span>
          <span className="mt-0.5 block text-xs text-slate-600">
            Across {summary.forecasted_roles_count} distinct role
            {summary.forecasted_roles_count === 1 ? "" : "s"}
          </span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Max Holdout MAPE
          </span>
          <span
            data-testid="scorecard-max-mape"
            className="mt-1 block font-mono text-2xl font-bold tabular-nums text-[#0F172A]"
          >
            {summary.max_mape !== null ? `${summary.max_mape.toFixed(2)}%` : "N/A"}
          </span>
          <span className="mt-0.5 block text-xs text-slate-600">
            Highest single-role holdout error
          </span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Forecasted Roles
          </span>
          <span className="mt-1 block font-mono text-2xl font-bold tabular-nums text-[#0F172A]">
            {summary.forecasted_roles_count} / {roles.length}
          </span>
          <span className="mt-0.5 block text-xs text-slate-600">
            Minimum n &ge; {forecast.min_sample_size} years required
          </span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Historical Span
          </span>
          <span className="mt-1 block font-mono text-2xl font-bold tabular-nums text-[#0F172A]">
            {historicalYearSpan ?? "N/A"}
          </span>
          <span className="mt-0.5 block text-xs text-slate-600">
            {summary.min_sample_size !== null && summary.max_sample_size !== null
              ? `Sample depth: ${summary.min_sample_size}–${summary.max_sample_size} yrs`
              : "No historical series loaded"}
          </span>
        </div>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        Sorted by {sortColumn.replaceAll("_", " ")} ({sortDirection === "asc" ? "ascending" : "descending"}).
      </p>

      {/* Sortable Table */}
      <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200">
        <table
          data-testid="backtest-scorecard-table"
          className="w-full min-w-[740px] border-collapse text-left text-xs sm:text-sm"
        >
          <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <tr className="border-b border-slate-200">
              <th scope="col" aria-sort={ariaSortFor("title")} className="px-3 py-1">
                <button
                  type="button"
                  data-testid="sort-role"
                  onClick={() => handleSort("title")}
                  className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 uppercase tracking-wider text-slate-700 hover:text-[#0F172A]"
                >
                  <span>Role</span>
                  {renderSortIcon("title", sortColumn, sortDirection)}
                </button>
              </th>
              <th scope="col" className="px-3 py-3">
                Model
              </th>
              <th
                scope="col"
                aria-sort={ariaSortFor("sample_size")}
                className="px-3 py-1 text-right"
              >
                <button
                  type="button"
                  data-testid="sort-sample-size"
                  onClick={() => handleSort("sample_size")}
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-end gap-1 uppercase tracking-wider text-slate-700 hover:text-[#0F172A]"
                >
                  <span>Sample (n)</span>
                  {renderSortIcon("sample_size", sortColumn, sortDirection)}
                </button>
              </th>
              <th
                scope="col"
                aria-sort={ariaSortFor("backtest_mape")}
                className="px-3 py-1 text-right"
              >
                <button
                  type="button"
                  data-testid="sort-mape"
                  onClick={() => handleSort("backtest_mape")}
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-end gap-1 uppercase tracking-wider text-slate-700 hover:text-[#0F172A]"
                >
                  <span>Holdout MAPE</span>
                  {renderSortIcon("backtest_mape", sortColumn, sortDirection)}
                </button>
              </th>
              <th
                scope="col"
                aria-sort={ariaSortFor("latest_demand_index")}
                className="px-3 py-1 text-right"
              >
                <button
                  type="button"
                  data-testid="sort-latest"
                  onClick={() => handleSort("latest_demand_index")}
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-end gap-1 uppercase tracking-wider text-slate-700 hover:text-[#0F172A]"
                >
                  <span>Latest Observed</span>
                  {renderSortIcon("latest_demand_index", sortColumn, sortDirection)}
                </button>
              </th>
              <th
                scope="col"
                aria-sort={ariaSortFor("forecast_end_index")}
                className="px-3 py-1 text-right"
              >
                <button
                  type="button"
                  data-testid="sort-outlook"
                  onClick={() => handleSort("forecast_end_index")}
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-end gap-1 uppercase tracking-wider text-slate-700 hover:text-[#0F172A]"
                >
                  <span>+3 Yr Outlook ({forecast.ci_level_pct}% CI)</span>
                  {renderSortIcon("forecast_end_index", sortColumn, sortDirection)}
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sortedRoles.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-6 text-center text-sm text-slate-500"
                >
                  No forecast backtest records are available yet.
                </td>
              </tr>
            ) : (
              sortedRoles.map((role) => (
                <tr key={role.node_id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-2.5">
                    <span className="block font-semibold text-[#0F172A]">
                      {role.title}
                    </span>
                    <span className="font-mono text-[11px] text-slate-600">
                      {role.node_id}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-slate-600">
                    {role.model_type ?? "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700">
                    {role.sample_size ?? "N/A"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs font-bold tabular-nums text-[#0F172A]">
                    {role.backtest_mape !== null
                      ? `${role.backtest_mape.toFixed(2)}%`
                      : "N/A"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700">
                    {role.latest_demand_index !== null && role.latest_year !== null
                      ? `${role.latest_demand_index.toFixed(2)} (${role.latest_year})`
                      : "N/A"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700">
                    {role.forecast_available &&
                    role.forecast_end_index !== null &&
                    role.forecast_end_year !== null &&
                    role.forecast_ci_lower !== null &&
                    role.forecast_ci_upper !== null ? (
                      <div>
                        <span className="font-bold text-[#0F172A]">
                          {role.forecast_end_index.toFixed(2)}
                        </span>{" "}
                        <span className="text-slate-600">
                          ({role.forecast_end_year})
                        </span>
                        <span className="block text-[11px] text-slate-600">
                          [{role.forecast_ci_lower.toFixed(2)} ..{" "}
                          {role.forecast_ci_upper.toFixed(2)}]
                        </span>
                      </div>
                    ) : (
                      <span className="text-slate-600">Omitted (n &lt; {forecast.min_sample_size})</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Honest Limitation Note */}
      <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        <div>
          <p className="font-semibold text-[#0F172A]">Forecast Limitations &amp; Metric Notes</p>
          <p className="mt-0.5">{summary.metrics_note}</p>
          <p className="mt-1">
            Ridge Regression (<code>alpha = {forecast.alpha}</code>) assumes a
            linear trend in centered year space and caps extrapolations at{" "}
            {forecast.max_horizon_years} years. Structural shocks (macro hiring
            cycles or rapid AI adoption) can exceed historical holdout intervals.
          </p>
        </div>
      </div>
    </section>
  );
}
