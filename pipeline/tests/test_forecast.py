"""Unit and integration tests for PathPulse time-series demand forecasting."""

from __future__ import annotations

import math
import shutil
from datetime import date
from pathlib import Path

import numpy as np
import pytest
from pydantic import ValidationError as PydanticValidationError
from sklearn.linear_model import LinearRegression

from pipeline.scripts.forecast import (
    MAX_HORIZON_YEARS,
    MODEL_OLS,
    MODEL_RIDGE,
    DemandTimeseriesRecord,
    ForecastError,
    HistoricalDemandPoint,
    forecast_node_series,
    forecast_raw_directory,
    main,
)
from pipeline.scripts.validate import DEFAULT_RAW_DIR

EXPECTED_TS_COLUMNS = {
    "node_id",
    "period_year",
    "is_forecast",
    "demand_index",
    "ci_lower",
    "ci_upper",
    "model_type",
    "backtest_mape",
    "sample_size",
    "unit",
    "source_url",
    "collected_at",
    "is_mock",
}


def _make_series(
    values: list[float],
    *,
    start_year: int = 2020,
    node_id: str = "role_data_analyst",
    is_mock: bool = False,
) -> list[HistoricalDemandPoint]:
    return [
        HistoricalDemandPoint(
            node_id=node_id,
            period_year=start_year + idx,
            demand_index=val,
            unit="index_base_100",
            source_url="https://www.ncs.gov.in/",
            collected_at=date(2026, 2, 1),
            is_mock=is_mock,
        )
        for idx, val in enumerate(values)
    ]


def test_forecast_horizon_cap_and_ci_invariants() -> None:
    """Forecast horizon is capped at 3 years and 95% CI brackets every prediction."""
    series = _make_series([100.0, 109.5, 118.0, 121.5, 127.8, 134.6])
    result = forecast_node_series(series, horizon_years=MAX_HORIZON_YEARS)

    assert result.forecast_available is True
    assert result.model_name == MODEL_RIDGE
    assert result.sample_size == 6
    assert result.backtest_mape is not None and result.backtest_mape >= 0.0
    assert result.backtest_rmse is not None and result.backtest_rmse >= 0.0

    hist_rows = [rec for rec in result.records if not rec.is_forecast]
    fc_rows = [rec for rec in result.records if rec.is_forecast]
    assert len(hist_rows) == 6
    assert len(fc_rows) == 3
    assert [r.period_year for r in fc_rows] == [2026, 2027, 2028]

    widths: list[float] = []
    for rec in fc_rows:
        assert rec.ci_lower_95 is not None
        assert rec.ci_upper_95 is not None
        assert rec.ci_lower_95 >= 0.0
        assert rec.ci_lower_95 <= rec.demand_index <= rec.ci_upper_95
        assert rec.model_name == MODEL_RIDGE
        assert rec.backtest_mape == result.backtest_mape
        assert rec.sample_size == 6
        assert set(rec.to_db_dict()) == EXPECTED_TS_COLUMNS
        widths.append(rec.ci_upper_95 - rec.ci_lower_95)

    # Prediction interval must widen as extrapolation moves further from the mean year.
    assert widths[0] < widths[1] < widths[2]

    with pytest.raises(ForecastError, match="between 1 and 3"):
        forecast_node_series(series, horizon_years=4)
    with pytest.raises(ForecastError, match="between 1 and 3"):
        forecast_node_series(series, horizon_years=0)
    with pytest.raises(ForecastError, match="integer"):
        forecast_node_series(series, horizon_years=True)


def test_non_negative_lower_bound_on_declining_series() -> None:
    """Declining series clips ci_lower_95 >= 0 and keeps ci_lower <= demand <= ci_upper."""
    series = _make_series([120.0, 95.0, 62.0, 38.0, 15.0])
    result = forecast_node_series(series, horizon_years=3)

    fc_rows = [rec for rec in result.records if rec.is_forecast]
    assert any(rec.ci_lower_95 == 0.0 for rec in fc_rows)
    for rec in fc_rows:
        assert rec.ci_lower_95 is not None and rec.ci_upper_95 is not None
        assert rec.ci_lower_95 >= 0.0
        assert rec.demand_index >= 0.0
        assert rec.ci_lower_95 <= rec.demand_index <= rec.ci_upper_95


def test_holdout_mape_and_rmse_calculations() -> None:
    """Holdout backtest matches exact time-ordered 1-year and 2-year split math."""
    # Perfect noiseless line: OLS holdout error must be exactly 0.00.
    perfect_line = _make_series([100.0, 110.0, 120.0, 130.0, 140.0, 150.0])
    ols_res = forecast_node_series(perfect_line, model_name=MODEL_OLS)
    assert ols_res.backtest_mape == 0.0
    assert ols_res.backtest_rmse == 0.0
    assert ols_res.backtest_mae == 0.0

    # 5-point series uses 1-year holdout (train first 4, test 5th).
    five_pts = _make_series([100.0, 110.0, 120.0, 130.0, 155.0])
    ridge_5 = forecast_node_series(five_pts, horizon_years=2, model_name=MODEL_RIDGE)
    train_x = np.array([2020.0, 2021.0, 2022.0, 2023.0])
    train_y = np.array([100.0, 110.0, 120.0, 130.0])
    mean_x = float(np.mean(train_x))
    reg = LinearRegression().fit((train_x - mean_x).reshape(-1, 1), train_y)
    # Ridge alpha=1.0 shrinks slope: sum((x-mean)^2) = 5.0 -> coef = 50 / 6 = 8.3333...
    expected_pred = 115.0 + (50.0 / 6.0) * (2024.0 - mean_x)
    expected_mape = round(abs(155.0 - expected_pred) / 155.0 * 100.0, 2)
    expected_rmse = round(abs(155.0 - expected_pred), 2)
    assert ridge_5.backtest_mape == expected_mape
    assert ridge_5.backtest_rmse == expected_rmse
    assert math.isfinite(float(reg.coef_[0]))


def test_rejects_short_series_and_invalid_inputs() -> None:
    """Series with < 4 historical observations or bad inputs raise ForecastError."""
    for length in (1, 2, 3):
        short = _make_series([100.0 + i * 5 for i in range(length)])
        with pytest.raises(ForecastError, match="Insufficient sample size"):
            forecast_node_series(short)

    with pytest.raises(ForecastError, match="At least one"):
        forecast_node_series([])

    dup_years = [
        HistoricalDemandPoint(
            node_id="role_a",
            period_year=2022,
            demand_index=100.0,
            unit="index_base_100",
            source_url="https://www.ncs.gov.in/",
            collected_at=date(2026, 2, 1),
            is_mock=False,
        ),
        HistoricalDemandPoint(
            node_id="role_a",
            period_year=2022,
            demand_index=105.0,
            unit="index_base_100",
            source_url="https://www.ncs.gov.in/",
            collected_at=date(2026, 2, 1),
            is_mock=False,
        ),
    ]
    with pytest.raises(ForecastError, match="Duplicate period_year"):
        forecast_node_series(dup_years)

    bad_url = _make_series([100.0, 105.0, 110.0, 115.0])
    bad_url[0] = HistoricalDemandPoint(
        node_id="role_data_analyst",
        period_year=2020,
        demand_index=100.0,
        unit="index_base_100",
        source_url="ftp://invalid.example.com",
        collected_at=date(2026, 2, 1),
        is_mock=False,
    )
    with pytest.raises(ForecastError, match="http:// or https://"):
        forecast_node_series(bad_url)


def test_demand_timeseries_record_validation() -> None:
    """DemandTimeseriesRecord enforces DB check constraints on forecast rows."""
    with pytest.raises(PydanticValidationError):
        DemandTimeseriesRecord(
            node_id="role_data_analyst",
            period_year=2026,
            is_forecast=True,
            demand_index=140.0,
            ci_lower=None,
            ci_upper=150.0,
            model_type=MODEL_RIDGE,
            backtest_mape=3.0,
            sample_size=6,
            source_url="https://www.ncs.gov.in/",
            collected_at=date(2026, 2, 1),
            is_mock=False,
        )


def test_short_series_in_directory_stores_history_only(tmp_path: Path) -> None:
    """When a node in demand_history.csv has < 4 rows, directory ETL stores history only."""
    raw_copy = tmp_path / "raw"
    shutil.copytree(DEFAULT_RAW_DIR, raw_copy)
    csv_path = raw_copy / "demand_history.csv"
    lines = csv_path.read_text(encoding="utf-8").splitlines()
    # Keep header + only 3 historical rows
    csv_path.write_text("\n".join(lines[:4]) + "\n", encoding="utf-8")

    results = forecast_raw_directory(raw_dir=raw_copy)
    assert len(results) == 1
    res = results[0]
    assert res.forecast_available is False
    assert res.horizon_years == 0
    assert res.backtest_mape is None
    assert len(res.records) == 3
    assert all(not r.is_forecast for r in res.records)


def test_forecast_raw_directory_and_cli(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """CLI runs end-to-end on Vertical Slice #1 data and handles missing directories."""
    exit_code = main(["--raw-dir", str(DEFAULT_RAW_DIR)])
    captured = capsys.readouterr()
    assert exit_code == 0
    assert "role_data_analyst" in captured.out
    assert "95% CI:" in captured.out
    assert "backtest_mape=" in captured.out

    bad_exit = main(["--raw-dir", str(tmp_path / "missing")])
    assert bad_exit == 1
