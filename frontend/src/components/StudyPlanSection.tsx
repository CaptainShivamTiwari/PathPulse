"use client";

import { CalendarCheck, RotateCcw } from "lucide-react";
import type { StudyPlanResult, StudyPlanStepKind } from "@/lib/studyPlan";

export interface StudyPlanSectionProps {
  plan: StudyPlanResult;
  completedKeys: ReadonlySet<string>;
  onToggleStep: (progressKey: string) => void;
  onResetPlan: () => void;
}

const KIND_BADGE_CLASS: Record<StudyPlanStepKind, string> = {
  skill: "border-sky-200 bg-sky-50 text-sky-900",
  tool: "border-indigo-200 bg-indigo-50 text-indigo-900",
  project: "border-emerald-200 bg-emerald-50 text-emerald-900",
};

const KIND_LABEL: Record<StudyPlanStepKind, string> = {
  skill: "Skill",
  tool: "Tool",
  project: "Project",
};

export function StudyPlanSection({
  plan,
  completedKeys,
  onToggleStep,
  onResetPlan,
}: StudyPlanSectionProps) {
  if (plan.steps.length === 0) {
    return null;
  }

  const completedCount = plan.steps.filter((step) =>
    completedKeys.has(step.progressKey)
  ).length;
  const totalCount = plan.steps.length;
  const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <section
      id="study-plan-section"
      aria-labelledby="study-plan-heading"
      data-testid="study-plan-section"
      className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3
            id="study-plan-heading"
            className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
          >
            <CalendarCheck
              className="h-3.5 w-3.5 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
            <span>Week-by-Week Action Plan</span>
          </h3>
          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
            Suggested self-paced sequence ({plan.totalWeeks}{" "}
            {plan.totalWeeks === 1 ? "week" : "weeks"}).
            {plan.excludedKnownCount > 0
              ? ` Excluding ${plan.excludedKnownCount} already-known ${plan.excludedKnownCount === 1 ? "skill" : "skills"}.`
              : ""}
          </p>
        </div>

        <span
          data-testid="study-plan-progress"
          className="inline-flex shrink-0 items-center rounded-full border border-slate-300 bg-white px-2.5 py-1 font-mono text-[11px] font-bold text-[#0F172A]"
        >
          {completedCount} / {totalCount} done
        </span>
      </div>

      {/* Progress Bar */}
      <div
        role="progressbar"
        aria-valuenow={completedCount}
        aria-valuemin={0}
        aria-valuemax={totalCount}
        aria-label={`Action plan progress: ${completedCount} of ${totalCount} steps completed`}
        className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
      >
        <div
          className="h-full rounded-full bg-[#059669] transition-all duration-200"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Sequenced Week Steps */}
      <ol className="space-y-2">
        {plan.steps.map((step) => {
          const checked = completedKeys.has(step.progressKey);
          return (
            <li key={step.progressKey} className="min-w-0">
              <label
                data-testid={`study-plan-step-${step.itemNodeId}`}
                className={`flex min-h-[44px] w-full cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 text-xs transition ${
                  checked
                    ? "border-[#059669] bg-[#ECFDF5] text-[#065F46]"
                    : "border-slate-200 bg-white text-slate-800 hover:border-slate-400"
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggleStep(step.progressKey)}
                  className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[#059669]"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-wide text-slate-500">
                      Week {step.weekNumber}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${KIND_BADGE_CLASS[step.kind]}`}
                    >
                      {KIND_LABEL[step.kind]}
                    </span>
                  </div>
                  <p
                    className={`mt-0.5 break-words text-xs font-bold leading-snug ${
                      checked ? "text-[#065F46] line-through" : "text-[#0F172A]"
                    }`}
                  >
                    {step.title}
                  </p>
                  <p
                    className={`mt-0.5 break-words text-[11px] leading-relaxed ${
                      checked ? "text-[#065F46]/90" : "text-slate-600"
                    }`}
                  >
                    {step.milestone}
                  </p>
                </div>
              </label>
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2">
        <span className="text-[10px] text-slate-500">
          Progress saves locally in this browser.
        </span>
        <button
          type="button"
          data-testid="study-plan-reset-button"
          disabled={completedCount === 0}
          onClick={onResetPlan}
          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Reset Progress</span>
        </button>
      </div>
    </section>
  );
}
