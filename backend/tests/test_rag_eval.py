"""Offline tests and negative gates for the 20-question golden RAG evaluation suite."""

from __future__ import annotations

import json
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import pytest
from pipeline.scripts import eval_rag
from pipeline.scripts.embed_chunks import EMBEDDING_DIMENSION, TaskType
from pipeline.scripts.eval_rag import (
    DEFAULT_GOLDEN_CASES_PATH,
    GoldenRagDataset,
    OfflineCorpusEmbeddingProvider,
    OfflineGroundedAdvisorProvider,
    evaluate_rag_live,
    evaluate_rag_offline,
    load_golden_dataset,
    main,
)

from app.main import app
from app.services.advisor_service import REFUSAL_MESSAGE, RetrievedChunk


class _FabricatingLlmProvider:
    """Negative test LLM that returns an unverified/fabricated `[chunk_id]`."""

    model_name = "fabricating-test-llm"

    def generate_answer(
        self,
        *,
        question: str,  # noqa: ARG002
        chunks: Sequence[RetrievedChunk],  # noqa: ARG002
    ) -> str:
        return "Median entry salary is INR 999,999 [chunk_fabricated_999]."


class _MissingCitationLlmProvider:
    """Negative test LLM that omits inline `[chunk_id]` citations."""

    model_name = "uncited-test-llm"

    def generate_answer(
        self,
        *,
        question: str,  # noqa: ARG002
        chunks: Sequence[RetrievedChunk],  # noqa: ARG002
    ) -> str:
        return "Data Analysts earn INR 500,000 median salary."


class _PermissiveEmbedder:
    """Negative test embedder mapping every query onto the first chunk vector."""

    def __init__(self) -> None:
        self._base = [0.0] * EMBEDDING_DIMENSION
        self._base[0] = 1.0

    def embed_text(self, text_value: str, *, task_type: TaskType) -> list[float]:  # noqa: ARG002
        return list(self._base)


class _PermissiveNoRefusalLlm:
    """Negative test LLM that cites the first chunk even on unanswerable queries."""

    model_name = "permissive-test-llm"

    def generate_answer(
        self,
        *,
        question: str,  # noqa: ARG002
        chunks: Sequence[RetrievedChunk],
    ) -> str:
        first = chunks[0]
        return f"Claim based on [{first.chunk_id}]."


def test_golden_dataset_provenance_and_split() -> None:
    """Verify 15 grounded + 5 unanswerable split and mandatory provenance on every record."""
    dataset = load_golden_dataset(DEFAULT_GOLDEN_CASES_PATH)
    assert len(dataset.cases) == 20
    grounded = [case for case in dataset.cases if case.category == "grounded"]
    unanswerable = [case for case in dataset.cases if case.category == "unanswerable"]
    assert len(grounded) == 15
    assert len(unanswerable) == 5

    for case in dataset.cases:
        assert case.source_url.startswith("https://")
        assert case.collected_at.isoformat() == "2026-02-01"
        assert isinstance(case.is_mock, bool)

    raw_payload: dict[str, Any] = json.loads(DEFAULT_GOLDEN_CASES_PATH.read_text(encoding="utf-8"))
    bad_payload = dict(raw_payload)
    bad_payload["cases"] = raw_payload["cases"][:10]
    with pytest.raises(ValueError, match=">=15 grounded \\+ >=5 unanswerable"):
        GoldenRagDataset.model_validate(bad_payload)

    expanded_path = DEFAULT_GOLDEN_CASES_PATH.parent / "rag_golden_40.json"
    expanded = load_golden_dataset(expanded_path)
    assert len(expanded.cases) == 40
    assert sum(1 for case in expanded.cases if case.category == "grounded") == 30
    assert sum(1 for case in expanded.cases if case.category == "unanswerable") == 10


def test_offline_expanded_40_rag_eval_passes() -> None:
    """Verify expanded 40-question offline eval achieves >=95% adherence and 100% refusal."""
    expanded_path = DEFAULT_GOLDEN_CASES_PATH.parent / "rag_golden_40.json"
    report = evaluate_rag_offline(cases_path=expanded_path)
    assert report.passed is True
    assert report.total_cases == 40
    assert report.grounded_total == 30
    assert report.unanswerable_total == 10
    assert report.grounded_citation_adherence_pct >= 95.0
    assert report.unanswerable_refusal_rate_pct == 100.0
    assert app.dependency_overrides == {}


def test_offline_golden_rag_eval_passes_and_cli_exits_zero(
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Verify full 20-question offline eval achieves >=95% adherence and 100% refusal."""
    report = evaluate_rag_offline()
    assert report.passed is True
    assert report.total_cases == 20
    assert report.grounded_total == 15
    assert report.grounded_passed == 15
    assert report.grounded_citation_adherence_pct == 100.0
    assert report.unanswerable_total == 5
    assert report.unanswerable_passed == 5
    assert report.unanswerable_refusal_rate_pct == 100.0
    assert app.dependency_overrides == {}

    exit_code = main(["--offline"])
    out = capsys.readouterr().out
    assert exit_code == 0
    assert "RAG EVAL PASSED:" in out
    assert "100.00% >= 95.00%" in out
    assert "100.00% >= 100.00%" in out


def test_negative_fabricated_or_missing_citation_triggers_refusal_and_fails_gate(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Fabricated or missing [chunk_id] forces refusal and causes CLI exit code 1."""
    fabricated_report = evaluate_rag_offline(llm_provider=_FabricatingLlmProvider())
    assert fabricated_report.passed is False
    assert fabricated_report.grounded_passed == 0
    assert fabricated_report.grounded_citation_adherence_pct == 0.0
    assert all(
        res.refused and res.citation_count == 0
        for res in fabricated_report.results
        if res.category == "grounded"
    )

    uncited_report = evaluate_rag_offline(llm_provider=_MissingCitationLlmProvider())
    assert uncited_report.passed is False
    assert uncited_report.grounded_passed == 0

    # CLI must return exit code 1 when adherence gate fails
    monkeypatch.setattr(
        eval_rag,
        "evaluate_rag_offline",
        lambda **_kwargs: fabricated_report,
    )
    exit_code = main(["--offline"])
    err = capsys.readouterr().err
    assert exit_code == 1
    assert "RAG EVAL FAILED:" in err


def test_negative_refusal_gate_failure_returns_exit_code_one(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Missing-fact non-refusal causes refusal rate < 100% and CLI exit code 1."""
    broken_refusal_report = evaluate_rag_offline(
        embedding_provider=_PermissiveEmbedder(),
        llm_provider=_PermissiveNoRefusalLlm(),
    )
    assert broken_refusal_report.passed is False
    assert broken_refusal_report.unanswerable_passed == 0
    assert broken_refusal_report.unanswerable_refusal_rate_pct == 0.0

    monkeypatch.setattr(
        eval_rag,
        "evaluate_rag_offline",
        lambda **_kwargs: broken_refusal_report,
    )
    exit_code = main(["--offline"])
    err = capsys.readouterr().err
    assert exit_code == 1
    assert "RAG EVAL FAILED:" in err


def test_offline_helpers_and_live_mode_wiring(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Cover edge-case refusal helpers, missing-file error handling, and --live wiring."""
    with pytest.raises(ValueError, match="empty"):
        OfflineCorpusEmbeddingProvider([])

    provider = OfflineGroundedAdvisorProvider()
    assert provider.generate_answer(question="What?", chunks=[]) == REFUSAL_MESSAGE
    sample_chunk = RetrievedChunk(
        chunk_id="chunk_sql",
        node_id="skill_sql",
        title="SQL",
        content="SQL uses CTEs and window functions.",
        source_url="https://www.postgresql.org/docs/",
        collected_at=load_golden_dataset().cases[0].collected_at,
        is_mock=False,
        similarity=0.88,
    )
    assert (
        provider.generate_answer(question="quantum astrophysics", chunks=[sample_chunk])
        == REFUSAL_MESSAGE
    )

    missing_code = main(["--cases", str(tmp_path / "missing.json"), "--offline"])
    assert missing_code == 1
    assert "RAG EVAL ERROR:" in capsys.readouterr().err

    # Verify --live CLI wiring without real network calls
    sample_report = evaluate_rag_offline()
    live_report = sample_report.model_copy(update={"mode": "live"})
    monkeypatch.setattr(eval_rag, "evaluate_rag_live", lambda **_kwargs: live_report)
    assert main(["--live"]) == 0
    assert "PathPulse Golden RAG Evaluation (LIVE):" in capsys.readouterr().out
    assert evaluate_rag_live.__name__ == "evaluate_rag_live"
