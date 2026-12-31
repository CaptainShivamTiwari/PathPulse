"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckSquare,
  Loader2,
  Target,
  X,
} from "lucide-react";
import type { RoadmapNodeItem, SkillGapSimulateRequest } from "@/types/api";

export interface SkillGapSimulatorModalProps {
  isOpen: boolean;
  roles: readonly RoadmapNodeItem[];
  skills: readonly RoadmapNodeItem[];
  initialBackground: string;
  initialTargetRoleId: string;
  initialKnownSkillIds: readonly string[];
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (payload: SkillGapSimulateRequest) => void;
}

const BACKGROUND_PRESETS: readonly string[] = [
  "B.E. ECE",
  "B.Tech CSE / IT",
  "B.Sc CS / Data Science",
  "BCA",
  "Other STEM Graduate",
];

export function SkillGapSimulatorModal({
  isOpen,
  roles,
  skills,
  initialBackground,
  initialTargetRoleId,
  initialKnownSkillIds,
  submitting,
  error,
  onClose,
  onSubmit,
}: SkillGapSimulatorModalProps) {
  const [background, setBackground] = useState<string>(initialBackground);
  const [targetRoleId, setTargetRoleId] = useState<string>(initialTargetRoleId);
  const [knownSkillIds, setKnownSkillIds] = useState<string[]>([
    ...initialKnownSkillIds,
  ]);
  const [validationError, setValidationError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const previousFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) {
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previousFocused?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const toggleSkill = (skillId: string) => {
    setKnownSkillIds((prev) =>
      prev.includes(skillId)
        ? prev.filter((id) => id !== skillId)
        : [...prev, skillId]
    );
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedBg = background.trim();
    const trimmedRole = targetRoleId.trim();

    if (!trimmedBg) {
      setValidationError("Enter or select your current academic background.");
      return;
    }
    if (!trimmedRole) {
      setValidationError("Select a target role from the Graduate roadmap.");
      return;
    }

    setValidationError(null);
    onSubmit({
      current_background: trimmedBg,
      known_skill_ids: knownSkillIds,
      target_role_id: trimmedRole,
    });
  };

  const displayError = validationError ?? error;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="skill-gap-modal-title"
        aria-describedby="skill-gap-modal-subtitle"
        data-testid="skill-gap-modal"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 bg-[#0F172A] px-6 py-4 text-white">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10">
              <Target className="h-5 w-5 text-sky-300" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="skill-gap-modal-title"
                className="text-lg font-bold tracking-tight"
              >
                Skill-Gap &amp; Career Pivot Simulator
              </h2>
              <p
                id="skill-gap-modal-subtitle"
                className="mt-0.5 text-xs text-slate-300"
              >
                Compare your existing skills against a target role to highlight
                Completed Nodes, Missing Bridge Skills, and Starter Projects.
              </p>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close Skill-Gap Simulator"
            className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl text-slate-300 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col overflow-y-auto px-6 py-5"
        >
          <div className="space-y-5">
            {/* Academic / Career Background */}
            <div>
              <label
                htmlFor="skill-gap-background"
                className="block text-xs font-bold uppercase tracking-wide text-slate-700"
              >
                Current Background
              </label>
              <input
                id="skill-gap-background"
                type="text"
                value={background}
                onChange={(event) => setBackground(event.target.value)}
                placeholder="e.g. B.E. ECE"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {BACKGROUND_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setBackground(preset)}
                    className={`min-h-[32px] cursor-pointer rounded-full border px-2.5 text-xs font-medium transition ${
                      background === preset
                        ? "border-[#0F172A] bg-[#0F172A] text-white"
                        : "border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Target Role Select */}
            <div>
              <label
                htmlFor="skill-gap-target-role"
                className="block text-xs font-bold uppercase tracking-wide text-slate-700"
              >
                Target Role
              </label>
              <select
                id="skill-gap-target-role"
                value={targetRoleId}
                onChange={(event) => setTargetRoleId(event.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              >
                {roles.length === 0 ? (
                  <option value="">No target roles loaded</option>
                ) : (
                  roles.map((role) => (
                    <option key={role.node_id} value={role.node_id}>
                      {role.title}
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Known Skills Checklist */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Skills &amp; Tools You Already Know ({knownSkillIds.length}{" "}
                  selected)
                </span>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setKnownSkillIds(skills.map((skill) => skill.node_id))
                    }
                    className="cursor-pointer font-semibold text-slate-700 underline underline-offset-2 hover:text-slate-950"
                  >
                    Select All
                  </button>
                  <span aria-hidden="true" className="text-slate-300">
                    |
                  </span>
                  <button
                    type="button"
                    onClick={() => setKnownSkillIds([])}
                    className="cursor-pointer font-semibold text-slate-700 underline underline-offset-2 hover:text-slate-950"
                  >
                    Clear
                  </button>
                </div>
              </div>

              {skills.length === 0 ? (
                <p className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
                  No skill or tool nodes are present in the active Graduate
                  roadmap.
                </p>
              ) : (
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {skills.map((skill) => {
                    const checked = knownSkillIds.includes(skill.node_id);
                    return (
                      <label
                        key={skill.node_id}
                        data-testid={`skill-option-${skill.node_id}`}
                        className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition ${
                          checked
                            ? "border-[#059669] bg-[#ECFDF5] text-[#065F46]"
                            : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSkill(skill.node_id)}
                          className="h-4 w-4 shrink-0 accent-[#059669]"
                        />
                        <span className="flex-1 font-medium">{skill.title}</span>
                        <span className="rounded border border-slate-200 bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500">
                          {skill.node_type}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {displayError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-red-700"
                  aria-hidden="true"
                />
                <span>{displayError}</span>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 pt-4">
            <p className="text-[11px] text-slate-600">
              Applying updates the target role&apos;s{" "}
              <strong className="text-[#0F172A]">Week-by-Week Action Plan</strong>{" "}
              (excluding skills you already checked off).
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || roles.length === 0}
              data-testid="skill-gap-submit-button"
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                  <span>Simulating...</span>
                </>
              ) : (
                <>
                  <CheckSquare className="h-4 w-4" aria-hidden="true" />
                  <span>Apply Skill-Gap Overlay</span>
                </>
              )}
            </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
