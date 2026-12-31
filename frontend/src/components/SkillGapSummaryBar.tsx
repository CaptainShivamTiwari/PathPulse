"use client";

import {
  CalendarCheck,
  CheckCircle2,
  FolderGit2,
  PlusCircle,
  RotateCcw,
  SlidersHorizontal,
  Target,
} from "lucide-react";
import type { SkillGapSimulateResponse } from "@/types/api";

export interface SkillGapSummaryBarProps {
  result: SkillGapSimulateResponse;
  targetRoleTitle: string;
  currentBackground: string;
  onEdit: () => void;
  onViewActionPlan?: () => void;
  onReset: () => void;
}

export function SkillGapSummaryBar({
  result,
  targetRoleTitle,
  currentBackground,
  onEdit,
  onViewActionPlan,
  onReset,
}: SkillGapSummaryBarProps) {
  return (
    <section
      aria-label="Skill-Gap Simulator summary"
      data-testid="skill-gap-summary-bar"
      className="sticky top-[73px] z-20 rounded-2xl border border-slate-300 bg-white/95 px-4 py-3 shadow-sm backdrop-blur"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0F172A] px-2.5 py-1 text-xs font-semibold text-white">
            <Target className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
            <span>{targetRoleTitle}</span>
          </span>
          <span className="text-xs font-medium text-slate-500">
            From: <strong className="text-slate-800">{currentBackground}</strong>
          </span>
          <span
            aria-hidden="true"
            className="hidden h-4 w-px bg-slate-300 sm:inline-block"
          />
          <span className="font-semibold text-slate-900">
            Readiness:{" "}
            <span data-testid="skill-gap-readiness">
              {result.readiness_pct}%
            </span>
          </span>
          <span className="text-slate-300" aria-hidden="true">
            |
          </span>
          <span className="font-semibold text-[#065F46]">
            Completed:{" "}
            <span data-testid="skill-gap-completed-count">
              {result.completed_skill_ids.length}
            </span>
          </span>
          <span className="text-slate-300" aria-hidden="true">
            |
          </span>
          <span className="font-semibold text-[#92400E]">
            Bridge Skills:{" "}
            <span data-testid="skill-gap-missing-count">
              {result.missing_bridge_skill_ids.length}
            </span>
          </span>
          <span className="text-slate-300" aria-hidden="true">
            |
          </span>
          <span className="font-semibold text-slate-900">
            Est. Prep:{" "}
            <span data-testid="skill-gap-prep-weeks">
              {result.estimated_prep_weeks} weeks
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onViewActionPlan && (
            <button
              type="button"
              onClick={onViewActionPlan}
              data-testid="skill-gap-view-plan-button"
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#059669] bg-[#ECFDF5] px-3 text-xs font-semibold text-[#065F46] transition hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View Action Plan</span>
            </button>
          )}
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Edit Skills</span>
          </button>
          <button
            type="button"
            onClick={onReset}
            data-testid="skill-gap-reset-button"
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-slate-900 bg-[#0F172A] px-3 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Overlay</span>
          </button>
        </div>
      </div>

      {/* Overlay Legend Row */}
      <div className="mt-2.5 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2 text-[11px] font-semibold">
        <span className="inline-flex items-center gap-1 rounded-full border border-[#0F172A] bg-[#F8FAFC] px-2 py-0.5 text-[#0F172A]">
          <Target className="h-3 w-3" aria-hidden="true" />
          Target
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#ECFDF5] px-2 py-0.5 text-[#065F46]">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          Completed
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-[#D97706] bg-[#FFFBEB] px-2 py-0.5 text-[#92400E]">
          <PlusCircle className="h-3 w-3" aria-hidden="true" />
          Bridge Skill
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-[#4F46E5] bg-[#EEF2FF] px-2 py-0.5 text-[#3730A3]">
          <FolderGit2 className="h-3 w-3" aria-hidden="true" />
          Starter Project ({result.recommended_project_ids.length})
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-[#CBD5E1] bg-white px-2 py-0.5 text-slate-500">
          Unrelated (dimmed)
        </span>
      </div>
    </section>
  );
}
