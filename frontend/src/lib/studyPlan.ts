import type {
  RoadmapEdgeItem,
  RoadmapNodeItem,
  StarterProjectItem,
} from "@/types/api";

export const STUDY_PROGRESS_STORAGE_KEY = "pathpulse_study_progress_v1";
export const MAX_STUDY_PROGRESS_KEYS = 500;
export const STUDY_PROGRESS_SEPARATOR = "::";

export type StudyPlanStepKind = "skill" | "tool" | "project";

export interface StudyPlanStep {
  weekNumber: number;
  itemNodeId: string;
  progressKey: string;
  title: string;
  kind: StudyPlanStepKind;
  focusLabel: string;
  milestone: string;
}

export interface StudyPlanResult {
  targetNodeId: string;
  targetNodeTitle: string;
  totalWeeks: number;
  excludedKnownCount: number;
  excludedKnownTitles: string[];
  steps: StudyPlanStep[];
}

export function buildStudyStepProgressKey(
  roleNodeId: string,
  itemNodeId: string
): string {
  return `${roleNodeId}${STUDY_PROGRESS_SEPARATOR}${itemNodeId}`;
}

function isValidStudyProgressKey(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const sepIndex = value.indexOf(STUDY_PROGRESS_SEPARATOR);
  if (sepIndex <= 0) {
    return false;
  }
  const roleId = value.slice(0, sepIndex).trim();
  const itemId = value.slice(sepIndex + STUDY_PROGRESS_SEPARATOR.length).trim();
  return roleId.length > 0 && itemId.length > 0 && value.length <= 240;
}

export function loadStudyProgressKeys(): string[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(STUDY_PROGRESS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const seen = new Set<string>();
    const keys: string[] = [];
    for (const item of parsed) {
      if (!isValidStudyProgressKey(item) || seen.has(item)) {
        continue;
      }
      seen.add(item);
      keys.push(item);
      if (keys.length >= MAX_STUDY_PROGRESS_KEYS) {
        break;
      }
    }
    return keys;
  } catch {
    return [];
  }
}

export function saveStudyProgressKeys(keys: readonly string[]): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const key of keys) {
      if (!isValidStudyProgressKey(key) || seen.has(key)) {
        continue;
      }
      seen.add(key);
      unique.push(key);
      if (unique.length >= MAX_STUDY_PROGRESS_KEYS) {
        break;
      }
    }
    window.localStorage.setItem(
      STUDY_PROGRESS_STORAGE_KEY,
      JSON.stringify(unique)
    );
    return true;
  } catch {
    return false;
  }
}

export function toggleStudyProgressKey(
  keys: readonly string[],
  progressKey: string
): string[] {
  if (!isValidStudyProgressKey(progressKey)) {
    return [...keys];
  }
  if (keys.includes(progressKey)) {
    return keys.filter((key) => key !== progressKey);
  }
  return [...keys, progressKey].slice(-MAX_STUDY_PROGRESS_KEYS);
}

export function resetRoleStudyProgress(
  keys: readonly string[],
  roleNodeId: string
): string[] {
  const prefix = `${roleNodeId}${STUDY_PROGRESS_SEPARATOR}`;
  return keys.filter((key) => !key.startsWith(prefix));
}

function normalizeProjectItemId(project: StarterProjectItem): string {
  if (project.node_id && project.node_id.trim().length > 0) {
    return project.node_id.trim();
  }
  const slug = project.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `project_${slug || "starter"}`;
}

function compareTextAscii(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

export function buildStudyPlan(params: {
  targetNodeId: string;
  targetNodeTitle: string;
  allNodes: readonly RoadmapNodeItem[];
  allEdges: readonly RoadmapEdgeItem[];
  knownSkillIds: readonly string[];
  starterProjects: readonly StarterProjectItem[];
}): StudyPlanResult {
  const {
    targetNodeId,
    targetNodeTitle,
    allNodes,
    allEdges,
    knownSkillIds,
    starterProjects,
  } = params;

  const nodeById = new Map<string, RoadmapNodeItem>();
  for (const node of allNodes) {
    nodeById.set(node.node_id, node);
  }

  const requiredSkills: RoadmapNodeItem[] = [];
  const seenSkillIds = new Set<string>();
  const edgeProjects: StarterProjectItem[] = [];
  const seenProjectIds = new Set<string>();

  for (const edge of allEdges) {
    if (edge.source_node_id !== targetNodeId) {
      continue;
    }
    const target = nodeById.get(edge.target_node_id);
    if (!target) {
      continue;
    }
    if (
      edge.edge_type === "requires" &&
      (target.node_type === "skill" || target.node_type === "tool") &&
      !seenSkillIds.has(target.node_id)
    ) {
      seenSkillIds.add(target.node_id);
      requiredSkills.push(target);
    } else if (
      (edge.edge_type === "builds_to" || edge.edge_type === "requires") &&
      target.node_type === "project" &&
      !seenProjectIds.has(target.node_id)
    ) {
      seenProjectIds.add(target.node_id);
      edgeProjects.push({
        node_id: target.node_id,
        title: target.title,
        summary: target.summary,
        source_url: target.source_url,
      });
    }
  }

  // Sort deterministically: core skills first, then tools, then ASCII title/node_id tie-break.
  requiredSkills.sort((a, b) => {
    if (a.node_type !== b.node_type) {
      return a.node_type === "skill" ? -1 : 1;
    }
    const titleCmp = compareTextAscii(a.title, b.title);
    if (titleCmp !== 0) {
      return titleCmp;
    }
    return compareTextAscii(a.node_id, b.node_id);
  });

  const knownSet = new Set(knownSkillIds);
  const excludedKnownTitles: string[] = [];
  const missingSkills: RoadmapNodeItem[] = [];

  for (const skill of requiredSkills) {
    if (knownSet.has(skill.node_id)) {
      excludedKnownTitles.push(skill.title);
    } else {
      missingSkills.push(skill);
    }
  }

  const effectiveProjectsSource =
    starterProjects.length > 0 ? starterProjects : edgeProjects;
  const uniqueProjects: Array<{ itemNodeId: string; title: string }> = [];
  const seenNormalizedProj = new Set<string>();
  for (const proj of effectiveProjectsSource) {
    const trimmedTitle = proj.title.trim();
    if (!trimmedTitle) {
      continue;
    }
    const itemNodeId = normalizeProjectItemId(proj);
    if (seenNormalizedProj.has(itemNodeId)) {
      continue;
    }
    seenNormalizedProj.add(itemNodeId);
    uniqueProjects.push({ itemNodeId, title: trimmedTitle });
  }
  uniqueProjects.sort((a, b) => {
    const titleCmp = compareTextAscii(a.title, b.title);
    return titleCmp !== 0 ? titleCmp : compareTextAscii(a.itemNodeId, b.itemNodeId);
  });

  const steps: StudyPlanStep[] = [];
  let weekCursor = 1;

  for (const skill of missingSkills) {
    const isTool = skill.node_type === "tool";
    steps.push({
      weekNumber: weekCursor,
      itemNodeId: skill.node_id,
      progressKey: buildStudyStepProgressKey(targetNodeId, skill.node_id),
      title: skill.title,
      kind: isTool ? "tool" : "skill",
      focusLabel: isTool
        ? "Hands-on setup & core workflow practice"
        : "Core concepts & guided problem solving",
      milestone: isTool
        ? `Configure ${skill.title} and complete a small guided task.`
        : `Practice ${skill.title} fundamentals and document key notes.`,
    });
    weekCursor += 1;
  }

  for (const proj of uniqueProjects) {
    steps.push({
      weekNumber: weekCursor,
      itemNodeId: proj.itemNodeId,
      progressKey: buildStudyStepProgressKey(targetNodeId, proj.itemNodeId),
      title: proj.title,
      kind: "project",
      focusLabel: "Portfolio capstone & documentation",
      milestone: `Build "${proj.title}" and publish code/results in a clean README.`,
    });
    weekCursor += 1;
  }

  return {
    targetNodeId,
    targetNodeTitle,
    totalWeeks: steps.length,
    excludedKnownCount: excludedKnownTitles.length,
    excludedKnownTitles,
    steps,
  };
}
