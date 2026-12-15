import {
  Calendar,
  ExternalLink,
  FolderGit2,
  MapPin,
  Sparkles,
  X,
} from "lucide-react";
import { MomentumBadge } from "@/components/MomentumBadge";
import type { NodeDetailResponse, RoadmapNodeItem } from "@/types/api";

export interface NodeSummaryStubProps {
  selectedRoadmapNode: RoadmapNodeItem;
  detail: NodeDetailResponse | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onRetry: () => void;
  onInspectMomentum: (nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
}

function readStringListMetadata(
  metadata: Record<string, unknown> | undefined,
  key: string
): string[] {
  if (!metadata) {
    return [];
  }
  const value = metadata[key];
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

export function NodeSummaryStub({
  selectedRoadmapNode,
  detail,
  loading,
  error,
  onClose,
  onRetry,
  onInspectMomentum,
  onSelectNode,
}: NodeSummaryStubProps) {
  const activeTitle = detail?.title ?? selectedRoadmapNode.title;
  const activeSummary = detail?.summary ?? selectedRoadmapNode.summary;
  const activeLastVerified =
    detail?.last_verified ?? selectedRoadmapNode.last_verified;
  const activeSourceUrl = detail?.source_url ?? selectedRoadmapNode.source_url;
  const hubCities = readStringListMetadata(detail?.metadata, "hub_cities");

  return (
    <aside
      aria-label="Selected node summary"
      data-testid="node-summary-stub"
      className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm lg:w-[420px] lg:shrink-0"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-4 sm:p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
              {selectedRoadmapNode.node_type}
            </span>
            {(selectedRoadmapNode.is_mock || detail?.has_mock_data) && (
              <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
                DEMO DATA
              </span>
            )}
          </div>
          <h2 className="mt-2 text-lg font-bold text-[#0F172A]">
            {activeTitle}
          </h2>
          <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-slate-500">
            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Last Verified: {activeLastVerified}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close selected node summary"
          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 space-y-4 p-4 sm:p-5">
        <p className="text-sm leading-relaxed text-slate-700">
          {activeSummary}
        </p>

        {/* Market Momentum Badge Trigger */}
        {selectedRoadmapNode.momentum && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <span className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Market Momentum (Click for Breakdown)
            </span>
            <MomentumBadge
              tier={selectedRoadmapNode.momentum.tier}
              score={selectedRoadmapNode.momentum.momentum_score}
              lowConfidenceWarning={
                selectedRoadmapNode.momentum.low_confidence_warning
              }
              onClick={() => onInspectMomentum(selectedRoadmapNode.node_id)}
              ariaLabel={`Open Glass-Box Market Momentum breakdown for ${activeTitle}`}
            />
          </div>
        )}

        {/* Loading / Error State for Detail Enrichment */}
        {loading && (
          <div className="space-y-2.5" aria-busy="true">
            <div className="h-4 w-32 animate-pulse rounded bg-slate-200" />
            <div className="h-16 w-full animate-pulse rounded-xl bg-slate-100" />
          </div>
        )}

        {!loading && error && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <p className="font-semibold">Unable to fetch full node metadata</p>
            <p className="mt-0.5">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-2 inline-flex min-h-[36px] items-center rounded-lg border border-amber-300 bg-white px-2.5 font-semibold text-amber-900 hover:bg-amber-100"
            >
              Retry
            </button>
          </div>
        )}

        {!loading && !error && detail && (
          <>
            {hubCities.length > 0 && (
              <div>
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Indian Hub Cities</span>
                </h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {hubCities.map((city) => (
                    <span
                      key={city}
                      className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700"
                    >
                      {city}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {detail.starter_projects.length > 0 && (
              <div>
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <FolderGit2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Starter Projects</span>
                </h3>
                <ul className="mt-2 space-y-1.5">
                  {detail.starter_projects.map((proj) => (
                    <li
                      key={proj.node_id ?? proj.title}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800"
                    >
                      {proj.title}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {detail.pivot_suggestions.length > 0 && (
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Recommended Adjacent Pivots
                </h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {detail.pivot_suggestions.map((pivot) => (
                    <button
                      key={pivot.node_id}
                      type="button"
                      onClick={() => onSelectNode(pivot.node_id)}
                      className="min-h-[36px] cursor-pointer rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 hover:border-slate-900"
                    >
                      {pivot.title}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* T-10 Drawer Stub */}
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/80 p-3.5 text-xs text-slate-600">
          <p className="flex items-center gap-1.5 font-semibold text-slate-800">
            <Sparkles className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
            <span>Full Node Inspector arriving in T-10</span>
          </p>
          <p className="mt-1 leading-relaxed">
            Recharts historical + 3-year Ridge 95% CI demand chart, backtest
            MAPE footer, and <em>Flag Outdated Info</em> submission will mount
            inside this inspector drawer in Ticket T-10.
          </p>
        </div>
      </div>

      {/* Footer Provenance */}
      <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs text-slate-600 sm:px-5">
        <span>Collected: {selectedRoadmapNode.collected_at}</span>
        <a
          href={activeSourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[44px] items-center gap-1 font-semibold text-[#0F172A] underline underline-offset-2 hover:text-sky-700"
        >
          <span>Source</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>
    </aside>
  );
}
