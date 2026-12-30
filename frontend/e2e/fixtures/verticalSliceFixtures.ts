import type { Page, Route } from "@playwright/test";
import type {
  AdvisorQueryRequest,
  AdvisorQueryResponse,
  ContentFlagCreateRequest,
  ContentFlagCreateResponse,
  HealthResponse,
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

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
  "Access-Control-Expose-Headers": "Retry-After",
};

export const HEALTH_FIXTURE: HealthResponse = {
  status: "ok",
  database: "connected",
  environment: "test",
  last_etl_update: "2026-02-01",
  has_mock_data: true,
};

export const GRADUATE_ROADMAP_FIXTURE: RoadmapResponse = {
  mode: "graduate",
  root_id: null,
  has_mock_data: true,
  nodes: [
    {
      node_id: "role_data_analyst",
      slug: "data-analyst",
      title: "Data Analyst",
      mode: "graduate",
      node_type: "role",
      summary:
        "Entry-to-mid-level analytics role translating business questions into SQL queries, statistical analyses, Python notebooks, and interactive BI dashboards.",
      last_verified: "2026-02-01",
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: false,
      momentum: {
        momentum_score: 71.45,
        tier: "green",
        formula_version: "1.0",
        low_confidence_warning: false,
      },
    },
    {
      node_id: "skill_sql",
      slug: "sql",
      title: "SQL & Relational Modeling",
      mode: "graduate",
      node_type: "skill",
      summary:
        "Core querying, joins, CTEs, window functions, and schema design across PostgreSQL and analytical warehouses.",
      last_verified: "2026-02-01",
      source_url: "https://www.postgresql.org/docs/",
      collected_at: "2026-02-01",
      is_mock: false,
      momentum: null,
    },
    {
      node_id: "skill_python_analytics",
      slug: "python-analytics",
      title: "Python (pandas / NumPy)",
      mode: "graduate",
      node_type: "skill",
      summary:
        "Data cleaning, exploratory analysis, hypothesis testing, and reproducible notebook pipelines in Python.",
      last_verified: "2026-02-01",
      source_url: "https://pandas.pydata.org/docs/",
      collected_at: "2026-02-01",
      is_mock: false,
      momentum: null,
    },
    {
      node_id: "tool_power_bi",
      slug: "power-bi",
      title: "Power BI / BI Dashboards",
      mode: "graduate",
      node_type: "tool",
      summary:
        "Interactive executive dashboards, DAX measures, and automated KPI reporting.",
      last_verified: "2026-02-01",
      source_url: "https://learn.microsoft.com/en-us/power-bi/",
      collected_at: "2026-02-01",
      is_mock: false,
      momentum: null,
    },
    {
      node_id: "proj_upi_cohort_dashboard",
      slug: "upi-cohort-dashboard",
      title: "UPI Cohort Retention Dashboard",
      mode: "graduate",
      node_type: "project",
      summary:
        "End-to-end SQL + Power BI retention cohort analysis over public digital payment volume trends.",
      last_verified: "2026-02-01",
      source_url: "https://www.npci.org.in/",
      collected_at: "2026-02-01",
      is_mock: false,
      momentum: null,
    },
  ],
  edges: [
    {
      edge_id: "edge_da_sql",
      source_node_id: "role_data_analyst",
      target_node_id: "skill_sql",
      edge_type: "requires",
      weight: 1.0,
      condition_label: "Core",
      is_mock: false,
    },
    {
      edge_id: "edge_da_python",
      source_node_id: "role_data_analyst",
      target_node_id: "skill_python_analytics",
      edge_type: "requires",
      weight: 1.0,
      condition_label: "Core",
      is_mock: false,
    },
    {
      edge_id: "edge_da_power_bi",
      source_node_id: "role_data_analyst",
      target_node_id: "tool_power_bi",
      edge_type: "requires",
      weight: 1.0,
      condition_label: "BI Tooling",
      is_mock: false,
    },
    {
      edge_id: "edge_sql_upi_proj",
      source_node_id: "skill_sql",
      target_node_id: "proj_upi_cohort_dashboard",
      edge_type: "builds_to",
      weight: 1.0,
      condition_label: "Starter Project",
      is_mock: false,
    },
  ],
};

export const STUDENT_ROADMAP_FIXTURE: RoadmapResponse = {
  mode: "student",
  root_id: null,
  has_mock_data: true,
  nodes: [
    {
      node_id: "stage_class_12_pcm",
      slug: "class-12-pcm",
      title: "Class 12 PCM",
      mode: "student",
      node_type: "stage",
      summary:
        "Senior secondary foundation in Physics, Chemistry, and Mathematics required for Indian STEM degrees.",
      last_verified: "2026-02-01",
      source_url: "https://ncert.nic.in/textbook.php",
      collected_at: "2026-02-01",
      is_mock: false,
      momentum: null,
    },
    {
      node_id: "exam_jee_main",
      slug: "jee-main",
      title: "JEE Main",
      mode: "student",
      node_type: "exam",
      summary:
        "National entrance examination conducted by NTA for admission to B.Tech / B.E. programs.",
      last_verified: "2026-02-01",
      source_url: "https://jeemain.nta.nic.in/",
      collected_at: "2026-02-01",
      is_mock: false,
      momentum: null,
    },
    {
      node_id: "degree_btech_be",
      slug: "btech-be",
      title: "B.Tech / B.E.",
      mode: "student",
      node_type: "degree",
      summary:
        "Four-year undergraduate engineering degree regulated by AICTE/UGC institutes.",
      last_verified: "2026-02-01",
      source_url: "https://www.aicte-india.org/",
      collected_at: "2026-02-01",
      is_mock: true,
      momentum: {
        momentum_score: 68.5,
        tier: "orange",
        formula_version: "1.0",
        low_confidence_warning: false,
      },
    },
  ],
  edges: [
    {
      edge_id: "edge_pcm_jee",
      source_node_id: "stage_class_12_pcm",
      target_node_id: "exam_jee_main",
      edge_type: "pathway",
      weight: 1.0,
      condition_label: "Eligibility",
      is_mock: false,
    },
    {
      edge_id: "edge_jee_btech",
      source_node_id: "exam_jee_main",
      target_node_id: "degree_btech_be",
      edge_type: "pathway",
      weight: 1.0,
      condition_label: "Admission",
      is_mock: false,
    },
  ],
};

export const DATA_ANALYST_DETAIL_FIXTURE: NodeDetailResponse = {
  node_id: "role_data_analyst",
  slug: "data-analyst",
  title: "Data Analyst",
  mode: "graduate",
  node_type: "role",
  summary:
    "Entry-to-mid-level analytics role translating business questions into SQL queries, statistical analyses, Python notebooks, and interactive BI dashboards.",
  metadata: {
    hub_cities: ["Bengaluru", "Hyderabad", "Pune", "NCR", "Mumbai"],
    starter_projects: [
      "UPI Cohort Retention Dashboard",
      "E-Commerce Funnel SQL Audit",
    ],
  },
  last_verified: "2026-02-01",
  source_url: "https://www.ncs.gov.in/",
  collected_at: "2026-02-01",
  is_mock: false,
  has_mock_data: true,
  market_score: {
    formula_version: "1.0",
    momentum_score: 71.45,
    tier: "green",
    growth_score: 76.0,
    competition_score: 64.0,
    salary_score: 69.0,
    resilience_score: 74.0,
    confidence_score: 77.5,
    low_confidence_warning: false,
    pivot_node_ids: [],
    raw_inputs: {
      G: { demand_cagr_3yr_pct: 16.6 },
      C: { demand_to_supply_ratio: 1.12 },
      S: { entry_salary_median_lpa: 5.5 },
      A: { automation_resilience_pct: 74.0 },
      D: { source_count: 3, history_years: 6 },
    },
    explanation_json: {
      formula_version: "1.0",
      formula: "0.30*G + 0.25*C + 0.20*S + 0.15*A + 0.10*D",
      composite_score: 71.45,
      tier: "green",
      tier_label: "High Growth & Resilient",
      low_confidence_warning: false,
      factors: {
        G: {
          name: "Hiring Growth Velocity",
          weight: 0.3,
          score: 76.0,
          rationale: "3-year demand CAGR normalized over [-10%, +25%].",
        },
        C: {
          name: "Supply / Competition Balance",
          weight: 0.25,
          score: 64.0,
          rationale: "Demand-to-supply ratio and relative growth spread.",
        },
        S: {
          name: "Entry Salary Trajectory",
          weight: 0.2,
          score: 69.0,
          rationale: "INR median entry CTC benchmarked on 3–12 LPA + CAGR.",
        },
        A: {
          name: "Automation & Tooling Resilience",
          weight: 0.15,
          score: 74.0,
          rationale: "Task-level automation resistance percentage.",
        },
        D: {
          name: "Data Confidence & Freshness",
          weight: 0.1,
          score: 77.5,
          rationale: "3 independent sources across 6 historical years.",
        },
      },
    },
    computed_at: "2026-02-01T00:00:00Z",
    source_url: "https://www.ncs.gov.in/",
    collected_at: "2026-02-01",
    is_mock: true,
  },
  roi_profiles: [
    {
      tier_key: "self_paced",
      tier_label: "Self-Paced / Public MOOCs",
      tuition_min_inr: 0,
      tuition_max_inr: 15000,
      duration_months: 6,
      entry_salary_p25_inr: 350000,
      entry_salary_median_inr: 550000,
      entry_salary_p75_inr: 750000,
      hub_cities: ["Bengaluru", "Hyderabad", "Pune"],
      source_url: "https://www.nirfindia.org/",
      collected_at: "2026-02-01",
      is_mock: true,
    },
  ],
  pivot_suggestions: [],
  starter_projects: [
    {
      node_id: "proj_upi_cohort_dashboard",
      title: "UPI Cohort Retention Dashboard",
      summary:
        "End-to-end SQL + Power BI retention cohort analysis over public digital payment volume trends.",
      source_url: "https://www.npci.org.in/",
    },
  ],
};

export const DATA_ANALYST_FORECAST_FIXTURE: NodeForecastResponse = {
  node_id: "role_data_analyst",
  forecast_available: true,
  model_type: "ridge_linear_v1",
  horizon_years: 3,
  sample_size: 6,
  backtest_mape: 0.53,
  unit: "index_base_100",
  source_url: "https://www.ncs.gov.in/",
  collected_at: "2026-02-01",
  has_mock_data: true,
  limitation_note:
    "Backtested on 2-year time-ordered holdout (n=6); linear Ridge projection max 3 years.",
  points: [
    {
      period_year: 2020,
      is_forecast: false,
      demand_index: 100.0,
      ci_lower: null,
      ci_upper: null,
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: true,
    },
    {
      period_year: 2021,
      is_forecast: false,
      demand_index: 108.5,
      ci_lower: null,
      ci_upper: null,
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: true,
    },
    {
      period_year: 2022,
      is_forecast: false,
      demand_index: 117.0,
      ci_lower: null,
      ci_upper: null,
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: true,
    },
    {
      period_year: 2023,
      is_forecast: false,
      demand_index: 125.4,
      ci_lower: null,
      ci_upper: null,
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: true,
    },
    {
      period_year: 2024,
      is_forecast: false,
      demand_index: 133.9,
      ci_lower: null,
      ci_upper: null,
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: true,
    },
    {
      period_year: 2025,
      is_forecast: false,
      demand_index: 142.3,
      ci_lower: null,
      ci_upper: null,
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: true,
    },
    {
      period_year: 2026,
      is_forecast: true,
      demand_index: 150.7,
      ci_lower: 145.2,
      ci_upper: 156.2,
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: true,
    },
    {
      period_year: 2027,
      is_forecast: true,
      demand_index: 159.1,
      ci_lower: 152.8,
      ci_upper: 165.4,
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: true,
    },
    {
      period_year: 2028,
      is_forecast: true,
      demand_index: 167.5,
      ci_lower: 160.1,
      ci_upper: 174.9,
      source_url: "https://www.ncs.gov.in/",
      collected_at: "2026-02-01",
      is_mock: true,
    },
  ],
};

function buildGenericDetailFixture(nodeId: string): NodeDetailResponse {
  const allNodes = [
    ...GRADUATE_ROADMAP_FIXTURE.nodes,
    ...STUDENT_ROADMAP_FIXTURE.nodes,
  ];
  const found = allNodes.find((item) => item.node_id === nodeId);

  return {
    node_id: found?.node_id ?? nodeId,
    slug: found?.slug ?? nodeId,
    title: found?.title ?? nodeId,
    mode: found?.mode ?? "graduate",
    node_type: found?.node_type ?? "skill",
    summary: found?.summary ?? "Verified PathPulse node.",
    metadata: {},
    last_verified: found?.last_verified ?? "2026-02-01",
    source_url: found?.source_url ?? "https://www.ncs.gov.in/",
    collected_at: found?.collected_at ?? "2026-02-01",
    is_mock: found?.is_mock ?? false,
    has_mock_data: found?.is_mock ?? false,
    market_score: null,
    roi_profiles: [],
    pivot_suggestions: [],
    starter_projects: [],
  };
}

async function fulfillJson(
  route: Route,
  status: number,
  body: unknown,
  extraHeaders?: Record<string, string>
): Promise<void> {
  await route.fulfill({
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
      ...(extraHeaders ?? {}),
    },
    body: JSON.stringify(body),
  });
}

export interface MockApiRecorder {
  submittedFlags: ContentFlagCreateRequest[];
  roiCalculations: RoiCalculateRequest[];
  skillGapSimulations: SkillGapSimulateRequest[];
  searchQueries: Array<{ q: string; mode: string | null; tier: string | null }>;
  advisorQueries: AdvisorQueryRequest[];
}

function isFuzzyTokenMatch(needle: string, haystack: string): boolean {
  if (haystack.includes(needle)) {
    return true;
  }
  const tokens = haystack.split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    if (Math.abs(token.length - needle.length) > 2) {
      continue;
    }
    let mismatches = 0;
    const minLen = Math.min(token.length, needle.length);
    for (let idx = 0; idx < minLen; idx += 1) {
      if (token[idx] !== needle[idx]) {
        mismatches += 1;
      }
    }
    mismatches += Math.abs(token.length - needle.length);
    if (mismatches <= 2) {
      return true;
    }
  }
  return false;
}

function computeMockSearch(
  url: URL
): { status: number; body: SearchResponse | { detail: string } } {
  const rawQuery = url.searchParams.get("q") ?? "";
  const query = rawQuery.trim();
  if (query.length === 0) {
    return {
      status: 422,
      body: { detail: "Query parameter 'q' must be a non-empty string." },
    };
  }

  const modeParam = url.searchParams.get("mode");
  if (modeParam !== null && modeParam !== "student" && modeParam !== "graduate") {
    return { status: 422, body: { detail: "Invalid mode filter." } };
  }

  const tierParam = url.searchParams.get("tier");
  if (
    tierParam !== null &&
    tierParam !== "green" &&
    tierParam !== "orange" &&
    tierParam !== "red"
  ) {
    return { status: 422, body: { detail: "Invalid tier filter." } };
  }

  const rawLimit = url.searchParams.get("limit");
  const limit = rawLimit !== null ? Number(rawLimit) : 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    return { status: 422, body: { detail: "Invalid limit parameter." } };
  }

  const needle = query.toLowerCase();
  const allNodes = [
    ...GRADUATE_ROADMAP_FIXTURE.nodes,
    ...STUDENT_ROADMAP_FIXTURE.nodes,
  ];

  const filtered = allNodes.filter((node) => {
    if (modeParam && node.mode !== modeParam) {
      return false;
    }
    if (tierParam && node.momentum?.tier !== tierParam) {
      return false;
    }
    const searchable = `${node.title} ${node.summary} ${node.slug} ${node.node_id}`.toLowerCase();
    return isFuzzyTokenMatch(needle, searchable);
  });

  const results: SearchResultItem[] = filtered.slice(0, limit).map((node) => ({
    node_id: node.node_id,
    title: node.title,
    mode: node.mode,
    node_type: node.node_type,
    tier: node.momentum?.tier ?? null,
    momentum_score: node.momentum?.momentum_score ?? null,
    last_verified: node.last_verified,
    is_mock: node.is_mock,
  }));

  return {
    status: 200,
    body: {
      query,
      has_mock_data: results.some((item) => item.is_mock),
      results,
    },
  };
}

function computeMockSkillGap(
  payload: SkillGapSimulateRequest
): { status: number; body: unknown } {
  if (
    typeof payload.current_background !== "string" ||
    payload.current_background.trim().length === 0 ||
    typeof payload.target_role_id !== "string" ||
    payload.target_role_id.trim().length === 0 ||
    !Array.isArray(payload.known_skill_ids)
  ) {
    return { status: 422, body: { detail: "Invalid Skill-Gap request payload." } };
  }

  const targetNode = GRADUATE_ROADMAP_FIXTURE.nodes.find(
    (node) => node.node_id === payload.target_role_id
  );
  if (!targetNode) {
    return {
      status: 404,
      body: { detail: `Target role '${payload.target_role_id}' was not found.` },
    };
  }
  if (targetNode.node_type !== "role" && targetNode.node_type !== "specialization") {
    return {
      status: 422,
      body: { detail: "Target node must be a role or specialization." },
    };
  }

  const requiredSkillIds = GRADUATE_ROADMAP_FIXTURE.edges
    .filter(
      (edge) =>
        edge.source_node_id === payload.target_role_id &&
        edge.edge_type === "requires"
    )
    .map((edge) => edge.target_node_id)
    .sort();

  const knownSet = new Set(
    payload.known_skill_ids.map((id) => id.trim()).filter(Boolean)
  );
  const completedSkillIds = requiredSkillIds.filter((id) => knownSet.has(id));
  const missingBridgeSkillIds = requiredSkillIds.filter(
    (id) => !knownSet.has(id)
  );
  const recommendedProjectIds = GRADUATE_ROADMAP_FIXTURE.nodes
    .filter((node) => node.node_type === "project")
    .map((node) => node.node_id)
    .sort();

  const readinessPct =
    requiredSkillIds.length > 0
      ? Number(
          ((completedSkillIds.length / requiredSkillIds.length) * 100).toFixed(
            2
          )
        )
      : 0;

  const response: SkillGapSimulateResponse = {
    target_role_id: payload.target_role_id,
    readiness_pct: readinessPct,
    completed_skill_ids: completedSkillIds,
    missing_bridge_skill_ids: missingBridgeSkillIds,
    recommended_project_ids: recommendedProjectIds,
    estimated_prep_weeks: missingBridgeSkillIds.length * 3,
    has_mock_data: false,
  };
  return { status: 200, body: response };
}

function computeMockRoi(
  payload: RoiCalculateRequest
): { status: number; body: unknown } {
  if (
    typeof payload.node_id !== "string" ||
    payload.node_id.trim().length === 0 ||
    typeof payload.monthly_living_cost_inr !== "number" ||
    payload.monthly_living_cost_inr < 0 ||
    typeof payload.savings_rate_pct !== "number" ||
    payload.savings_rate_pct < 1 ||
    payload.savings_rate_pct > 100 ||
    (payload.custom_tuition_inr !== undefined &&
      payload.custom_tuition_inr !== null &&
      payload.custom_tuition_inr < 0)
  ) {
    return { status: 422, body: { detail: "Invalid ROI calculation parameters." } };
  }

  const profile =
    payload.node_id === "role_data_analyst"
      ? DATA_ANALYST_DETAIL_FIXTURE.roi_profiles.find(
          (item) => item.tier_key === payload.tier_key
        )
      : undefined;

  if (!profile) {
    return {
      status: 404,
      body: {
        detail: `No ROI profile found for node '${payload.node_id}' and tier '${payload.tier_key}'.`,
      },
    };
  }

  const tuitionUsed =
    payload.custom_tuition_inr !== undefined &&
    payload.custom_tuition_inr !== null
      ? payload.custom_tuition_inr
      : Math.round((profile.tuition_min_inr + profile.tuition_max_inr) / 2);

  const totalOutlay =
    tuitionUsed + payload.monthly_living_cost_inr * profile.duration_months;

  const monthlySavingsMedian = Math.round(
    (profile.entry_salary_median_inr / 12) * (payload.savings_rate_pct / 100)
  );

  const computeMonths = (annualSalary: number): number => {
    if (totalOutlay === 0) {
      return 0;
    }
    const monthly = (annualSalary / 12) * (payload.savings_rate_pct / 100);
    return Math.ceil(totalOutlay / monthly);
  };

  const response: RoiCalculateResponse = {
    node_id: payload.node_id,
    tier_key: profile.tier_key,
    tier_label: profile.tier_label,
    duration_months: profile.duration_months,
    tuition_used_inr: tuitionUsed,
    total_outlay_inr: totalOutlay,
    entry_salary_p25_inr: profile.entry_salary_p25_inr,
    entry_salary_median_inr: profile.entry_salary_median_inr,
    entry_salary_p75_inr: profile.entry_salary_p75_inr,
    estimated_monthly_savings_inr: monthlySavingsMedian,
    payback_months_p25: computeMonths(profile.entry_salary_p25_inr),
    payback_months_median: computeMonths(profile.entry_salary_median_inr),
    payback_months_p75: computeMonths(profile.entry_salary_p75_inr),
    source_url: profile.source_url,
    collected_at: profile.collected_at,
    is_mock: profile.is_mock,
    has_mock_data: profile.is_mock,
  };
  return { status: 200, body: response };
}

function computeMockAdvisor(payload: AdvisorQueryRequest): {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
} {
  const question = payload.question.trim();
  if (!question) {
    return {
      status: 422,
      body: { detail: "question must be a non-empty string." },
    };
  }

  const lower = question.toLowerCase();

  if (lower.includes("rate-limit") || lower.includes("rate limit")) {
    return {
      status: 429,
      body: {
        detail:
          "Advisor rate limit exceeded (10 requests/hour/IP). Please try again later.",
      },
      headers: { "Retry-After": "30" },
    };
  }

  if (lower.includes("service-down") || lower.includes("unavailable")) {
    return {
      status: 503,
      body: {
        detail:
          "The AI Advisor is temporarily unavailable due to an upstream AI service issue. Please try again later.",
      },
    };
  }

  if (
    lower.includes("cutoff") ||
    lower.includes("unverified") ||
    lower.includes("magic") ||
    lower.includes("2040")
  ) {
    const refusal: AdvisorQueryResponse = {
      answer:
        "This specific information is not yet verified in the PathPulse database, so I cannot provide an estimate without guessing.",
      refused: true,
      cached: false,
      citations: [],
      has_mock_data: false,
    };
    return { status: 200, body: refusal };
  }

  if (lower.includes("broken-node")) {
    const response: AdvisorQueryResponse = {
      answer:
        "Testing graceful handling for a missing linked node [chunk_missing_node_01].",
      refused: false,
      cached: false,
      citations: [
        {
          chunk_id: "chunk_missing_node_01",
          node_id: "missing_node_id",
          title: "Missing Node Citation",
          source_url: "https://www.ncs.gov.in/",
          collected_at: "2026-02-01",
        },
      ],
      has_mock_data: false,
    };
    return { status: 200, body: response };
  }

  if (lower.includes("jee") || lower.includes("cuet")) {
    const response: AdvisorQueryResponse = {
      answer:
        "JEE Main is conducted by NTA for B.Tech / B.E. admission pathways after Class 12 PCM [chunk_exam_jee_main_01].\n\n- Pathway: Class 12 PCM -> JEE Main -> B.Tech / B.E.\n- Official portal verified via NTA.",
      refused: false,
      cached: true,
      citations: [
        {
          chunk_id: "chunk_exam_jee_main_01",
          node_id: "exam_jee_main",
          title: "JEE Main Exam Overview",
          source_url: "https://jeemain.nta.nic.in/",
          collected_at: "2026-02-01",
        },
      ],
      has_mock_data: false,
    };
    return { status: 200, body: response };
  }

  const response: AdvisorQueryResponse = {
    answer:
      "Data Analyst is a Green-tier role (Market Momentum 71.45) with an entry-level median salary of INR 5.5 LPA [chunk_role_data_analyst_01].\n\n- Core skills: SQL, Python (pandas / NumPy), and Power BI.\n- Typical self-paced preparation window: 6 months.",
    refused: false,
    cached: false,
    citations: [
      {
        chunk_id: "chunk_role_data_analyst_01",
        node_id: "role_data_analyst",
        title: "Data Analyst Overview & Salary Profile",
        source_url: "https://www.ncs.gov.in/",
        collected_at: "2026-02-01",
      },
    ],
    has_mock_data: false,
  };
  return { status: 200, body: response };
}

export async function mockPathPulseApi(page: Page): Promise<MockApiRecorder> {
  const recorder: MockApiRecorder = {
    submittedFlags: [],
    roiCalculations: [],
    skillGapSimulations: [],
    searchQueries: [],
    advisorQueries: [],
  };

  const handleApiRoute = async (route: Route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: CORS_HEADERS,
      });
      return;
    }

    const url = new URL(request.url());
    const pathname = url.pathname;

    if (pathname === "/health" || pathname === "/api/v1/health") {
      await fulfillJson(route, 200, HEALTH_FIXTURE);
      return;
    }

    if (pathname === "/api/v1/roadmaps") {
      const mode = url.searchParams.get("mode");
      if (mode === "student") {
        await fulfillJson(route, 200, STUDENT_ROADMAP_FIXTURE);
        return;
      }
      await fulfillJson(route, 200, GRADUATE_ROADMAP_FIXTURE);
      return;
    }

    if (pathname === "/api/v1/search" && request.method() === "GET") {
      recorder.searchQueries.push({
        q: url.searchParams.get("q") ?? "",
        mode: url.searchParams.get("mode"),
        tier: url.searchParams.get("tier"),
      });
      const computed = computeMockSearch(url);
      await fulfillJson(route, computed.status, computed.body);
      return;
    }

    const forecastMatch = /^\/api\/v1\/nodes\/([^/]+)\/forecast$/.exec(pathname);
    if (forecastMatch) {
      const nodeId = decodeURIComponent(forecastMatch[1]);
      if (nodeId === "role_data_analyst") {
        await fulfillJson(route, 200, DATA_ANALYST_FORECAST_FIXTURE);
      } else {
        await fulfillJson(route, 404, {
          detail: `No demand forecast found for '${nodeId}'.`,
        });
      }
      return;
    }

    const detailMatch = /^\/api\/v1\/nodes\/([^/]+)$/.exec(pathname);
    if (detailMatch) {
      const nodeId = decodeURIComponent(detailMatch[1]);
      if (nodeId === "missing_node_id") {
        await fulfillJson(route, 404, {
          detail: `Node '${nodeId}' was not found.`,
        });
      } else if (nodeId === "role_data_analyst") {
        await fulfillJson(route, 200, DATA_ANALYST_DETAIL_FIXTURE);
      } else {
        await fulfillJson(route, 200, buildGenericDetailFixture(nodeId));
      }
      return;
    }

    if (pathname === "/api/v1/advisor/query" && request.method() === "POST") {
      const parsed: unknown = request.postDataJSON();
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        "question" in parsed &&
        typeof (parsed as { question?: unknown }).question === "string"
      ) {
        const advisorPayload = parsed as AdvisorQueryRequest;
        recorder.advisorQueries.push(advisorPayload);
        const computed = computeMockAdvisor(advisorPayload);
        await fulfillJson(
          route,
          computed.status,
          computed.body,
          computed.headers
        );
        return;
      }
      await fulfillJson(route, 422, {
        detail: "Invalid advisor query payload.",
      });
      return;
    }

    if (pathname === "/api/v1/roi/calculate" && request.method() === "POST") {
      const parsed: unknown = request.postDataJSON();
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        "node_id" in parsed &&
        "tier_key" in parsed
      ) {
        const roiPayload = parsed as RoiCalculateRequest;
        recorder.roiCalculations.push(roiPayload);
        const computed = computeMockRoi(roiPayload);
        await fulfillJson(route, computed.status, computed.body);
        return;
      }
      await fulfillJson(route, 422, { detail: "Invalid ROI request payload." });
      return;
    }

    if (
      pathname === "/api/v1/simulator/skill-gap" &&
      request.method() === "POST"
    ) {
      const parsed: unknown = request.postDataJSON();
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        "current_background" in parsed &&
        "known_skill_ids" in parsed &&
        "target_role_id" in parsed
      ) {
        const simPayload = parsed as SkillGapSimulateRequest;
        recorder.skillGapSimulations.push(simPayload);
        const computed = computeMockSkillGap(simPayload);
        await fulfillJson(route, computed.status, computed.body);
        return;
      }
      await fulfillJson(route, 422, {
        detail: "Invalid Skill-Gap request payload.",
      });
      return;
    }

    if (pathname === "/api/v1/flags" && request.method() === "POST") {
      const parsed: unknown = request.postDataJSON();
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        "node_id" in parsed &&
        "reason" in parsed &&
        "details" in parsed
      ) {
        const flagPayload = parsed as ContentFlagCreateRequest;
        recorder.submittedFlags.push(flagPayload);
        const created: ContentFlagCreateResponse = {
          flag_id: recorder.submittedFlags.length,
          node_id: flagPayload.node_id,
          status: "open",
          created_at: "2026-02-10T10:15:00Z",
        };
        await fulfillJson(route, 201, created);
        return;
      }
      await fulfillJson(route, 422, { detail: "Invalid flag payload." });
      return;
    }

    await fulfillJson(route, 404, { detail: `Unhandled route: ${pathname}` });
  };

  await page.route("**/health", handleApiRoute);
  await page.route("**/api/v1/**", handleApiRoute);

  return recorder;
}
