"""Generate deterministic Market Momentum and Ridge holdout backtest Markdown reports."""

from __future__ import annotations

import argparse
import sys
from collections import Counter
from collections.abc import Sequence
from datetime import date
from pathlib import Path

from pipeline.scripts.forecast import (
    MAX_HORIZON_YEARS,
    MODEL_RIDGE,
    ForecastError,
    ModelType,
    NodeForecastResult,
    forecast_raw_directory,
)
from pipeline.scripts.scoring import MarketScoreRecord, ScoringError, score_raw_directory
from pipeline.scripts.validate import (
    DEFAULT_RAW_DIR,
    ValidationError,
    ValidationSummary,
    validate_raw_directory,
)

DEFAULT_REPORT_PATH = Path(__file__).resolve().parents[2] / "docs" / "backtest_report.md"


def _format_momentum_table(scores: Sequence[MarketScoreRecord]) -> list[str]:
    lines = [
        "## 2. Market Momentum v1.0 Scores",
        "",
        "| Node ID | Score | Tier | G | C | S | A | D | Pivot Targets | is_mock |",
        "| :--- | ---: | :--- | ---: | ---: | ---: | ---: | ---: | :--- | :---: |",
    ]
    ordered = sorted(scores, key=lambda rec: (-rec.momentum_score, rec.node_id))
    for rec in ordered:
        pivots = ", ".join(rec.pivot_node_ids) if rec.pivot_node_ids else "—"
        lines.append(
            f"| `{rec.node_id}` | {rec.momentum_score:.2f} | `{rec.tier}` ({rec.tier_label}) | "
            f"{rec.growth_score:.2f} | {rec.competition_score:.2f} | {rec.salary_score:.2f} | "
            f"{rec.resilience_score:.2f} | {rec.confidence_score:.2f} | {pivots} | "
            f"`{str(rec.is_mock).lower()}` |"
        )
    return lines


def _format_backtest_table(forecasts: Sequence[NodeForecastResult]) -> list[str]:
    lines = [
        "## 3. Time-Series Holdout Backtest & 3-Year Ridge Forecast",
        "",
        "| Node ID | Model | n | Holdout MAPE | RMSE | MAE | 2026 Forecast (95% CI) | "
        "2028 Forecast (95% CI) |",
        "| :--- | :--- | ---: | ---: | ---: | ---: | :--- | :--- |",
    ]
    for res in sorted(forecasts, key=lambda item: item.node_id):
        proj = [pt for pt in res.records if pt.is_forecast]
        first_proj = (
            f"{proj[0].demand_index:.2f} [{proj[0].ci_lower:.2f}..{proj[0].ci_upper:.2f}]"
            if proj
            else "—"
        )
        last_proj = (
            f"{proj[-1].demand_index:.2f} [{proj[-1].ci_lower:.2f}..{proj[-1].ci_upper:.2f}]"
            if proj
            else "—"
        )
        mape_str = f"{res.backtest_mape:.2f}%" if res.backtest_mape is not None else "N/A"
        rmse_str = f"{res.backtest_rmse:.2f}" if res.backtest_rmse is not None else "N/A"
        mae_str = f"{res.backtest_mae:.2f}" if res.backtest_mae is not None else "N/A"
        lines.append(
            f"| `{res.node_id}` | `{res.model_name}` | {res.sample_size} | "
            f"{mape_str} | {rmse_str} | {mae_str} | {first_proj} | {last_proj} |"
        )
    return lines


def build_backtest_report_markdown(
    *,
    summary: ValidationSummary,
    scores: Sequence[MarketScoreRecord],
    forecasts: Sequence[NodeForecastResult],
) -> str:
    """Render a deterministic Markdown report from validated ETL scoring & forecast outputs."""
    tier_counts = Counter(rec.tier for rec in scores)
    any_mock = any(rec.is_mock for rec in scores) or any(
        pt.is_mock for res in forecasts for pt in res.records
    )
    valid_mapes = [res.backtest_mape for res in forecasts if res.backtest_mape is not None]
    mean_mape = round(sum(valid_mapes) / len(valid_mapes), 2) if valid_mapes else 0.0
    max_mape = round(max(valid_mapes), 2) if valid_mapes else 0.0

    lines: list[str] = [
        "# PathPulse ETL, Market Momentum & Backtest Report",
        "",
        "## 1. Dataset Coverage & Methodology",
        "",
        f"- **Manifest Sources:** {summary.sources_count}",
        f"- **Graph Entities:** {summary.nodes_count} nodes, {summary.edges_count} edges, "
        f"{summary.roi_profiles_count} ROI profiles, "
        f"{summary.demand_rows_count} demand history rows",
        f"- **Scored Graduate Roles:** {len(scores)} "
        f"(`green`: {tier_counts.get('green', 0)}, "
        f"`orange`: {tier_counts.get('orange', 0)}, "
        f"`red`: {tier_counts.get('red', 0)})",
        f"- **Mean / Max Holdout MAPE:** {mean_mape:.2f}% / {max_mape:.2f}%",
        f"- **Provenance Mock Flag (`any is_mock`):** `{str(any_mock).lower()}`",
        "",
        "### Methodology Note",
        "- **Market Momentum (`v1.0`):** Deterministic weighted composite "
        "`0.30*G + 0.25*C + 0.20*S + 0.15*A + 0.10*D` with `[-10%, +25%]` 3-year demand CAGR "
        "normalization, `green` guardrail (`momentum >= 70.0` and `G >= 55.0`), and mandatory "
        "`pivot_node_ids` for `red` (`< 45.0`) roles.",
        "- **Demand Forecasting (`ridge_linear_v1`):** Ridge Regression (`alpha = 1.0`) fit on "
        "centered annual periods (`2020–2025`, `n = 6`), evaluated via strict time-ordered "
        "2-year holdout backtest (`2024–2025`) before refitting on all 6 years for 1–3 year "
        "projections (`2026–2028`) with Student-*t* 95% prediction intervals.",
        "- **Data Anchors & Estimation Disclosure:** All curated records reference canonical "
        "public authorities registered in `pipeline/raw/sources_manifest.json` (NCERT/CBSE, "
        "NTA JEE/CUET, NIMCET, GATE, State CETs, AICTE, UGC, NIRF, IITM BS DS, NCS India, "
        "Stack Overflow Survey, GitHub Octoverse, WEF Future of Jobs, and official docs). "
        "Indexed 2020–2025 demand series (`index_base_100`) and fresher INR P25/Med/P75 bands are "
        "curated composite estimates anchored to these published reports rather than verbatim "
        "raw government CSV tables.",
        "",
    ]
    lines.extend(_format_momentum_table(scores))
    lines.append("")
    lines.extend(_format_backtest_table(forecasts))
    lines.append("")
    return "\n".join(lines)


def generate_backtest_report(
    raw_dir: Path = DEFAULT_RAW_DIR,
    *,
    output_path: Path = DEFAULT_REPORT_PATH,
    horizon_years: int = MAX_HORIZON_YEARS,
    model_name: ModelType = MODEL_RIDGE,
    reference_date: date | None = None,
) -> tuple[str, ValidationSummary, list[MarketScoreRecord], list[NodeForecastResult]]:
    """Run full offline ETL validation, scoring, forecasting, and write Markdown report."""
    summary = validate_raw_directory(raw_dir=raw_dir, reference_date=reference_date)
    scores = score_raw_directory(raw_dir=raw_dir, reference_date=reference_date)
    forecasts = forecast_raw_directory(
        raw_dir=raw_dir,
        horizon_years=horizon_years,
        model_name=model_name,
        reference_date=reference_date,
    )
    markdown = build_backtest_report_markdown(
        summary=summary,
        scores=scores,
        forecasts=forecasts,
    )
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(markdown, encoding="utf-8")
    return markdown, summary, scores, forecasts


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint for generating the PathPulse ETL & backtest report."""
    parser = argparse.ArgumentParser(
        description="Run full PathPulse ETL validation, scoring, forecasting, and emit report."
    )
    parser.add_argument(
        "--raw-dir",
        type=Path,
        default=DEFAULT_RAW_DIR,
        help="Path to raw datasets directory (default: pipeline/raw).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_REPORT_PATH,
        help="Output Markdown path (default: docs/backtest_report.md).",
    )
    parser.add_argument(
        "--reference-date",
        type=str,
        default=None,
        help="Optional ISO reference date (YYYY-MM-DD) for freshness scoring.",
    )
    args = parser.parse_args(list(argv) if argv is not None else None)
    try:
        ref_date = date.fromisoformat(args.reference_date) if args.reference_date else None
        _, summary, scores, forecasts = generate_backtest_report(
            raw_dir=args.raw_dir,
            output_path=args.output,
            reference_date=ref_date,
        )
    except (ValidationError, ScoringError, ForecastError, ValueError) as exc:
        print(f"BACKTEST REPORT FAILED:\n{exc}", file=sys.stderr)
        return 1

    print(
        f"BACKTEST REPORT WRITTEN: {args.output} "
        f"(nodes={summary.nodes_count}, roles={len(scores)}, forecasts={len(forecasts)})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
