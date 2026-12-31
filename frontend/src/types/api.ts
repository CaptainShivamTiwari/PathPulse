export type AudienceMode = "student" | "graduate";

export type NodeType =
  | "stage"
  | "exam"
  | "degree"
  | "specialization"
  | "role"
  | "skill"
  | "tool"
  | "project";

export type EdgeType = "pathway" | "requires" | "builds_to" | "pivot";

export type MomentumTier = "green" | "orange" | "red";

export type RoiTierKey = "govt" | "private" | "self_paced";

export type FactorKey = "G" | "C" | "S" | "A" | "D";

export type FlagReason =
  | "outdated_fee"
  | "wrong_eligibility"
  | "stale_salary"
  | "broken_link"
  | "other";

export type FlagStatus = "open" | "reviewed" | "resolved" | "dismissed";

export interface HealthResponse {
  status: "ok" | "degraded";
  database: "connected" | "disconnected";
  environment: string;
  last_etl_update: string | null;
  has_mock_data?: boolean;
}

export interface RoadmapMomentumSummary {
  momentum_score: number;
  tier: MomentumTier;
  formula_version: string;
  low_confidence_warning: boolean;
}

export interface RoadmapNodeItem {
  node_id: string;
  slug: string;
  title: string;
  mode: AudienceMode;
  node_type: NodeType;
  summary: string;
  last_verified: string;
  source_url: string;
  collected_at: string;
  is_mock: boolean;
  momentum: RoadmapMomentumSummary | null;
}

export interface RoadmapEdgeItem {
  edge_id: string;
  source_node_id: string;
  target_node_id: string;
  edge_type: EdgeType;
  weight: number;
  condition_label: string | null;
  is_mock: boolean;
}

export interface RoadmapResponse {
  mode: AudienceMode;
  root_id: string | null;
  has_mock_data: boolean;
  nodes: RoadmapNodeItem[];
  edges: RoadmapEdgeItem[];
}

export interface MarketScoreFactor {
  name: string;
  weight: number;
  score: number;
  rationale: string;
}

export interface MarketScoreExplanation {
  formula_version?: string;
  formula?: string;
  composite_score?: number;
  tier?: MomentumTier;
  tier_label?: string;
  low_confidence_warning?: boolean;
  weights?: Partial<Record<FactorKey, number>>;
  factors?: Partial<Record<FactorKey, MarketScoreFactor>>;
  raw_inputs?: Record<string, unknown>;
}

export interface MarketScoreBreakdown {
  formula_version: string;
  momentum_score: number;
  tier: MomentumTier;
  growth_score: number;
  competition_score: number;
  salary_score: number;
  resilience_score: number;
  confidence_score: number;
  low_confidence_warning: boolean;
  pivot_node_ids: string[];
  raw_inputs: Record<string, unknown>;
  explanation_json: MarketScoreExplanation & Record<string, unknown>;
  computed_at: string;
  source_url: string;
  collected_at: string;
  is_mock: boolean;
}

export interface RoiProfileItem {
  tier_key: RoiTierKey;
  tier_label: string;
  tuition_min_inr: number;
  tuition_max_inr: number;
  duration_months: number;
  entry_salary_p25_inr: number;
  entry_salary_median_inr: number;
  entry_salary_p75_inr: number;
  hub_cities: string[];
  source_url: string;
  collected_at: string;
  is_mock: boolean;
}

export interface PivotSuggestionItem {
  node_id: string;
  slug: string;
  title: string;
  mode: AudienceMode;
  node_type: NodeType;
  tier: MomentumTier | null;
  momentum_score: number | null;
  condition_label: string | null;
}

export interface StarterProjectItem {
  node_id: string | null;
  title: string;
  summary: string | null;
  source_url: string | null;
}

export interface NodeDetailResponse {
  node_id: string;
  slug: string;
  title: string;
  mode: AudienceMode;
  node_type: NodeType;
  summary: string;
  metadata: Record<string, unknown>;
  last_verified: string;
  source_url: string;
  collected_at: string;
  is_mock: boolean;
  has_mock_data: boolean;
  market_score: MarketScoreBreakdown | null;
  roi_profiles: RoiProfileItem[];
  pivot_suggestions: PivotSuggestionItem[];
  starter_projects: StarterProjectItem[];
}

export interface ForecastPointItem {
  period_year: number;
  is_forecast: boolean;
  demand_index: number;
  ci_lower: number | null;
  ci_upper: number | null;
  source_url: string;
  collected_at: string;
  is_mock: boolean;
}

export interface NodeForecastResponse {
  node_id: string;
  forecast_available: boolean;
  model_type: string | null;
  horizon_years: number;
  sample_size: number;
  backtest_mape: number | null;
  unit: string;
  source_url: string;
  collected_at: string;
  has_mock_data: boolean;
  limitation_note: string;
  points: ForecastPointItem[];
}

export interface ContentFlagCreateRequest {
  node_id: string;
  reason: FlagReason;
  details: string;
  suggested_source_url?: string | null;
}

export interface ContentFlagCreateResponse {
  flag_id: number;
  node_id: string;
  status: FlagStatus;
  created_at: string;
}

export interface RoiCalculateRequest {
  node_id: string;
  tier_key: RoiTierKey;
  custom_tuition_inr?: number | null;
  monthly_living_cost_inr: number;
  savings_rate_pct: number;
}

export interface RoiCalculateResponse {
  node_id: string;
  tier_key: RoiTierKey;
  tier_label: string;
  duration_months: number;
  tuition_used_inr: number;
  total_outlay_inr: number;
  entry_salary_p25_inr: number;
  entry_salary_median_inr: number;
  entry_salary_p75_inr: number;
  estimated_monthly_savings_inr: number;
  payback_months_p25: number;
  payback_months_median: number;
  payback_months_p75: number;
  source_url: string;
  collected_at: string;
  is_mock: boolean;
  has_mock_data: boolean;
}

export interface SkillGapSimulateRequest {
  current_background: string;
  known_skill_ids: string[];
  target_role_id: string;
}

export interface SkillGapSimulateResponse {
  target_role_id: string;
  readiness_pct: number;
  completed_skill_ids: string[];
  missing_bridge_skill_ids: string[];
  recommended_project_ids: string[];
  estimated_prep_weeks: number;
  has_mock_data: boolean;
}

export type SkillGapOverlayState =
  | "target"
  | "completed"
  | "missing"
  | "project"
  | "unrelated";

export interface SearchResultItem {
  node_id: string;
  title: string;
  mode: AudienceMode;
  node_type: NodeType;
  tier: MomentumTier | null;
  momentum_score: number | null;
  last_verified: string;
  is_mock: boolean;
}

export interface SearchResponse {
  query: string;
  has_mock_data: boolean;
  results: SearchResultItem[];
}

export interface AdvisorCitationItem {
  chunk_id: string;
  node_id: string | null;
  title: string;
  source_url: string;
  collected_at: string;
}

export interface AdvisorQueryRequest {
  question: string;
  node_id?: string | null;
}

export interface AdvisorQueryResponse {
  answer: string;
  refused: boolean;
  cached: boolean;
  citations: AdvisorCitationItem[];
  has_mock_data: boolean;
}

export type SourcesOrigin = "manifest" | "database_fallback";

export interface MethodologyFactorSpec {
  key: FactorKey;
  name: string;
  weight: number;
  rationale: string;
}

export interface MethodologyTierThresholds {
  green_composite_min: number;
  green_growth_min: number;
  orange_composite_min: number;
  low_confidence_threshold: number;
}

export interface MethodologyFormulaConfig {
  formula_version: string;
  formula_expression: string;
  default_weights: Record<FactorKey, number>;
  factors: MethodologyFactorSpec[];
  cagr_bounds_pct: number[];
  salary_band_inr: number[];
  salary_cagr_bounds_pct: number[];
  thresholds: MethodologyTierThresholds;
  guardrail_rules: string[];
  tier_labels: Record<MomentumTier, string>;
}

export interface MethodologyForecastConfig {
  model_type: string;
  alpha: number;
  min_sample_size: number;
  max_horizon_years: number;
  ci_level_pct: number;
  holdout_policy_note: string;
  persisted_metrics: string[];
  offline_only_metrics: string[];
}

export interface MethodologyRagConfig {
  embedding_model: string;
  embedding_dimension: number;
  generation_model: string;
  similarity_threshold: number;
  top_k_chunks: number;
  cache_ttl_days: number;
  refusal_message: string;
  refusal_policy_note: string;
  caches_gate_refusals: boolean;
}

export interface MethodologyCounts {
  nodes: number;
  student_nodes: number;
  graduate_nodes: number;
  edges: number;
  roi_profiles: number;
  scored_roles: number;
  demand_timeseries_rows: number;
  knowledge_chunks: number;
  manifest_sources: number;
}

export interface MethodologyMockFlags {
  nodes: boolean;
  edges: boolean;
  roi_profiles: boolean;
  market_scores: boolean;
  demand_timeseries: boolean;
  knowledge_chunks: boolean;
}

export interface MethodologyHealthSummary {
  database_status: "connected";
  pgvector_enabled: boolean;
  last_etl_update: string | null;
  has_mock_data: boolean;
  mock_table_flags: MethodologyMockFlags;
  counts: MethodologyCounts;
  historical_year_span: string | null;
}

export interface MethodologyBacktestSummary {
  forecasted_roles_count: number;
  mean_mape: number | null;
  max_mape: number | null;
  min_sample_size: number | null;
  max_sample_size: number | null;
  metrics_note: string;
}

export interface MethodologyRoleRow {
  node_id: string;
  slug: string;
  title: string;
  official_rank: number;
  momentum_score: number;
  tier: MomentumTier;
  growth_score: number;
  competition_score: number;
  salary_score: number;
  resilience_score: number;
  confidence_score: number;
  low_confidence_warning: boolean;
  pivot_node_ids: string[];
  source_url: string;
  collected_at: string;
  is_mock: boolean;
  forecast_available: boolean;
  model_type: string | null;
  sample_size: number | null;
  backtest_mape: number | null;
  latest_year: number | null;
  latest_demand_index: number | null;
  forecast_end_year: number | null;
  forecast_end_index: number | null;
  forecast_ci_lower: number | null;
  forecast_ci_upper: number | null;
  forecast_limitation_note: string | null;
}

export interface SourceAuthorityItem {
  source_id: string;
  title: string;
  publisher: string;
  source_url: string;
  collected_at: string;
  license_or_type: string;
  refresh_cadence: string;
  target_tables: string[];
  notes: string;
  is_mock: boolean;
}

export interface MethodologyResponse {
  generated_at: string;
  health: MethodologyHealthSummary;
  formula: MethodologyFormulaConfig;
  forecast: MethodologyForecastConfig;
  rag: MethodologyRagConfig;
  backtest_summary: MethodologyBacktestSummary;
  roles: MethodologyRoleRow[];
  sources_origin: SourcesOrigin;
  sources: SourceAuthorityItem[];
}
