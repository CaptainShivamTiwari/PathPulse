import type {
  AudienceMode,
  NodeDetailResponse,
  RoadmapResponse,
} from "@/types/api";

export type ApiErrorKind = "http" | "network" | "timeout" | "invalid_payload";

export class ApiClientError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;

  constructor(message: string, kind: ApiErrorKind, status?: number) {
    super(message);
    this.name = "ApiClientError";
    this.kind = kind;
    this.status = status;
  }
}

export function resolveApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  const base =
    configured && configured.length > 0 ? configured : "http://127.0.0.1:8000";
  return base.replace(/\/+$/, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRoadmapResponse(value: unknown): value is RoadmapResponse {
  if (!isRecord(value)) {
    return false;
  }
  return (
    (value.mode === "student" || value.mode === "graduate") &&
    typeof value.has_mock_data === "boolean" &&
    Array.isArray(value.nodes) &&
    Array.isArray(value.edges)
  );
}

function isNodeDetailResponse(value: unknown): value is NodeDetailResponse {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.node_id === "string" &&
    typeof value.title === "string" &&
    (value.mode === "student" || value.mode === "graduate") &&
    typeof value.has_mock_data === "boolean" &&
    Array.isArray(value.roi_profiles) &&
    Array.isArray(value.pivot_suggestions) &&
    Array.isArray(value.starter_projects)
  );
}

async function fetchJsonWithTimeout<T>(
  url: string,
  validator: (value: unknown) => value is T,
  signal?: AbortSignal,
  timeoutMs = 8000
): Promise<T> {
  const controller = new AbortController();
  const handleParentAbort = () => controller.abort();

  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener("abort", handleParentAbort, { once: true });
    }
  }

  let didTimeout = false;
  const timeoutId = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      let detail = `API request failed with HTTP ${response.status}.`;
      try {
        const body: unknown = await response.json();
        if (isRecord(body) && typeof body.detail === "string") {
          detail = body.detail;
        }
      } catch {
        // Ignore non-JSON error body.
      }
      throw new ApiClientError(detail, "http", response.status);
    }

    const payload: unknown = await response.json();
    if (!validator(payload)) {
      throw new ApiClientError(
        "Received unexpected response shape from PathPulse API.",
        "invalid_payload"
      );
    }

    return payload;
  } catch (error: unknown) {
    if (error instanceof ApiClientError) {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      if (didTimeout) {
        throw new ApiClientError(
          "PathPulse API request timed out. Please retry.",
          "timeout"
        );
      }
      throw error;
    }
    throw new ApiClientError(
      "Unable to reach PathPulse API. Ensure FastAPI is running and reachable.",
      "network"
    );
  } finally {
    clearTimeout(timeoutId);
    if (signal) {
      signal.removeEventListener("abort", handleParentAbort);
    }
  }
}

export async function fetchRoadmap(
  mode: AudienceMode,
  signal?: AbortSignal
): Promise<RoadmapResponse> {
  const baseUrl = resolveApiBaseUrl();
  const params = new URLSearchParams({ mode });
  return fetchJsonWithTimeout(
    `${baseUrl}/api/v1/roadmaps?${params.toString()}`,
    isRoadmapResponse,
    signal
  );
}

export async function fetchNodeDetail(
  nodeId: string,
  signal?: AbortSignal
): Promise<NodeDetailResponse> {
  const baseUrl = resolveApiBaseUrl();
  return fetchJsonWithTimeout(
    `${baseUrl}/api/v1/nodes/${encodeURIComponent(nodeId)}`,
    isNodeDetailResponse,
    signal
  );
}
