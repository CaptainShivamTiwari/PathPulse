"""Time-series Ridge/Linear demand forecasting with 95% CI and holdout backtesting."""

from __future__ import annotations

import argparse
import math
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from numbers import Real
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlparse

import numpy as np
import pandas as pd
from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator, model_validator
from scipy import stats
from sklearn.linear_model import LinearRegression, Ridge

from pipeline.scripts.validate import DEFAULT_RAW_DIR, ValidationError, validate_raw_directory

MODEL_RIDGE: Literal["ridge_linear_v1"] = "ridge_linear_v1"
MODEL_OLS: Literal["ols_linear_v1"] = "ols_linear_v1"
DEFAULT_ALPHA = 1.0
MIN_SAMPLE_SIZE = 4
MAX_HORIZON_YEARS = 3
MIN_PERIOD_YEAR = 2010
MAX_PERIOD_YEAR = 2040

ModelType = Literal["ridge_linear_v1", "ols_linear_v1"]


class ForecastError(ValueError):
    """Raised when forecasting inputs violate sample-size, horizon, or schema rules."""


@dataclass(frozen=True, slots=True)
class HistoricalDemandPoint:
    """Validated historical annual demand observation for a single node."""

    node_id: str
    period_year: int
    demand_index: float
    unit: str
    source_url: str
    collected_at: date
    is_mock: bool


@dataclass(frozen=True, slots=True)
class BacktestMetrics:
    """Time-ordered holdout evaluation metrics."""

    holdout_years: tuple[int, ...]
    mape: float
    rmse: float
    mae: float
    train_size: int
    holdout_size: int


class DemandTimeseriesRecord(BaseModel):
    """Strict Pydantic v2 record matching the `demand_timeseries` PostgreSQL schema."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    node_id: str = Field(min_length=1)
    period_year: int = Field(ge=MIN_PERIOD_YEAR, le=MAX_PERIOD_YEAR)
    is_forecast: bool
    demand_index: float = Field(ge=0.0)
    ci_lower: float | None = Field(default=None, ge=0.0)
    ci_upper: float | None = Field(default=None, ge=0.0)
    model_type: str | None = None
    backtest_mape: float | None = Field(default=None, ge=0.0)
    sample_size: int | None = Field(default=None, gt=0)
    unit: str = Field(default="index_base_100", min_length=1)
    source_url: str = Field(min_length=1)
    collected_at: date
    is_mock: bool

    @field_validator("node_id", "unit")
    @classmethod
    def _strip_non_empty(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Field must be a non-empty string.")
        return stripped

    @field_validator("source_url")
    @classmethod
    def _validate_source_url(cls, value: str) -> str:
        stripped = value.strip()
        parsed = urlparse(stripped)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("source_url must be a valid non-empty http:// or https:// URL.")
        return stripped

    @field_validator("demand_index", "ci_lower", "ci_upper", "backtest_mape")
    @classmethod
    def _validate_finite_float(cls, value: float | None) -> float | None:
        if value is None:
            return None
        if not math.isfinite(value):
            raise ValueError("Numeric field must be finite.")
        return round(float(value), 2)

    @model_validator(mode="after")
    def _validate_forecast_contract(self) -> DemandTimeseriesRecord:
        if self.is_forecast:
            missing = [
                name
                for name in ("ci_lower", "ci_upper", "model_type", "backtest_mape", "sample_size")
                if getattr(self, name) is None
            ]
            if missing:
                raise ValueError(f"Forecast rows require non-null fields: {missing}")
            assert self.ci_lower is not None and self.ci_upper is not None
            if self.ci_upper < self.ci_lower:
                raise ValueError("ci_upper must be >= ci_lower.")
            if not (self.ci_lower <= self.demand_index <= self.ci_upper):
                raise ValueError("demand_index must fall within [ci_lower, ci_upper].")
        return self

    @computed_field  # type: ignore[prop-decorator]
    @property
    def ci_lower_95(self) -> float | None:
        """Alias for 95% lower prediction bound."""
        return self.ci_lower

    @computed_field  # type: ignore[prop-decorator]
    @property
    def ci_upper_95(self) -> float | None:
        """Alias for 95% upper prediction bound."""
        return self.ci_upper

    @computed_field  # type: ignore[prop-decorator]
    @property
    def model_name(self) -> str | None:
        """Alias for `model_type`."""
        return self.model_type

    def to_db_dict(self) -> dict[str, Any]:
        """Serialize exclusively the 13 insertable columns of `demand_timeseries`."""
        return {
            "node_id": self.node_id,
            "period_year": self.period_year,
            "is_forecast": self.is_forecast,
            "demand_index": self.demand_index,
            "ci_lower": self.ci_lower,
            "ci_upper": self.ci_upper,
            "model_type": self.model_type,
            "backtest_mape": self.backtest_mape,
            "sample_size": self.sample_size,
            "unit": self.unit,
            "source_url": self.source_url,
            "collected_at": self.collected_at,
            "is_mock": self.is_mock,
        }


@dataclass(frozen=True, slots=True)
class NodeForecastResult:
    """Complete historical + forecast series and backtest report for one node."""

    node_id: str
    forecast_available: bool
    model_name: ModelType
    horizon_years: int
    sample_size: int
    backtest_mape: float | None
    backtest_rmse: float | None
    backtest_mae: float | None
    records: tuple[DemandTimeseriesRecord, ...]
    limitation_note: str | None = None


def _parse_date(value: object) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str) and value.strip():
        try:
            return date.fromisoformat(value.strip())
        except ValueError as exc:
            raise ForecastError(f"collected_at must be a valid ISO date: {value!r}") from exc
    raise ForecastError("collected_at must be a date or non-empty ISO date string.")


def _validate_provenance(
    source_url: object,
    collected_at: object,
    is_mock: object,
) -> tuple[str, date, bool]:
    if not isinstance(source_url, str) or not source_url.strip():
        raise ForecastError("source_url must be a non-empty string.")
    parsed = urlparse(source_url.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ForecastError("source_url must be a valid http:// or https:// URL.")
    if not isinstance(is_mock, bool):
        raise ForecastError("is_mock must be a strict boolean.")
    return source_url.strip(), _parse_date(collected_at), is_mock


def _validate_observations(
    observations: Sequence[HistoricalDemandPoint],
) -> list[HistoricalDemandPoint]:
    if not observations:
        raise ForecastError("At least one historical observation is required.")

    node_ids = {obs.node_id.strip() for obs in observations}
    if len(node_ids) != 1 or "" in node_ids:
        raise ForecastError("Observations must belong to exactly one non-empty node_id.")

    seen_years: set[int] = set()
    validated: list[HistoricalDemandPoint] = []
    for obs in observations:
        if isinstance(obs.period_year, bool) or not isinstance(obs.period_year, int):
            raise ForecastError(f"period_year must be an integer, got {obs.period_year!r}.")
        if not (MIN_PERIOD_YEAR <= obs.period_year <= MAX_PERIOD_YEAR):
            raise ForecastError(
                f"period_year {obs.period_year} outside [{MIN_PERIOD_YEAR}, {MAX_PERIOD_YEAR}]."
            )
        if obs.period_year in seen_years:
            raise ForecastError(f"Duplicate period_year {obs.period_year} for {obs.node_id}.")
        seen_years.add(obs.period_year)

        if isinstance(obs.demand_index, bool) or not isinstance(obs.demand_index, Real):
            raise ForecastError("demand_index must be numeric.")
        demand_val = float(obs.demand_index)
        if not math.isfinite(demand_val) or demand_val < 0.0:
            raise ForecastError(f"demand_index must be finite and >= 0, got {obs.demand_index}.")

        clean_url, clean_date, clean_mock = _validate_provenance(
            obs.source_url, obs.collected_at, obs.is_mock
        )
        unit = obs.unit.strip()
        if not unit:
            raise ForecastError("unit must be a non-empty string.")

        validated.append(
            HistoricalDemandPoint(
                node_id=obs.node_id.strip(),
                period_year=obs.period_year,
                demand_index=demand_val,
                unit=unit,
                source_url=clean_url,
                collected_at=clean_date,
                is_mock=clean_mock,
            )
        )

    return sorted(validated, key=lambda item: item.period_year)


def _fit_regressor(
    centered_years: np.ndarray,
    values: np.ndarray,
    *,
    model_name: ModelType,
    alpha: float,
) -> Ridge | LinearRegression:
    features = centered_years.reshape(-1, 1)
    if model_name == MODEL_OLS or alpha == 0.0:
        model: Ridge | LinearRegression = LinearRegression()
    else:
        model = Ridge(alpha=alpha)
    model.fit(features, values)
    return model


def _compute_holdout_backtest(
    years: np.ndarray,
    values: np.ndarray,
    *,
    model_name: ModelType,
    alpha: float,
) -> BacktestMetrics:
    n = len(years)
    if n < MIN_SAMPLE_SIZE:
        raise ForecastError(
            f"At least {MIN_SAMPLE_SIZE} historical observations are required for backtesting."
        )
    holdout_size = 2 if n >= 6 else 1
    split_idx = n - holdout_size

    train_years = years[:split_idx]
    train_values = values[:split_idx]
    test_years = years[split_idx:]
    test_values = values[split_idx:]

    train_mean = float(np.mean(train_years))
    model = _fit_regressor(
        train_years - train_mean,
        train_values,
        model_name=model_name,
        alpha=alpha,
    )
    raw_preds = model.predict((test_years - train_mean).reshape(-1, 1))
    preds = np.maximum(0.0, np.asarray(raw_preds, dtype=float))

    abs_errors = np.abs(test_values - preds)
    mape = float(np.mean(abs_errors / np.maximum(np.abs(test_values), 1e-6)) * 100.0)
    rmse = float(np.sqrt(np.mean((test_values - preds) ** 2)))
    mae = float(np.mean(abs_errors))

    return BacktestMetrics(
        holdout_years=tuple(int(y) for y in test_years.tolist()),
        mape=round(mape, 2),
        rmse=round(rmse, 2),
        mae=round(mae, 2),
        train_size=split_idx,
        holdout_size=holdout_size,
    )


def _build_historical_records(
    ordered: Sequence[HistoricalDemandPoint],
) -> list[DemandTimeseriesRecord]:
    return [
        DemandTimeseriesRecord(
            node_id=obs.node_id,
            period_year=obs.period_year,
            is_forecast=False,
            demand_index=round(obs.demand_index, 2),
            ci_lower=None,
            ci_upper=None,
            model_type=None,
            backtest_mape=None,
            sample_size=None,
            unit=obs.unit,
            source_url=obs.source_url,
            collected_at=obs.collected_at,
            is_mock=obs.is_mock,
        )
        for obs in ordered
    ]


def forecast_node_series(
    observations: Sequence[HistoricalDemandPoint],
    *,
    horizon_years: int = MAX_HORIZON_YEARS,
    model_name: ModelType = MODEL_RIDGE,
    alpha: float = DEFAULT_ALPHA,
) -> NodeForecastResult:
    """Fit Ridge/Linear demand model, run holdout backtest, and emit 1-3 year 95% CI forecasts."""
    if isinstance(horizon_years, bool) or not isinstance(horizon_years, int):
        raise ForecastError(f"horizon_years must be an integer, got {horizon_years!r}.")
    if horizon_years < 1 or horizon_years > MAX_HORIZON_YEARS:
        raise ForecastError(
            f"horizon_years must be between 1 and {MAX_HORIZON_YEARS} (got {horizon_years})."
        )
    if isinstance(alpha, bool) or not isinstance(alpha, Real) or float(alpha) < 0.0:
        raise ForecastError(f"alpha must be a non-negative real number, got {alpha!r}.")

    ordered = _validate_observations(observations)
    n = len(ordered)
    if n < MIN_SAMPLE_SIZE:
        raise ForecastError(
            f"Insufficient sample size for '{ordered[0].node_id}': "
            f"got {n} observations, need >= {MIN_SAMPLE_SIZE}."
        )

    years = np.array([obs.period_year for obs in ordered], dtype=float)
    values = np.array([obs.demand_index for obs in ordered], dtype=float)

    backtest = _compute_holdout_backtest(
        years,
        values,
        model_name=model_name,
        alpha=float(alpha),
    )

    year_mean = float(np.mean(years))
    centered_x = years - year_mean
    s_xx = float(np.sum(centered_x**2))
    if s_xx <= 0.0:
        raise ForecastError("Historical years must span multiple distinct years.")

    full_model = _fit_regressor(
        centered_x,
        values,
        model_name=model_name,
        alpha=float(alpha),
    )
    fitted = np.asarray(full_model.predict(centered_x.reshape(-1, 1)), dtype=float)
    residuals = values - fitted
    s_e = float(np.sqrt(np.sum(residuals**2) / (n - 2)))
    t_crit = float(stats.t.ppf(0.975, df=n - 2))

    latest = ordered[-1]
    any_mock = any(obs.is_mock for obs in ordered)
    records = _build_historical_records(ordered)

    for step in range(1, horizon_years + 1):
        target_year = latest.period_year + step
        x_star = float(target_year) - year_mean
        raw_pred = float(full_model.predict(np.array([[x_star]], dtype=float))[0])
        margin = t_crit * s_e * math.sqrt(1.0 + (1.0 / n) + ((x_star**2) / s_xx))

        demand_pred = max(0.0, round(raw_pred, 2))
        ci_lower = max(0.0, round(raw_pred - margin, 2))
        ci_upper = max(demand_pred, round(raw_pred + margin, 2))

        records.append(
            DemandTimeseriesRecord(
                node_id=latest.node_id,
                period_year=target_year,
                is_forecast=True,
                demand_index=demand_pred,
                ci_lower=ci_lower,
                ci_upper=ci_upper,
                model_type=model_name,
                backtest_mape=backtest.mape,
                sample_size=n,
                unit=latest.unit,
                source_url=latest.source_url,
                collected_at=latest.collected_at,
                is_mock=any_mock,
            )
        )

    return NodeForecastResult(
        node_id=latest.node_id,
        forecast_available=True,
        model_name=model_name,
        horizon_years=horizon_years,
        sample_size=n,
        backtest_mape=backtest.mape,
        backtest_rmse=backtest.rmse,
        backtest_mae=backtest.mae,
        records=tuple(records),
        limitation_note=(
            f"Backtested on {backtest.holdout_size}-year time-ordered holdout (n={n})."
        ),
    )


def _dataframe_to_observations(node_id: str, group: pd.DataFrame) -> list[HistoricalDemandPoint]:
    ordered = group.sort_values("period_year")
    return [
        HistoricalDemandPoint(
            node_id=node_id,
            period_year=int(row["period_year"]),
            demand_index=float(row["demand_index"]),
            unit=str(row["unit"]),
            source_url=str(row["source_url"]),
            collected_at=date.fromisoformat(str(row["collected_at"])),
            is_mock=bool(row["is_mock"]),
        )
        for _, row in ordered.iterrows()
    ]


def forecast_raw_directory(
    raw_dir: Path = DEFAULT_RAW_DIR,
    *,
    horizon_years: int = MAX_HORIZON_YEARS,
    model_name: ModelType = MODEL_RIDGE,
    alpha: float = DEFAULT_ALPHA,
    reference_date: date | None = None,
) -> list[NodeForecastResult]:
    """Validate raw datasets and generate historical + forecast series for all demand nodes."""
    validate_raw_directory(raw_dir=raw_dir, reference_date=reference_date)
    demand_df = pd.read_csv(raw_dir / "demand_history.csv", keep_default_na=True)

    results: list[NodeForecastResult] = []
    for raw_node_id, group in demand_df.groupby("node_id", sort=True):
        node_id = str(raw_node_id)
        observations = _dataframe_to_observations(node_id, group)
        if len(observations) < MIN_SAMPLE_SIZE:
            ordered = _validate_observations(observations)
            results.append(
                NodeForecastResult(
                    node_id=node_id,
                    forecast_available=False,
                    model_name=model_name,
                    horizon_years=0,
                    sample_size=len(ordered),
                    backtest_mape=None,
                    backtest_rmse=None,
                    backtest_mae=None,
                    records=tuple(_build_historical_records(ordered)),
                    limitation_note=(
                        f"Insufficient historical sample size "
                        f"(n={len(ordered)} < {MIN_SAMPLE_SIZE}); "
                        "only historical points stored."
                    ),
                )
            )
            continue

        results.append(
            forecast_node_series(
                observations,
                horizon_years=horizon_years,
                model_name=model_name,
                alpha=alpha,
            )
        )
    return results


def _format_forecast_report(result: NodeForecastResult) -> list[str]:
    lines = [
        f"[{result.node_id}] model={result.model_name} | sample_size={result.sample_size} | "
        f"forecast_available={result.forecast_available} | "
        f"backtest_mape={result.backtest_mape}% | backtest_rmse={result.backtest_rmse}"
    ]
    for rec in result.records:
        if rec.is_forecast:
            lines.append(
                f"  {rec.period_year} (forecast): index={rec.demand_index:.2f} "
                f"[95% CI: {rec.ci_lower:.2f} .. {rec.ci_upper:.2f}] | "
                f"is_mock={rec.is_mock} | source={rec.source_url}"
            )
        else:
            lines.append(
                f"  {rec.period_year} (history):  index={rec.demand_index:.2f} | "
                f"is_mock={rec.is_mock} | source={rec.source_url}"
            )
    return lines


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint for PathPulse time-series demand forecasting."""
    parser = argparse.ArgumentParser(
        description="Run Ridge/Linear demand forecasting with 95% CI and holdout backtesting."
    )
    parser.add_argument(
        "--raw-dir",
        type=Path,
        default=DEFAULT_RAW_DIR,
        help="Path to raw datasets directory (default: pipeline/raw).",
    )
    parser.add_argument(
        "--horizon-years",
        type=int,
        default=MAX_HORIZON_YEARS,
        help="Forecast horizon in years (1..3, default: 3).",
    )
    parser.add_argument(
        "--model",
        choices=[MODEL_RIDGE, MODEL_OLS],
        default=MODEL_RIDGE,
        help="Regression estimator to fit (default: ridge_linear_v1).",
    )
    args = parser.parse_args(list(argv) if argv is not None else None)
    try:
        results = forecast_raw_directory(
            raw_dir=args.raw_dir,
            horizon_years=args.horizon_years,
            model_name=args.model,
        )
    except (ValidationError, ForecastError) as exc:
        print(f"FORECAST FAILED:\n{exc}", file=sys.stderr)
        return 1

    for result in results:
        for line in _format_forecast_report(result):
            print(line)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
