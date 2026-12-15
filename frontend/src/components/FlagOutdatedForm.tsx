"use client";

import { useId, useState } from "react";
import type { FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flag,
  Loader2,
} from "lucide-react";
import { ApiClientError, submitContentFlag } from "@/lib/api";
import type {
  ContentFlagCreateResponse,
  FlagReason,
} from "@/types/api";

export interface FlagOutdatedFormProps {
  nodeId: string;
  nodeTitle: string;
}

const FLAG_REASON_OPTIONS: readonly { value: FlagReason; label: string }[] = [
  { value: "outdated_fee", label: "Outdated Fee / Tuition" },
  { value: "wrong_eligibility", label: "Wrong Eligibility / Exam Rule" },
  { value: "stale_salary", label: "Stale Salary Benchmark" },
  { value: "broken_link", label: "Broken or Dead Source Link" },
  { value: "other", label: "Other Inaccuracy" },
];

function isValidHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Unable to submit outdated-info report right now. Please try again.";
}

export function FlagOutdatedForm({
  nodeId,
  nodeTitle,
}: FlagOutdatedFormProps) {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [reason, setReason] = useState<FlagReason>("outdated_fee");
  const [details, setDetails] = useState<string>("");
  const [suggestedSourceUrl, setSuggestedSourceUrl] = useState<string>("");

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedFlag, setSubmittedFlag] =
    useState<ContentFlagCreateResponse | null>(null);

  const panelId = useId();
  const reasonId = useId();
  const detailsId = useId();
  const urlId = useId();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) {
      return;
    }

    const trimmedDetails = details.trim();
    if (!trimmedDetails) {
      setValidationError(
        "Please describe what looks outdated or inaccurate before submitting."
      );
      return;
    }

    const trimmedUrl = suggestedSourceUrl.trim();
    if (trimmedUrl.length > 0 && !isValidHttpUrl(trimmedUrl)) {
      setValidationError(
        "Suggested source URL must start with http:// or https://."
      );
      return;
    }

    setValidationError(null);
    setSubmitError(null);
    setSubmitting(true);

    try {
      const created = await submitContentFlag({
        node_id: nodeId,
        reason,
        details: trimmedDetails,
        suggested_source_url: trimmedUrl.length > 0 ? trimmedUrl : null,
      });
      setSubmittedFlag(created);
      setDetails("");
      setSuggestedSourceUrl("");
    } catch (error: unknown) {
      setSubmitError(getErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Flag outdated information"
      data-testid="flag-outdated-section"
      className="rounded-xl border border-slate-200 bg-slate-50/80"
    >
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        data-testid="flag-outdated-toggle"
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
      >
        <span className="inline-flex items-center gap-2">
          <Flag className="h-4 w-4 text-amber-700" aria-hidden="true" />
          <span>Flag Outdated Info</span>
        </span>
        {isOpen ? (
          <ChevronUp className="h-4 w-4 text-slate-500" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
        )}
      </button>

      {isOpen && (
        <div
          id={panelId}
          className="border-t border-slate-200 bg-white px-3.5 py-3.5 rounded-b-xl"
        >
          <p className="text-xs leading-relaxed text-slate-600">
            Spot a stale fee, salary figure, or broken link on{" "}
            <strong className="font-semibold text-slate-900">
              {nodeTitle}
            </strong>
            ? Log a maintainer review flag below.
          </p>

          {submittedFlag && (
            <div
              role="status"
              data-testid="flag-submit-success"
              className="mt-3 flex items-start gap-2 rounded-xl border border-[#059669] bg-[#ECFDF5] p-3 text-xs text-[#065F46]"
            >
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">
                  Report logged for maintainer review
                </p>
                <p className="mt-0.5 font-mono text-[11px]">
                  Flag #{submittedFlag.flag_id} • Status:{" "}
                  {submittedFlag.status}
                </p>
              </div>
            </div>
          )}

          {validationError && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{validationError}</span>
            </div>
          )}

          {submitError && (
            <div
              role="alert"
              data-testid="flag-submit-error"
              className="mt-3 flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-900"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{submitError}</span>
            </div>
          )}

          <form
            onSubmit={(event) => void handleSubmit(event)}
            className="mt-3 space-y-3"
            noValidate
          >
            <div>
              <label
                htmlFor={reasonId}
                className="block text-xs font-semibold text-slate-700"
              >
                Issue Category
              </label>
              <select
                id={reasonId}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value as FlagReason);
                  setSubmittedFlag(null);
                }}
                disabled={submitting}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15 disabled:bg-slate-100"
              >
                {FLAG_REASON_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor={detailsId}
                className="block text-xs font-semibold text-slate-700"
              >
                What needs updating? <span className="text-red-700">*</span>
              </label>
              <textarea
                id={detailsId}
                rows={3}
                maxLength={2000}
                required
                value={details}
                onChange={(event) => {
                  setDetails(event.target.value);
                  setValidationError(null);
                  setSubmitError(null);
                  setSubmittedFlag(null);
                }}
                disabled={submitting}
                placeholder="e.g., 2026 fee schedule or median entry package changed on official portal."
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15 disabled:bg-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor={urlId}
                className="block text-xs font-semibold text-slate-700"
              >
                Official Source URL (optional)
              </label>
              <input
                id={urlId}
                type="url"
                maxLength={500}
                value={suggestedSourceUrl}
                onChange={(event) => {
                  setSuggestedSourceUrl(event.target.value);
                  setValidationError(null);
                }}
                disabled={submitting}
                placeholder="https://..."
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15 disabled:bg-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              data-testid="flag-submit-button"
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-4 text-xs font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                  <span>Submitting Report...</span>
                </>
              ) : (
                <span>Submit Outdated Info Flag</span>
              )}
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
