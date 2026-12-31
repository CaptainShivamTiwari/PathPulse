import { memo } from "react";
import type { ComponentType } from "react";
import { Handle, Position } from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";
import {
  CheckCircle2,
  FolderGit2,
  PlusCircle,
  Target,
} from "lucide-react";
import type { RoadmapFlowNode } from "@/lib/roadmapLayout";
import type { NodeType, SkillGapOverlayState } from "@/types/api";
import { MomentumBadge } from "@/components/MomentumBadge";

const NODE_TYPE_STYLES: Record<NodeType, { label: string; badgeClass: string }> = {
  stage: {
    label: "Stage",
    badgeClass: "border-slate-300 bg-slate-100 text-slate-700",
  },
  exam: {
    label: "Exam",
    badgeClass: "border-amber-300 bg-amber-50 text-amber-900",
  },
  degree: {
    label: "Degree",
    badgeClass: "border-sky-300 bg-sky-50 text-sky-900",
  },
  specialization: {
    label: "Specialization",
    badgeClass: "border-teal-300 bg-teal-50 text-teal-900",
  },
  role: {
    label: "Job Role",
    badgeClass: "border-emerald-300 bg-emerald-50 text-emerald-900",
  },
  skill: {
    label: "Skill",
    badgeClass: "border-blue-300 bg-blue-50 text-blue-900",
  },
  tool: {
    label: "Tool",
    badgeClass: "border-cyan-300 bg-cyan-50 text-cyan-900",
  },
  project: {
    label: "Project",
    badgeClass: "border-indigo-300 bg-indigo-50 text-indigo-900",
  },
};

interface OverlayCardConfig {
  cardClass: string;
  tagLabel: string | null;
  tagClass: string;
  Icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }> | null;
}

const OVERLAY_CARD_CONFIG: Record<SkillGapOverlayState, OverlayCardConfig> = {
  target: {
    cardClass:
      "border-2 border-[#0F172A] bg-[#F8FAFC] ring-4 ring-[#0F172A]/15",
    tagLabel: "Target",
    tagClass: "border-[#0F172A] bg-[#0F172A] text-white",
    Icon: Target,
  },
  completed: {
    cardClass: "border-2 border-[#059669] bg-[#ECFDF5]",
    tagLabel: "Completed",
    tagClass: "border-[#059669] bg-white text-[#065F46]",
    Icon: CheckCircle2,
  },
  missing: {
    cardClass: "border-2 border-dashed border-[#D97706] bg-[#FFFBEB]",
    tagLabel: "Bridge Skill",
    tagClass: "border-[#D97706] bg-white text-[#92400E]",
    Icon: PlusCircle,
  },
  project: {
    cardClass: "border-2 border-[#4F46E5] bg-[#EEF2FF]",
    tagLabel: "Starter Project",
    tagClass: "border-[#4F46E5] bg-white text-[#3730A3]",
    Icon: FolderGit2,
  },
  unrelated: {
    cardClass: "border border-[#CBD5E1] bg-white opacity-40",
    tagLabel: null,
    tagClass: "",
    Icon: null,
  },
};

function RoadmapNodeCardComponent({ data }: NodeProps<RoadmapFlowNode>) {
  const {
    item,
    isSelected,
    overlayState,
    isPathHighlighted = false,
    isDimmed = false,
    onSelectNode,
    onInspectMomentum,
  } = data;
  const typeStyle = NODE_TYPE_STYLES[item.node_type];
  const overlayConfig = overlayState ? OVERLAY_CARD_CONFIG[overlayState] : null;
  const OverlayIcon = overlayConfig?.Icon ?? null;

  const surfaceClass = overlayConfig
    ? `${overlayConfig.cardClass}${
        isSelected ? " shadow-md ring-2 ring-[#0F172A]/25" : ""
      }`
    : isSelected
      ? "border border-[#0F172A] bg-white ring-2 ring-[#0F172A]/25 shadow-md"
      : isPathHighlighted
        ? "border border-sky-600 bg-white ring-2 ring-sky-200 shadow-sm"
        : isDimmed
          ? "border border-slate-200 bg-white opacity-30"
          : "border border-slate-200 bg-white hover:border-slate-400";

  return (
    <div
      data-testid={`roadmap-node-${item.node_id}`}
      data-overlay-state={overlayState ?? undefined}
      data-dimmed={isDimmed && !overlayConfig ? "true" : undefined}
      data-highlighted={isPathHighlighted && !overlayConfig ? "true" : undefined}
      className={`w-[272px] rounded-2xl p-3.5 text-left shadow-sm transition ${surfaceClass}`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-slate-400"
      />

      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span
          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${typeStyle.badgeClass}`}
        >
          {typeStyle.label}
        </span>

        <div className="flex items-center gap-1.5">
          {overlayConfig?.tagLabel && OverlayIcon && (
            <span
              data-testid={`overlay-tag-${item.node_id}`}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${overlayConfig.tagClass}`}
            >
              <OverlayIcon className="h-3 w-3" aria-hidden={true} />
              <span>{overlayConfig.tagLabel}</span>
            </span>
          )}

          {item.is_mock && (
            <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
              DEMO
            </span>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => onSelectNode(item.node_id)}
        className="mt-2 block w-full cursor-pointer rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
      >
        <h3 className="text-sm font-bold leading-snug text-[#0F172A]">
          {item.title}
        </h3>
        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
          {item.summary}
        </p>
      </button>

      {item.momentum && (
        <div className="mt-2.5 border-t border-slate-100 pt-2.5">
          <MomentumBadge
            tier={item.momentum.tier}
            score={item.momentum.momentum_score}
            lowConfidenceWarning={item.momentum.low_confidence_warning}
            onClick={(event) => {
              event.stopPropagation();
              onInspectMomentum(item.node_id);
            }}
            ariaLabel={`Inspect Market Momentum score breakdown for ${item.title}`}
          />
        </div>
      )}

      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-slate-400"
      />
    </div>
  );
}

export const RoadmapNodeCard = memo(RoadmapNodeCardComponent);
