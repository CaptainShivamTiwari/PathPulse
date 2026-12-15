import type {
  AudienceMode,
  ContentFlagCreateRequest,
  ContentFlagCreateResponse,
  MomentumTier,
  NodeDetailResponse,
  NodeForecastResponse,
  RoadmapResponse,
  RoiCalculateRequest,
  RoiCalculateResponse,
  SearchResponse,
  SearchResultItem,
  SkillGapSimulateRequest,
  SkillGapSimulateResponse,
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

function isNodeForecastResponse(value: unknown): value is NodeForecastResponse {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.node_id === "string" &&
    typeof value.forecast_available === "boolean" &&
    typeof value.horizon_years === "number" &&
    typeof value.sample_size === "number" &&
    typeof value.unit === "string" &&
    typeof value.source_url === "string" &&
    typeof value.collected_at === "string" &&
    typeof value.has_mock_data === "boolean" &&
    typeof value.limitation_note === "string" &&
    Array.isArray(value.points)
  );
}

function isContentFlagCreateResponse(
  value: unknown
): value is ContentFlagCreateResponse {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.flag_id === "number" &&
    typeof value.node_id === "string" &&
    (value.status === "open" ||
      value.status === "reviewed" ||
      value.status === "resolved" ||
      value.status === "dismissed") &&
    typeof value.created_at === "string"
  );
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === "string")
  );
}

function isSkillGapSimulateResponse(
  value: unknown
): value is SkillGapSimulateResponse {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.target_role_id === "string" &&
    typeof value.readiness_pct === "number" &&
    isStringArray(value.completed_skill_ids) &&
    isStringArray(value.missing_bridge_skill_ids) &&
    isStringArray(value.recommended_project_ids) &&
    typeof value.estimated_prep_weeks === "number" &&
    typeof value.has_mock_data === "boolean"
  );
}

function isRoiCalculateResponse(value: unknown): value is RoiCalculateResponse {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.node_id === "string" &&
    (value.tier_key === "govt" ||
      value.tier_key === "private" ||
      value.tier_key === "self_paced") &&
    typeof value.tier_label === "string" &&
    typeof value.duration_months === "number" &&
    typeof value.tuition_used_inr === "number" &&
    typeof value.total_outlay_inr === "number" &&
    typeof value.entry_salary_p25_inr === "number" &&
    typeof value.entry_salary_median_inr === "number" &&
    typeof value.entry_salary_p75_inr === "number" &&
    typeof value.estimated_monthly_savings_inr === "number" &&
    typeof value.payback_months_p25 === "number" &&
    typeof value.payback_months_median === "number" &&
    typeof value.payback_months_p75 === "number" &&
    typeof value.source_url === "string" &&
    typeof value.collected_at === "string" &&
    typeof value.is_mock === "boolean" &&
    typeof value.has_mock_data === "boolean"
  );
}

function isSearchResultItem(value: unknown): value is SearchResultItem {
  if (!isRecord(value)) {
    return false;
  }
  const validTier =
    value.tier === null ||
    value.tier === "green" ||
    value.tier === "orange" ||
    value.tier === "red";
  const validScore =
    value.momentum_score === null || typeof value.momentum_score === "number";
  return (
    typeof value.node_id === "string" &&
    typeof value.title === "string" &&
    (value.mode === "student" || value.mode === "graduate") &&
    typeof value.node_type === "string" &&
    validTier &&
    validScore &&
    typeof value.last_verified === "string" &&
    typeof value.is_mock === "boolean"
  );
}

function isSearchResponse(value: unknown): value is SearchResponse {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.query === "string" &&
    typeof value.has_mock_data === "boolean" &&
    Array.isArray(value.results) &&
    value.results.every(isSearchResultItem)
  );
}

interface RequestOptions {
  method?: "GET" | "POST";
  body?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

async function requestJsonWithTimeout<T>(
  url: string,
  validator: (value: unknown) => value is T,
  options: RequestOptions = {}
): Promise<T> {
  const { method = "GET", body, signal, timeoutMs = 8000 } = options;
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
    const headers: Record<string, string> = { Accept: "application/json" };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const response = await fetch(url, {
      method,
      headers,
      body,
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      let detail = `API request failed with HTTP ${response.status}.`;
      try {
        const errorBody: unknown = await response.json();
        if (isRecord(errorBody) && typeof errorBody.detail === "string") {
          detail = errorBody.detail;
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
  return requestJsonWithTimeout(
    `${baseUrl}/api/v1/roadmaps?${params.toString()}`,
    isRoadmapResponse,
    { signal }
  );
}

export async function fetchNodeDetail(
  nodeId: string,
  signal?: AbortSignal
): Promise<NodeDetailResponse> {
  const baseUrl = resolveApiBaseUrl();
  return requestJsonWithTimeout(
    `${baseUrl}/api/v1/nodes/${encodeURIComponent(nodeId)}`,
    isNodeDetailResponse,
    { signal }
  );
}

export async function fetchNodeForecast(
  nodeId: string,
  signal?: AbortSignal
): Promise<NodeForecastResponse | null> {
  const baseUrl = resolveApiBaseUrl();
  try {
    return await requestJsonWithTimeout(
      `${baseUrl}/api/v1/nodes/${encodeURIComponent(nodeId)}/forecast`,
      isNodeForecastResponse,
      { signal }
    );
  } catch (error: unknown) {
    if (error instanceof ApiClientError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export async function submitContentFlag(
  payload: ContentFlagCreateRequest,
  signal?: AbortSignal
): Promise<ContentFlagCreateResponse> {
  const baseUrl = resolveApiBaseUrl();
  return requestJsonWithTimeout(
    `${baseUrl}/api/v1/flags`,
    isContentFlagCreateResponse,
    {
      method: "POST",
      body: JSON.stringify(payload),
      signal,
    }
  );
}

export async function calculateNodeRoi(
  payload: RoiCalculateRequest,
  signal?: AbortSignal
): Promise<RoiCalculateResponse> {
  const baseUrl = resolveApiBaseUrl();
  return requestJsonWithTimeout(
    `${baseUrl}/api/v1/roi/calculate`,
    isRoiCalculateResponse,
    {
      method: "POST",
      body: JSON.stringify(payload),
      signal,
    }
  );
}

export async function simulateSkillGap(
  payload: SkillGapSimulateRequest,
  signal?: AbortSignal
): Promise<SkillGapSimulateResponse> {
  const baseUrl = resolveApiBaseUrl();
  return requestJsonWithTimeout(
    `${baseUrl}/api/v1/simulator/skill-gap`,
    isSkillGapSimulateResponse,
    {
      method: "POST",
      body: JSON.stringify(payload),
      signal,
    }
  );
}

export interface SearchNodesParams {
  q: string;
  mode?: AudienceMode;
  tier?: MomentumTier;
  limit?: number;
}

export async function searchNodes(
  params: SearchNodesParams,
  signal?: AbortSignal
): Promise<SearchResponse> {
  const baseUrl = resolveApiBaseUrl();
  const query = new URLSearchParams({ q: params.q });
  if (params.mode) {
    query.set("mode", params.mode);
  }
  if (params.tier) {
    query.set("tier", params.tier);
  }
  if (params.limit !== undefined) {
    query.set("limit", String(params.limit));
  }
  return requestJsonWithTimeout(
    `${baseUrl}/api/v1/search?${query.toString()}`,
    isSearchResponse,
    { signal }
  );
}
