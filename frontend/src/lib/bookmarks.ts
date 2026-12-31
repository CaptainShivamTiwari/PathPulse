import type {
  AudienceMode,
  MomentumTier,
  NodeType,
  RoadmapNodeItem,
} from "@/types/api";

export const BOOKMARKS_STORAGE_KEY = "pathpulse_bookmarks_v1";
export const MAX_BOOKMARKS = 50;

export interface SavedBookmark {
  node_id: string;
  title: string;
  mode: AudienceMode;
  node_type: NodeType;
  tier: MomentumTier | null;
  momentum_score: number | null;
  saved_at: string;
}

const VALID_NODE_TYPES = new Set<NodeType>([
  "stage",
  "exam",
  "degree",
  "specialization",
  "role",
  "skill",
  "tool",
  "project",
]);

function isSavedBookmark(value: unknown): value is SavedBookmark {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const validMode = record.mode === "student" || record.mode === "graduate";
  const validNodeType =
    typeof record.node_type === "string" &&
    VALID_NODE_TYPES.has(record.node_type as NodeType);
  const validTier =
    record.tier === null ||
    record.tier === "green" ||
    record.tier === "orange" ||
    record.tier === "red";
  const validScore =
    record.momentum_score === null ||
    (typeof record.momentum_score === "number" &&
      Number.isFinite(record.momentum_score));

  return (
    typeof record.node_id === "string" &&
    record.node_id.trim().length > 0 &&
    typeof record.title === "string" &&
    record.title.trim().length > 0 &&
    validMode &&
    validNodeType &&
    validTier &&
    validScore &&
    typeof record.saved_at === "string"
  );
}

export function createBookmarkFromNode(
  node: RoadmapNodeItem,
  savedAtIso?: string
): SavedBookmark {
  return {
    node_id: node.node_id,
    title: node.title,
    mode: node.mode,
    node_type: node.node_type,
    tier: node.momentum?.tier ?? null,
    momentum_score: node.momentum?.momentum_score ?? null,
    saved_at: savedAtIso ?? new Date().toISOString().slice(0, 10),
  };
}

export function loadBookmarks(): SavedBookmark[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(BOOKMARKS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const seen = new Set<string>();
    const bookmarks: SavedBookmark[] = [];
    for (const item of parsed) {
      if (!isSavedBookmark(item) || seen.has(item.node_id)) {
        continue;
      }
      seen.add(item.node_id);
      bookmarks.push(item);
      if (bookmarks.length >= MAX_BOOKMARKS) {
        break;
      }
    }
    return bookmarks;
  } catch {
    return [];
  }
}

export function saveBookmarks(bookmarks: readonly SavedBookmark[]): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    const capped = bookmarks.slice(0, MAX_BOOKMARKS);
    window.localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(capped));
    return true;
  } catch {
    return false;
  }
}

export function refreshBookmarksFromNodes(
  bookmarks: readonly SavedBookmark[],
  liveNodes: readonly RoadmapNodeItem[]
): { bookmarks: SavedBookmark[]; changed: boolean } {
  if (bookmarks.length === 0 || liveNodes.length === 0) {
    return { bookmarks: [...bookmarks], changed: false };
  }
  const nodeById = new Map<string, RoadmapNodeItem>();
  for (const node of liveNodes) {
    nodeById.set(node.node_id, node);
  }

  let changed = false;
  const next = bookmarks.map((bookmark) => {
    const live = nodeById.get(bookmark.node_id);
    if (!live) {
      return bookmark;
    }
    const nextTier = live.momentum?.tier ?? null;
    const nextScore = live.momentum?.momentum_score ?? null;
    if (
      bookmark.title === live.title &&
      bookmark.mode === live.mode &&
      bookmark.node_type === live.node_type &&
      bookmark.tier === nextTier &&
      bookmark.momentum_score === nextScore
    ) {
      return bookmark;
    }
    changed = true;
    return {
      ...bookmark,
      title: live.title,
      mode: live.mode,
      node_type: live.node_type,
      tier: nextTier,
      momentum_score: nextScore,
    };
  });

  return { bookmarks: next, changed };
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback for non-secure or restricted contexts.
    }
  }

  if (typeof document === "undefined") {
    return false;
  }

  let textarea: HTMLTextAreaElement | null = null;
  try {
    textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    if (textarea && textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
  }
}
