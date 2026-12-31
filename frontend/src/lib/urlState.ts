import type { AudienceMode, MomentumTier } from "@/types/api";

export type TierFilterValue = "all" | MomentumTier;

export const MAX_URL_SKILLS = 50;

export interface ParsedUrlState {
  mode: AudienceMode | null;
  nodeId: string | null;
  tier: TierFilterValue | null;
  skills: string[];
  hasAnyParam: boolean;
}

export interface RoadmapUrlState {
  mode: AudienceMode;
  nodeId: string | null;
  tier: TierFilterValue;
  skills: readonly string[];
}

function isAudienceMode(value: string): value is AudienceMode {
  return value === "student" || value === "graduate";
}

function isMomentumTier(value: string): value is MomentumTier {
  return value === "green" || value === "orange" || value === "red";
}

export function normalizeSkillIdList(rawIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const rawId of rawIds) {
    const trimmed = rawId.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
    if (result.length >= MAX_URL_SKILLS) {
      break;
    }
  }

  return result;
}

export function parseRoadmapUrlParams(search: string): ParsedUrlState {
  const params = new URLSearchParams(search);
  const rawMode = params.get("mode")?.trim() ?? "";
  const rawNode = params.get("node")?.trim() ?? "";
  const rawTier = params.get("tier")?.trim() ?? "";
  const rawSkills = params.get("skills") ?? "";

  const mode = isAudienceMode(rawMode) ? rawMode : null;
  const nodeId = rawNode.length > 0 ? rawNode : null;
  const tier: TierFilterValue | null = isMomentumTier(rawTier) ? rawTier : null;
  const skills = rawSkills
    ? normalizeSkillIdList(rawSkills.split(","))
    : [];

  return {
    mode,
    nodeId,
    tier,
    skills,
    hasAnyParam:
      params.has("mode") ||
      params.has("node") ||
      params.has("tier") ||
      params.has("skills"),
  };
}

export function buildRoadmapUrlSearch(state: RoadmapUrlState): string {
  const params = new URLSearchParams();
  params.set("mode", state.mode);

  if (state.nodeId && state.nodeId.trim().length > 0) {
    params.set("node", state.nodeId.trim());
  }

  if (state.mode === "graduate" && state.tier !== "all") {
    params.set("tier", state.tier);
  }

  // Always preserve deduplicated, capped skills in the URL (even while in student mode)
  // so switching back to graduate mode retains the user's checked Skill-Gap skills.
  const normalizedSkills = normalizeSkillIdList(state.skills);
  if (normalizedSkills.length > 0) {
    params.set("skills", normalizedSkills.join(","));
  }

  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

export function buildShareableUrl(
  currentHref: string,
  state: RoadmapUrlState
): string {
  const nextSearch = buildRoadmapUrlSearch(state);
  try {
    const parsed = new URL(currentHref);
    parsed.search = nextSearch;
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return `${currentHref.split(/[?#]/)[0]}${nextSearch}`;
  }
}
