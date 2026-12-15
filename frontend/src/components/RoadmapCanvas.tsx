"use client";

import { useEffect, useMemo, useRef } from "react";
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
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { RoadmapNodeCard } from "@/components/RoadmapNodeCard";
import {
  buildRoadmapFlowGraph,
  EDGE_VISUAL_STYLES,
  resolveSkillGapOverlayState,
} from "@/lib/roadmapLayout";
import type { RoadmapFlowNode } from "@/lib/roadmapLayout";
import type {
  AudienceMode,
  EdgeType,
  RoadmapResponse,
  SkillGapSimulateResponse,
} from "@/types/api";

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
  error: string | null;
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

function RoadmapCanvasInner({
  mode,
  roadmap,
  loading,
  error,
  selectedNodeId,
  focusRequest,
  skillGapResult,
  onSelectNode,
  onInspectMomentum,
  onRetry,
}: RoadmapCanvasProps) {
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

  useEffect(() => {
    setNodes((prev) =>
      prev.map((node) => ({
        ...node,
        selected: node.id === selectedNodeId,
        data: {
          ...node.data,
          isSelected: node.id === selectedNodeId,
          overlayState: resolveSkillGapOverlayState(node.id, skillGapResult),
        },
      }))
    );
  }, [selectedNodeId, skillGapResult, setNodes]);

  const graphKey = roadmap
    ? `${roadmap.mode}:${roadmap.nodes.length}:${roadmap.edges.length}`
    : mode;

  const suppressAutoFit = Boolean(
    focusRequest &&
      roadmap?.nodes.some((node) => node.node_id === focusRequest.nodeId)
  );

  return (
    <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      {/* Canvas Toolbar & Edge Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span className="font-semibold text-slate-800">Edge Types:</span>
          {EDGE_LEGEND_ORDER.map((edgeType) => {
            const style = EDGE_VISUAL_STYLES[edgeType];
            return (
              <span
                key={edgeType}
                className="inline-flex items-center gap-1.5"
              >
                <svg
                  width="22"
                  height="8"
                  viewBox="0 0 22 8"
                  aria-hidden="true"
                >
                  <line
                    x1="0"
                    y1="4"
                    x2="22"
                    y2="4"
                    stroke={style.stroke}
                    strokeWidth="2.5"
                    strokeDasharray={style.strokeDasharray}
                  />
                </svg>
                <span>{style.label}</span>
              </span>
            );
          })}
        </div>

        {roadmap && (
          <span className="font-mono text-xs text-slate-500">
            {roadmap.nodes.length} nodes • {roadmap.edges.length} edges
          </span>
        )}
      </div>

      {/* Interactive Canvas Viewport */}
      <div
        data-testid="roadmap-canvas"
        className="relative h-[520px] w-full bg-slate-50/50 sm:h-[580px] lg:h-[640px]"
      >
        {loading && (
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

        {!loading && error && (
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

        {!loading && !error && roadmap && roadmap.nodes.length === 0 && (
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
            fitView
            fitViewOptions={{ padding: 0.18 }}
            minZoom={0.35}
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
