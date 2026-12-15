"""Offline unit tests for PathPulse Market Momentum and Ridge backtest report generator."""

from __future__ import annotations

from datetime import date
from pathlib import Path

import pytest

from pipeline.scripts.backtest_report import (
    build_backtest_report_markdown,
    generate_backtest_report,
    main,
)
from pipeline.scripts.validate import DEFAULT_RAW_DIR


def test_generate_backtest_report_writes_markdown_to_tmp_path(tmp_path: Path) -> None:
    """Verify full report generation writes verified scores, tiers, and 95% CI backtests."""
    output_file = tmp_path / "nested" / "backtest_report.md"
    markdown, summary, scores, forecasts = generate_backtest_report(
        raw_dir=DEFAULT_RAW_DIR,
        output_path=output_file,
        reference_date=date(2026, 12, 15),
    )

    assert output_file.exists()
    assert output_file.read_text(encoding="utf-8") == markdown
    assert summary.nodes_count >= 50
    assert 15 <= len(scores) <= 20
    assert len(forecasts) == len(scores)
    assert "`false`" in markdown
    assert "### Methodology Note" in markdown
    assert "role_data_analyst" in markdown
    assert "role_manual_qa_tester" in markdown
    assert "Holdout MAPE" in markdown
    assert "2026 Forecast (95% CI)" in markdown

    tiers = {rec.tier for rec in scores}
    assert {"green", "orange", "red"}.issubset(tiers)
    red_records = [rec for rec in scores if rec.tier == "red"]
    assert all(len(rec.pivot_node_ids) >= 1 for rec in red_records)


def test_build_backtest_report_handles_empty_forecasts(tmp_path: Path) -> None:
    """Verify markdown builder handles empty score/forecast sequences without ZeroDivisionError."""
    _, summary, _, _ = generate_backtest_report(
        raw_dir=DEFAULT_RAW_DIR,
        output_path=tmp_path / "seed.md",
        reference_date=date(2026, 12, 15),
    )
    empty_md = build_backtest_report_markdown(summary=summary, scores=[], forecasts=[])
    assert "Mean / Max Holdout MAPE:** 0.00% / 0.00%" in empty_md
    assert "Scored Graduate Roles:** 0" in empty_md


def test_backtest_report_cli_success_and_error_paths(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Verify CLI writes output on success and exits 1 on invalid inputs."""
    cli_output = tmp_path / "cli_backtest.md"
    exit_ok = main(
        [
            "--raw-dir",
            str(DEFAULT_RAW_DIR),
            "--output",
            str(cli_output),
            "--reference-date",
            "2026-12-15",
        ]
    )
    out = capsys.readouterr().out
    assert exit_ok == 0
    assert cli_output.exists()
    assert "BACKTEST REPORT WRITTEN:" in out

    bad_date_exit = main(
        [
            "--raw-dir",
            str(DEFAULT_RAW_DIR),
            "--output",
            str(cli_output),
            "--reference-date",
            "not-a-date",
        ]
    )
    err_date = capsys.readouterr().err
    assert bad_date_exit == 1
    assert "BACKTEST REPORT FAILED:" in err_date

    missing_dir_exit = main(
        [
            "--raw-dir",
            str(tmp_path / "does_not_exist"),
            "--output",
            str(cli_output),
        ]
    )
    err_dir = capsys.readouterr().err
    assert missing_dir_exit == 1
    assert "BACKTEST REPORT FAILED:" in err_dir
