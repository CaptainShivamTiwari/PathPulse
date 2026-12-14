export type AudienceMode = "student" | "graduate";

export type MomentumTier = "green" | "orange" | "red";

export interface HealthResponse {
  status: "ok" | "degraded";
  database: "connected" | "disconnected";
  environment: string;
  last_etl_update: string | null;
  has_mock_data?: boolean;
}

export interface MomentumPreviewItem {
  tier: MomentumTier;
  sampleTitle: string;
  sampleScore: number;
  summary: string;
  pivotSuggestions?: readonly string[];
}
