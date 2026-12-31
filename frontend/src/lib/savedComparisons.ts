import type { AudienceMode, RoadmapNodeItem } from "@/types/api";

export const SAVED_COMPARISONS_STORAGE_KEY = "pathpulse_saved_compares_v1";
export const MAX_SAVED_COMPARISONS = 20;

export interface SavedComparisonPair {
  pair_key: string;
  mode: AudienceMode;
  node_a_id: string;
  node_a_title: string;
  node_b_id: string;
  node_b_title: string;
  saved_at: string;
}

export function buildComparisonPairKey(nodeIdA: string, nodeIdB: string): string {
  const ordered = nodeIdA <= nodeIdB ? [nodeIdA, nodeIdB] : [nodeIdB, nodeIdA];
  return `${ordered[0]}::${ordered[1]}`;
}

function isSavedComparisonPair(value: unknown): value is SavedComparisonPair {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const validMode = record.mode === "student" || record.mode === "graduate";
  if (
    typeof record.pair_key !== "string" ||
    !validMode ||
    typeof record.node_a_id !== "string" ||
    record.node_a_id.trim().length === 0 ||
    typeof record.node_a_title !== "string" ||
    record.node_a_title.trim().length === 0 ||
    typeof record.node_b_id !== "string" ||
    record.node_b_id.trim().length === 0 ||
    typeof record.node_b_title !== "string" ||
    record.node_b_title.trim().length === 0 ||
    typeof record.saved_at !== "string"
  ) {
    return false;
  }
  if (record.node_a_id === record.node_b_id) {
    return false;
  }
  return (
    record.pair_key ===
    buildComparisonPairKey(record.node_a_id, record.node_b_id)
  );
}

export function createSavedComparisonFromNodes(
  nodeA: RoadmapNodeItem,
  nodeB: RoadmapNodeItem,
  savedAtIso?: string
): SavedComparisonPair {
  const ordered =
    nodeA.node_id <= nodeB.node_id ? [nodeA, nodeB] : [nodeB, nodeA];
  return {
    pair_key: buildComparisonPairKey(nodeA.node_id, nodeB.node_id),
    mode: nodeA.mode,
    node_a_id: ordered[0].node_id,
    node_a_title: ordered[0].title,
    node_b_id: ordered[1].node_id,
    node_b_title: ordered[1].title,
    saved_at: savedAtIso ?? new Date().toISOString().slice(0, 10),
  };
}

export function loadSavedComparisons(): SavedComparisonPair[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(SAVED_COMPARISONS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const seenKeys = new Set<string>();
    const pairs: SavedComparisonPair[] = [];
    for (const item of parsed) {
      if (!isSavedComparisonPair(item) || seenKeys.has(item.pair_key)) {
        continue;
      }
      seenKeys.add(item.pair_key);
      pairs.push(item);
      if (pairs.length >= MAX_SAVED_COMPARISONS) {
        break;
      }
    }
    return pairs;
  } catch {
    return [];
  }
}

export function saveSavedComparisons(
  pairs: readonly SavedComparisonPair[]
): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    const seen = new Set<string>();
    const deduped: SavedComparisonPair[] = [];
    for (const pair of pairs) {
      if (seen.has(pair.pair_key)) {
        continue;
      }
      seen.add(pair.pair_key);
      deduped.push(pair);
      if (deduped.length >= MAX_SAVED_COMPARISONS) {
        break;
      }
    }
    window.localStorage.setItem(
      SAVED_COMPARISONS_STORAGE_KEY,
      JSON.stringify(deduped)
    );
    return true;
  } catch {
    return false;
  }
}

export function refreshSavedComparisonsFromNodes(
  pairs: readonly SavedComparisonPair[],
  liveNodes: readonly RoadmapNodeItem[]
): { pairs: SavedComparisonPair[]; changed: boolean } {
  if (pairs.length === 0 || liveNodes.length === 0) {
    return { pairs: [...pairs], changed: false };
  }
  const nodeById = new Map<string, RoadmapNodeItem>();
  for (const node of liveNodes) {
    nodeById.set(node.node_id, node);
  }
  let changed = false;
  const next = pairs.map((pair) => {
    const liveA = nodeById.get(pair.node_a_id);
    const liveB = nodeById.get(pair.node_b_id);
    const nextTitleA = liveA?.title ?? pair.node_a_title;
    const nextTitleB = liveB?.title ?? pair.node_b_title;
    if (nextTitleA === pair.node_a_title && nextTitleB === pair.node_b_title) {
      return pair;
    }
    changed = true;
    return {
      ...pair,
      node_a_title: nextTitleA,
      node_b_title: nextTitleB,
    };
  });
  return { pairs: next, changed };
}
