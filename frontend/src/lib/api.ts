import type {
  AdvisorCitationItem,
  AdvisorQueryRequest,
  AdvisorQueryResponse,
  AudienceMode,
  ContentFlagCreateRequest,
  ContentFlagCreateResponse,
  FactorKey,
  MethodologyResponse,
  MethodologyRoleRow,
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
  SourceAuthorityItem,
} from "@/types/api";

export type ApiErrorKind = "http" | "network" | "timeout" | "invalid_payload";

export const COLD_START_WINDOW_MS = 60_000;
export const COLD_START_RETRY_DELAY_MS = 2_500;

export function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

export function isColdStartRetryableError(error: unknown): boolean {
  if (isBrowserOffline()) {
    return false;
  }
  if (!(error instanceof ApiClientError)) {
    return false;
  }
  if (error.kind === "timeout" || error.kind === "network") {
    return true;
  }
  return (
    error.kind === "http" &&
    (error.status === 502 || error.status === 503 || error.status === 504)
  );
}

export class ApiClientError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    kind: ApiErrorKind,
    status?: number,
    retryAfterSeconds?: number
  ) {
    super(message);
    this.name = "ApiClientError";
    this.kind = kind;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function parseRetryAfterSeconds(headerValue: string | null): number | undefined {
  if (!headerValue) {
    return undefined;
  }
  const trimmed = headerValue.trim();
  if (!trimmed) {
    return undefined;
  }
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number.parseInt(trimmed, 10);
    return Number.isFinite(parsed) ? Math.max(1, parsed) : undefined;
  }
  const parsedDateMs = Date.parse(trimmed);
  if (Number.isFinite(parsedDateMs)) {
    return Math.max(1, Math.ceil((parsedDateMs - Date.now()) / 1000));
  }
  return undefined;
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

function isAdvisorCitationItem(value: unknown): value is AdvisorCitationItem {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.chunk_id === "string" &&
    (value.node_id === null || typeof value.node_id === "string") &&
    typeof value.title === "string" &&
    typeof value.source_url === "string" &&
    typeof value.collected_at === "string"
  );
}

export function isAdvisorQueryResponse(value: unknown): value is AdvisorQueryResponse {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.answer === "string" &&
    typeof value.refused === "boolean" &&
    typeof value.cached === "boolean" &&
    Array.isArray(value.citations) &&
    value.citations.every(isAdvisorCitationItem) &&
    typeof value.has_mock_data === "boolean"
  );
}

const FACTOR_KEYS: readonly FactorKey[] = ["G", "C", "S", "A", "D"];

function isValidTier(value: unknown): value is MomentumTier {
  return value === "green" || value === "orange" || value === "red";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}

function isMethodologyRoleRow(value: unknown): value is MethodologyRoleRow {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.node_id === "string" &&
    typeof value.title === "string" &&
    isFiniteNumber(value.official_rank) &&
    isFiniteNumber(value.momentum_score) &&
    isValidTier(value.tier) &&
    isFiniteNumber(value.growth_score) &&
    isFiniteNumber(value.competition_score) &&
    isFiniteNumber(value.salary_score) &&
    isFiniteNumber(value.resilience_score) &&
    isFiniteNumber(value.confidence_score) &&
    typeof value.low_confidence_warning === "boolean" &&
    typeof value.forecast_available === "boolean" &&
    isNullableNumber(value.backtest_mape) &&
    isNullableNumber(value.sample_size)
  );
}

function isSourceAuthorityItem(value: unknown): value is SourceAuthorityItem {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.source_id === "string" &&
    typeof value.title === "string" &&
    typeof value.publisher === "string" &&
    typeof value.source_url === "string" &&
    typeof value.collected_at === "string" &&
    isStringArray(value.target_tables) &&
    typeof value.is_mock === "boolean"
  );
}

function isMethodologyResponse(value: unknown): value is MethodologyResponse {
  if (!isRecord(value)) {
    return false;
  }
  if (
    !isRecord(value.health) ||
    !isRecord(value.health.counts) ||
    !isRecord(value.formula) ||
    !isRecord(value.formula.default_weights) ||
    !isRecord(value.formula.thresholds) ||
    !isRecord(value.forecast) ||
    !isRecord(value.rag) ||
    !isRecord(value.backtest_summary)
  ) {
    return false;
  }

  const weights = value.formula.default_weights;
  const hasAllWeights = FACTOR_KEYS.every((key) => isFiniteNumber(weights[key]));
  const thresholds = value.formula.thresholds;
  const hasThresholds =
    isFiniteNumber(thresholds.green_composite_min) &&
    isFiniteNumber(thresholds.green_growth_min) &&
    isFiniteNumber(thresholds.orange_composite_min) &&
    isFiniteNumber(thresholds.low_confidence_threshold);

  return (
    typeof value.generated_at === "string" &&
    value.health.database_status === "connected" &&
    typeof value.health.has_mock_data === "boolean" &&
    typeof value.health.pgvector_enabled === "boolean" &&
    hasAllWeights &&
    hasThresholds &&
    Array.isArray(value.formula.factors) &&
    typeof value.rag.embedding_model === "string" &&
    isFiniteNumber(value.rag.similarity_threshold) &&
    (value.sources_origin === "manifest" ||
      value.sources_origin === "database_fallback") &&
    Array.isArray(value.roles) &&
    value.roles.every(isMethodologyRoleRow) &&
    Array.isArray(value.sources) &&
    value.sources.every(isSourceAuthorityItem)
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
      let detail =
        response.status === 503
          ? "The AI Advisor is temporarily unavailable due to an upstream service issue. Please try again later."
          : `API request failed with HTTP ${response.status}.`;
      try {
        const errorBody: unknown = await response.json();
        if (isRecord(errorBody) && typeof errorBody.detail === "string") {
          detail = errorBody.detail;
        }
      } catch {
        // Ignore non-JSON error body.
      }
      const retryAfterSeconds = parseRetryAfterSeconds(
        response.headers.get("Retry-After")
      );
      throw new ApiClientError(detail, "http", response.status, retryAfterSeconds);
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

export async function queryAdvisor(
  payload: AdvisorQueryRequest,
  signal?: AbortSignal
): Promise<AdvisorQueryResponse> {
  const baseUrl = resolveApiBaseUrl();
  return requestJsonWithTimeout(
    `${baseUrl}/api/v1/advisor/query`,
    isAdvisorQueryResponse,
    {
      method: "POST",
      body: JSON.stringify(payload),
      signal,
      timeoutMs: 30000,
    }
  );
}

export async function fetchMethodology(
  signal?: AbortSignal
): Promise<MethodologyResponse> {
  const baseUrl = resolveApiBaseUrl();
  return requestJsonWithTimeout(
    `${baseUrl}/api/v1/methodology`,
    isMethodologyResponse,
    { signal }
  );
}
