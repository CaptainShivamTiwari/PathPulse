"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import type { Edge, Node } from "@xyflow/react";
import { AlertCircle, Loader2, Maximize2, RefreshCw } from "lucide-react";
import { RoadmapNodeCard } from "@/components/RoadmapNodeCard";
import {
  buildRoadmapFlowGraph,
  EDGE_VISUAL_STYLES,
  resolveSkillGapOverlayState,
} from "@/lib/roadmapLayout";
import type { RoadmapFlowNode } from "@/lib/roadmapLayout";
import type { TierFilterValue } from "@/lib/urlState";
import type {
  AudienceMode,
  EdgeType,
  RoadmapResponse,
  SkillGapSimulateResponse,
} from "@/types/api";

const TIER_FILTER_OPTIONS: ReadonlyArray<{
  value: TierFilterValue;
  label: string;
  activeClass: string;
}> = [
  {
    value: "all",
    label: "All",
    activeClass: "border-[#0F172A] bg-[#0F172A] text-white",
  },
  {
    value: "green",
    label: "High Growth",
    activeClass: "border-[#059669] bg-[#ECFDF5] text-[#065F46]",
  },
  {
    value: "orange",
    label: "Skill-Dependent",
    activeClass: "border-[#D97706] bg-[#FFFBEB] text-[#92400E]",
  },
  {
    value: "red",
    label: "Pivot Recommended",
    activeClass: "border-[#DC2626] bg-[#FEF2F2] text-[#991B1B]",
  },
];

const NODE_TYPES = {
  roadmapNode: RoadmapNodeCard,
};

const EDGE_LEGEND_ORDER: readonly EdgeType[] = [
  "pathway",
  "requires",
  "builds_to",
  "pivot",
];

function getMiniMapNodeColor(node: Node): string {
  const rawData = node.data;
  if (typeof rawData === "object" && rawData !== null) {
    if ("overlayState" in rawData && typeof rawData.overlayState === "string") {
      if (rawData.overlayState === "target") return "#0F172A";
      if (rawData.overlayState === "completed") return "#059669";
      if (rawData.overlayState === "missing") return "#D97706";
      if (rawData.overlayState === "project") return "#4F46E5";
      if (rawData.overlayState === "unrelated") return "#CBD5E1";
    }
    if (
      "item" in rawData &&
      typeof rawData.item === "object" &&
      rawData.item !== null &&
      "momentum" in rawData.item
    ) {
      const momentum = rawData.item.momentum;
      if (
        typeof momentum === "object" &&
        momentum !== null &&
        "tier" in momentum
      ) {
        if (momentum.tier === "green") return "#059669";
        if (momentum.tier === "orange") return "#D97706";
        if (momentum.tier === "red") return "#DC2626";
      }
    }
  }
  return "#64748B";
}

export interface CanvasFocusRequest {
  nodeId: string;
  nonce: number;
}

export interface RoadmapCanvasProps {
  mode: AudienceMode;
  roadmap: RoadmapResponse | null;
  loading: boolean;
  waking: boolean;
  wakeStartedAt: number | null;
  error: string | null;
  tierFilter: TierFilterValue;
  onTierFilterChange: (tier: TierFilterValue) => void;
  selectedNodeId: string | null;
  focusRequest: CanvasFocusRequest | null;
  skillGapResult: SkillGapSimulateResponse | null;
  onSelectNode: (nodeId: string) => void;
  onInspectMomentum: (nodeId: string) => void;
  onRetry: () => void;
}

function FitViewOnGraphChange({
  graphKey,
  suppressAutoFit,
}: {
  graphKey: string;
  suppressAutoFit: boolean;
}) {
  const { fitView } = useReactFlow();

  useEffect(() => {
    if (suppressAutoFit) {
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      void fitView({ padding: 0.18, duration: 250 });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [fitView, graphKey, suppressAutoFit]);

  return null;
}

function FocusNodeOnRequest({
  nodes,
  focusRequest,
}: {
  nodes: RoadmapFlowNode[];
  focusRequest: CanvasFocusRequest | null;
}) {
  const { fitView } = useReactFlow();
  const lastHandledNonceRef = useRef<number>(0);

  useEffect(() => {
    if (!focusRequest || focusRequest.nonce === lastHandledNonceRef.current) {
      return;
    }
    const targetNode = nodes.find((node) => node.id === focusRequest.nodeId);
    if (!targetNode) {
      return;
    }
    lastHandledNonceRef.current = focusRequest.nonce;
    const frameId = window.requestAnimationFrame(() => {
      void fitView({
        nodes: [{ id: targetNode.id }],
        padding: 0.45,
        maxZoom: 1.15,
        duration: 300,
      });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [fitView, focusRequest, nodes]);

  return null;
}

function FitViewActionBridge({
  onRegister,
}: {
  onRegister: (fn: () => void) => void;
}) {
  const { fitView } = useReactFlow();

  useEffect(() => {
    onRegister(() => {
      void fitView({ padding: 0.18, duration: 250 });
    });
  }, [fitView, onRegister]);

  return null;
}

function RoadmapWakingCard({
  wakeStartedAt,
  onTryNow,
}: {
  wakeStartedAt: number;
  onTryNow: () => void;
}) {
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  useEffect(() => {
    const updateElapsed = () => {
      setElapsedSeconds(
        Math.max(0, Math.floor((Date.now() - wakeStartedAt) / 1000))
      );
    };
    const frameId = window.requestAnimationFrame(updateElapsed);
    const timerId = window.setInterval(updateElapsed, 1000);
    return () => {
      window.cancelAnimationFrame(frameId);
      window.clearInterval(timerId);
    };
  }, [wakeStartedAt]);

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="roadmap-waking-card"
      className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-50/92 p-6 text-center backdrop-blur-xs"
    >
      <div className="max-w-md rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950 shadow-xs">
        <Loader2
          className="mx-auto h-7 w-7 animate-spin text-amber-700"
          aria-hidden="true"
        />
        <h2 className="mt-2.5 text-base font-bold text-[#0F172A]">
          Waking up live server...
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-amber-900">
          Free-tier servers pause when idle. Retrying automatically — usually
          ready within 30–60 seconds.
        </p>
        <p
          data-testid="roadmap-waking-elapsed"
          className="mt-2 font-mono text-xs font-semibold text-amber-950"
        >
          Elapsed: {elapsedSeconds}s
        </p>
        <button
          type="button"
          data-testid="roadmap-waking-retry-button"
          onClick={onTryNow}
          className="mt-4 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-amber-400 bg-white px-4 text-xs font-semibold text-slate-900 transition hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span>Try now</span>
        </button>
      </div>
    </div>
  );
}

function RoadmapCanvasInner({
  mode,
  roadmap,
  loading,
  waking,
  wakeStartedAt,
  error,
  tierFilter,
  onTierFilterChange,
  selectedNodeId,
  focusRequest,
  skillGapResult,
  onSelectNode,
  onInspectMomentum,
  onRetry,
}: RoadmapCanvasProps) {
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const fitViewActionRef = useRef<(() => void) | null>(null);

  const activeTierFilter: TierFilterValue =
    mode === "graduate" ? tierFilter : "all";

  const registerFitViewAction = useCallback((fn: () => void) => {
    fitViewActionRef.current = fn;
  }, []);

  const handleFitViewClick = useCallback(() => {
    fitViewActionRef.current?.();
  }, []);

  const baseGraph = useMemo(() => {
    if (!roadmap) {
      return { nodes: [] as RoadmapFlowNode[], edges: [] as Edge[] };
    }
    return buildRoadmapFlowGraph(
      roadmap.nodes,
      roadmap.edges,
      selectedNodeId,
      onSelectNode,
      onInspectMomentum,
      skillGapResult
    );
    // Selection and overlay states update in-place below to preserve dragged positions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roadmap, onSelectNode, onInspectMomentum]);

  const [nodes, setNodes, onNodesChange] = useNodesState<RoadmapFlowNode>(
    baseGraph.nodes
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(baseGraph.edges);

  useEffect(() => {
    setNodes(baseGraph.nodes);
    setEdges(baseGraph.edges);
  }, [baseGraph, setNodes, setEdges]);

  // Explicit highlight precedence: Skill-Gap overlay > hover/select 1-hop > tierFilter
  const { highlightedNodeIds, highlightedEdgeIds, hasActivePathHighlight } =
    useMemo(() => {
      const nodeIds = new Set<string>();
      const edgeIds = new Set<string>();
      if (skillGapResult || !roadmap) {
        return {
          highlightedNodeIds: nodeIds,
          highlightedEdgeIds: edgeIds,
          hasActivePathHighlight: false,
        };
      }
      const focusId = hoveredNodeId ?? selectedNodeId;
      if (!focusId || !roadmap.nodes.some((n) => n.node_id === focusId)) {
        return {
          highlightedNodeIds: nodeIds,
          highlightedEdgeIds: edgeIds,
          hasActivePathHighlight: false,
        };
      }
      nodeIds.add(focusId);
      for (const edge of roadmap.edges) {
        if (edge.source_node_id === focusId || edge.target_node_id === focusId) {
          edgeIds.add(edge.edge_id);
          nodeIds.add(edge.source_node_id);
          nodeIds.add(edge.target_node_id);
        }
      }
      return {
        highlightedNodeIds: nodeIds,
        highlightedEdgeIds: edgeIds,
        hasActivePathHighlight: true,
      };
    }, [hoveredNodeId, selectedNodeId, skillGapResult, roadmap]);

  useEffect(() => {
    setNodes((prev) =>
      prev.map((node) => {
        const overlayState = resolveSkillGapOverlayState(
          node.id,
          skillGapResult
        );
        let isPathHighlighted = false;
        let isDimmed = false;

        if (!overlayState) {
          if (hasActivePathHighlight) {
            isPathHighlighted = highlightedNodeIds.has(node.id);
            isDimmed = !isPathHighlighted;
          } else if (activeTierFilter !== "all") {
            const nodeTier = node.data.item.momentum?.tier ?? null;
            isDimmed = nodeTier !== activeTierFilter;
            isPathHighlighted = nodeTier === activeTierFilter;
          }
        }

        return {
          ...node,
          selected: node.id === selectedNodeId,
          data: {
            ...node.data,
            isSelected: node.id === selectedNodeId,
            overlayState,
            isPathHighlighted,
            isDimmed,
          },
        };
      })
    );
  }, [
    selectedNodeId,
    skillGapResult,
    hasActivePathHighlight,
    highlightedNodeIds,
    activeTierFilter,
    setNodes,
  ]);

  useEffect(() => {
    setEdges((prev) =>
      prev.map((edge) => {
        if (skillGapResult) {
          return {
            ...edge,
            style: {
              ...(edge.style ?? {}),
              opacity: 1,
              strokeWidth: 2,
            },
          };
        }
        if (hasActivePathHighlight) {
          const isConnected = highlightedEdgeIds.has(edge.id);
          return {
            ...edge,
            style: {
              ...(edge.style ?? {}),
              opacity: isConnected ? 1 : 0.16,
              strokeWidth: isConnected ? 2.75 : 1.75,
            },
          };
        }
        if (activeTierFilter !== "all") {
          return {
            ...edge,
            style: {
              ...(edge.style ?? {}),
              opacity: 0.35,
              strokeWidth: 1.75,
            },
          };
        }
        return {
          ...edge,
          style: {
            ...(edge.style ?? {}),
            opacity: 1,
            strokeWidth: 2,
          },
        };
      })
    );
  }, [
    skillGapResult,
    hasActivePathHighlight,
    highlightedEdgeIds,
    activeTierFilter,
    setEdges,
  ]);

  const graphKey = roadmap
    ? `${roadmap.mode}:${roadmap.nodes.length}:${roadmap.edges.length}`
    : mode;

  const suppressAutoFit = Boolean(
    focusRequest &&
      roadmap?.nodes.some((node) => node.node_id === focusRequest.nodeId)
  );

  return (
    <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      {/* Compact Canvas Toolbar: Graduate Tier Filters + Edge Legend + Fit View */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-3 py-2 sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          {mode === "graduate" && (
            <div
              role="group"
              aria-label="Filter roles by Hiring and Growth tier"
              data-testid="tier-filter-group"
              className="flex flex-wrap items-center gap-1.5"
            >
              {TIER_FILTER_OPTIONS.map((option) => {
                const selected = activeTierFilter === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    data-testid={`tier-filter-${option.value}`}
                    onClick={() => onTierFilterChange(option.value)}
                    className={`inline-flex min-h-[36px] cursor-pointer items-center rounded-full border px-2.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 sm:min-h-[32px] ${
                      selected
                        ? option.activeClass
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-400 hover:text-slate-900"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="hidden flex-wrap items-center gap-2.5 text-[11px] text-slate-600 xl:flex">
            {mode === "graduate" && (
              <span aria-hidden="true" className="text-slate-300">
                |
              </span>
            )}
            {EDGE_LEGEND_ORDER.map((edgeType) => {
              const style = EDGE_VISUAL_STYLES[edgeType];
              return (
                <span
                  key={edgeType}
                  className="inline-flex items-center gap-1"
                >
                  <svg
                    width="18"
                    height="8"
                    viewBox="0 0 18 8"
                    aria-hidden="true"
                  >
                    <line
                      x1="0"
                      y1="4"
                      x2="18"
                      y2="4"
                      stroke={style.stroke}
                      strokeWidth="2.2"
                      strokeDasharray={style.strokeDasharray}
                    />
                  </svg>
                  <span>{style.label}</span>
                </span>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {roadmap && (
            <span className="hidden font-mono text-[11px] text-slate-500 sm:inline">
              {roadmap.nodes.length} nodes • {roadmap.edges.length} edges
            </span>
          )}
          <button
            type="button"
            data-testid="fit-view-button"
            onClick={handleFitViewClick}
            disabled={!roadmap || roadmap.nodes.length === 0}
            className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 transition hover:border-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[32px]"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Fit View</span>
          </button>
        </div>
      </div>

      {/* Interactive Canvas Viewport */}
      <div
        data-testid="roadmap-canvas"
        className="relative h-[520px] w-full bg-slate-50/50 sm:h-[580px] lg:h-[calc(100vh-195px)] lg:min-h-[480px] lg:max-h-[760px]"
      >
        {loading && !waking && (
          <div
            aria-busy="true"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-white/85 backdrop-blur-xs"
          >
            <Loader2
              className="h-7 w-7 animate-spin text-[#0F172A]"
              aria-hidden="true"
            />
            <p className="text-sm font-semibold text-slate-700">
              Loading {mode === "student" ? "Student Pathways" : "Graduate Job Roles"} roadmap...
            </p>
          </div>
        )}

        {waking && wakeStartedAt !== null && (
          <RoadmapWakingCard wakeStartedAt={wakeStartedAt} onTryNow={onRetry} />
        )}

        {!loading && !waking && error && (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <div className="max-w-md rounded-2xl border border-red-200 bg-red-50 p-5 text-red-950">
              <AlertCircle
                className="mx-auto h-8 w-8 text-red-700"
                aria-hidden="true"
              />
              <h2 className="mt-2 text-base font-bold">
                Unable to Load Roadmap Graph
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-red-800">
                {error}
              </p>
              <button
                type="button"
                onClick={onRetry}
                className="mt-4 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-[#0F172A] px-4 text-xs font-semibold text-white transition hover:bg-slate-800"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Retry Connection</span>
              </button>
            </div>
          </div>
        )}

        {!loading && !waking && !error && roadmap && roadmap.nodes.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <p className="text-sm font-semibold text-slate-700">
              No roadmap nodes returned for{" "}
              <span className="font-mono">{mode}</span> mode yet.
            </p>
          </div>
        )}

        {!error && roadmap && roadmap.nodes.length > 0 && (
          <ReactFlow
            className="light"
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={(_event, node) => onSelectNode(node.id)}
            onNodeMouseEnter={(_event, node) => setHoveredNodeId(node.id)}
            onNodeMouseLeave={() => setHoveredNodeId(null)}
            onPaneClick={() => setHoveredNodeId(null)}
            fitView
            fitViewOptions={{ padding: 0.18 }}
            minZoom={0.15}
            maxZoom={1.75}
            style={{ backgroundColor: "#F8FAFC" }}
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              bgColor="#F8FAFC"
              gap={20}
              size={1.25}
              color="#CBD5E1"
            />
            <Controls position="bottom-left" showInteractive={false} />
            <MiniMap
              position="bottom-right"
              bgColor="#FFFFFF"
              maskColor="rgba(248, 250, 252, 0.72)"
              pannable
              zoomable
              nodeStrokeWidth={2}
              nodeColor={getMiniMapNodeColor}
            />
            <FitViewActionBridge onRegister={registerFitViewAction} />
            <FitViewOnGraphChange
              graphKey={graphKey}
              suppressAutoFit={suppressAutoFit}
            />
            <FocusNodeOnRequest nodes={nodes} focusRequest={focusRequest} />
          </ReactFlow>
        )}
      </div>
    </div>
  );
}

export function RoadmapCanvas(props: RoadmapCanvasProps) {
  return (
    <ReactFlowProvider>
      <RoadmapCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
