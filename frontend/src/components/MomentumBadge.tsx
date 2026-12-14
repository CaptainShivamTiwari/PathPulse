import { AlertTriangle, RefreshCw, TrendingUp } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { MomentumTier } from "@/types/api";

interface TierVisualConfig {
  label: string;
  Icon: LucideIcon;
  containerClass: string;
  hexSummary: string;
}

const TIER_CONFIG: Record<MomentumTier, TierVisualConfig> = {
  green: {
    label: "High Growth & Resilient",
    Icon: TrendingUp,
    containerClass:
      "bg-[#ECFDF5] text-[#065F46] border-[#059669]",
    hexSummary: "#ECFDF5 / #065F46",
  },
  orange: {
    label: "Volatile / Skill-Dependent",
    Icon: AlertTriangle,
    containerClass:
      "bg-[#FFFBEB] text-[#92400E] border-[#D97706]",
    hexSummary: "#FFFBEB / #92400E",
  },
  red: {
    label: "Contracting / Pivot Recommended",
    Icon: RefreshCw,
    containerClass:
      "bg-[#FEF2F2] text-[#991B1B] border-[#DC2626]",
    hexSummary: "#FEF2F2 / #991B1B",
  },
};

export interface MomentumBadgeProps {
  tier: MomentumTier;
  score?: number;
  showHexHint?: boolean;
}

export function getTierHexSummary(tier: MomentumTier): string {
  return TIER_CONFIG[tier].hexSummary;
}

export function MomentumBadge({
  tier,
  score,
  showHexHint = false,
}: MomentumBadgeProps) {
  const { label, Icon, containerClass, hexSummary } = TIER_CONFIG[tier];

  return (
    <div className="inline-flex flex-col gap-1">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold leading-tight ${containerClass}`}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
        {score !== undefined && (
          <span className="ml-1 rounded bg-white/75 px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums">
            {score.toFixed(1)}
          </span>
        )}
      </span>
      {showHexHint && (
        <span className="font-mono text-[11px] text-slate-500">
          WCAG AA: {hexSummary}
        </span>
      )}
    </div>
  );
}
