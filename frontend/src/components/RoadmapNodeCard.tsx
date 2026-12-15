import { Handle, Position } from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";
import type { RoadmapFlowNode } from "@/lib/roadmapLayout";
import type { NodeType } from "@/types/api";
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

export function RoadmapNodeCard({ data }: NodeProps<RoadmapFlowNode>) {
  const { item, isSelected, onSelectNode, onInspectMomentum } = data;
  const typeStyle = NODE_TYPE_STYLES[item.node_type];

  return (
    <div
      data-testid={`roadmap-node-${item.node_id}`}
      className={`w-[272px] rounded-2xl border bg-white p-3.5 text-left shadow-sm transition ${
        isSelected
          ? "border-[#0F172A] ring-2 ring-[#0F172A]/25 shadow-md"
          : "border-slate-200 hover:border-slate-400"
      }`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-slate-400"
      />

      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${typeStyle.badgeClass}`}
        >
          {typeStyle.label}
        </span>

        {item.is_mock && (
          <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
            DEMO
          </span>
        )}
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
