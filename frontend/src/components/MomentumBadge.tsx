import type { MouseEvent } from "react";
import { AlertTriangle, RefreshCw, TrendingUp } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { MomentumTier } from "@/types/api";

interface TierVisualConfig {
  label: string;
  Icon: LucideIcon;
  containerClass: string;
  solidAccentClass: string;
  hexSummary: string;
}

export const TIER_CONFIG: Record<MomentumTier, TierVisualConfig> = {
  green: {
    label: "High Growth & Resilient",
    Icon: TrendingUp,
    containerClass:
      "bg-[#ECFDF5] text-[#065F46] border-[#059669]",
    solidAccentClass: "bg-[#047857] text-white",
    hexSummary: "#ECFDF5 / #065F46",
  },
  orange: {
    label: "Volatile / Skill-Dependent",
    Icon: AlertTriangle,
    containerClass:
      "bg-[#FFFBEB] text-[#92400E] border-[#D97706]",
    solidAccentClass: "bg-[#B45309] text-white",
    hexSummary: "#FFFBEB / #92400E",
  },
  red: {
    label: "Contracting / Pivot Recommended",
    Icon: RefreshCw,
    containerClass:
      "bg-[#FEF2F2] text-[#991B1B] border-[#DC2626]",
    solidAccentClass: "bg-[#B91C1C] text-white",
    hexSummary: "#FEF2F2 / #991B1B",
  },
};

export interface MomentumBadgeProps {
  tier: MomentumTier;
  score?: number;
  lowConfidenceWarning?: boolean;
  showHexHint?: boolean;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  ariaLabel?: string;
  className?: string;
}

export function getTierHexSummary(tier: MomentumTier): string {
  return TIER_CONFIG[tier].hexSummary;
}

export function MomentumBadge({
  tier,
  score,
  lowConfidenceWarning = false,
  showHexHint = false,
  onClick,
  ariaLabel,
  className = "",
}: MomentumBadgeProps) {
  const { label, Icon, containerClass, hexSummary } = TIER_CONFIG[tier];

  const badgeContent = (
    <>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="text-left">{label}</span>
      {score !== undefined && (
        <span className="ml-0.5 rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums">
          {score.toFixed(1)}
        </span>
      )}
    </>
  );

  return (
    <div className={`inline-flex flex-col gap-1 ${className}`}>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          aria-label={
            ariaLabel ??
            `Open Market Momentum breakdown: ${label}${
              score !== undefined ? `, score ${score.toFixed(1)}` : ""
            }`
          }
          className={`nodrag nopan inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold leading-tight transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${containerClass}`}
        >
          {badgeContent}
        </button>
      ) : (
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold leading-tight ${containerClass}`}
        >
          {badgeContent}
        </span>
      )}

      {lowConfidenceWarning && (
        <span className="text-[11px] font-medium text-[#92400E]">
          Limited Data Coverage
        </span>
      )}

      {showHexHint && (
        <span className="font-mono text-[11px] text-slate-500">
          WCAG AA: {hexSummary}
        </span>
      )}
    </div>
  );
}
