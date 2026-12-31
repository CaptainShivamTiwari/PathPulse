import { isAdvisorQueryResponse } from "@/lib/api";
import type { AdvisorQueryResponse } from "@/types/api";

export const ADVISOR_THREAD_STORAGE_KEY = "pathpulse_advisor_thread_v1";
export const MAX_ADVISOR_THREAD_TURNS = 20;

export interface AdvisorThreadTurn {
  id: string;
  question: string;
  nodeId: string | null;
  nodeTitle: string | null;
  createdAt: string;
  response: AdvisorQueryResponse;
}

let turnIdCounter = 0;

export function createAdvisorTurnId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  turnIdCounter += 1;
  return `turn-${Date.now()}-${turnIdCounter}`;
}

export function isAdvisorThreadTurn(value: unknown): value is AdvisorThreadTurn {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const validNodeId =
    record.nodeId === null ||
    (typeof record.nodeId === "string" && record.nodeId.trim().length > 0);
  const validNodeTitle =
    record.nodeTitle === null || typeof record.nodeTitle === "string";

  return (
    typeof record.id === "string" &&
    record.id.trim().length > 0 &&
    typeof record.question === "string" &&
    record.question.trim().length > 0 &&
    validNodeId &&
    validNodeTitle &&
    typeof record.createdAt === "string" &&
    isAdvisorQueryResponse(record.response)
  );
}

export function loadAdvisorThread(): AdvisorThreadTurn[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.sessionStorage.getItem(ADVISOR_THREAD_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const seenIds = new Set<string>();
    const validTurns: AdvisorThreadTurn[] = [];
    for (const item of parsed) {
      if (!isAdvisorThreadTurn(item) || seenIds.has(item.id)) {
        continue;
      }
      seenIds.add(item.id);
      validTurns.push(item);
    }
    return validTurns.slice(-MAX_ADVISOR_THREAD_TURNS);
  } catch {
    return [];
  }
}

export function saveAdvisorThread(turns: readonly AdvisorThreadTurn[]): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    const capped = turns.slice(-MAX_ADVISOR_THREAD_TURNS);
    window.sessionStorage.setItem(
      ADVISOR_THREAD_STORAGE_KEY,
      JSON.stringify(capped)
    );
    return true;
  } catch {
    return false;
  }
}

export function clearAdvisorThreadStorage(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.removeItem(ADVISOR_THREAD_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors in private/restricted browsing contexts.
  }
}

export function appendAdvisorThreadTurn(
  turns: readonly AdvisorThreadTurn[],
  nextTurn: AdvisorThreadTurn
): AdvisorThreadTurn[] {
  return [...turns, nextTurn].slice(-MAX_ADVISOR_THREAD_TURNS);
}

export function hasMockInAdvisorThread(
  turns: readonly AdvisorThreadTurn[]
): boolean {
  return turns.some((turn) => turn.response.has_mock_data);
}
