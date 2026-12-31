import dagre from "@dagrejs/dagre";
import { MarkerType } from "@xyflow/react";
import type { Edge, Node } from "@xyflow/react";
import type {
  EdgeType,
  RoadmapEdgeItem,
  RoadmapNodeItem,
  SkillGapOverlayState,
  SkillGapSimulateResponse,
} from "@/types/api";

export const ROADMAP_NODE_WIDTH = 272;
export const ROADMAP_NODE_HEIGHT = 148;

export interface RoadmapFlowNodeData extends Record<string, unknown> {
  item: RoadmapNodeItem;
  isSelected: boolean;
  overlayState: SkillGapOverlayState | null;
  isPathHighlighted?: boolean;
  isDimmed?: boolean;
  onSelectNode: (nodeId: string) => void;
  onInspectMomentum: (nodeId: string) => void;
}

export interface SkillGapOverlaySets {
  targetRoleId: string;
  completedSkillIds: Set<string>;
  missingSkillIds: Set<string>;
  recommendedProjectIds: Set<string>;
}

export function createSkillGapOverlaySets(
  result: SkillGapSimulateResponse | null
): SkillGapOverlaySets | null {
  if (!result) {
    return null;
  }
  return {
    targetRoleId: result.target_role_id,
    completedSkillIds: new Set(result.completed_skill_ids),
    missingSkillIds: new Set(result.missing_bridge_skill_ids),
    recommendedProjectIds: new Set(result.recommended_project_ids),
  };
}

export function resolveSkillGapOverlayStateFromSets(
  nodeId: string,
  sets: SkillGapOverlaySets | null
): SkillGapOverlayState | null {
  if (!sets) {
    return null;
  }
  if (nodeId === sets.targetRoleId) {
    return "target";
  }
  if (sets.completedSkillIds.has(nodeId)) {
    return "completed";
  }
  if (sets.missingSkillIds.has(nodeId)) {
    return "missing";
  }
  if (sets.recommendedProjectIds.has(nodeId)) {
    return "project";
  }
  return "unrelated";
}

export function resolveSkillGapOverlayState(
  nodeId: string,
  result: SkillGapSimulateResponse | null
): SkillGapOverlayState | null {
  return resolveSkillGapOverlayStateFromSets(
    nodeId,
    createSkillGapOverlaySets(result)
  );
}

export type RoadmapFlowNode = Node<RoadmapFlowNodeData, "roadmapNode">;

export interface EdgeVisualStyle {
  label: string;
  stroke: string;
  strokeDasharray?: string;
  animated?: boolean;
}

export const EDGE_VISUAL_STYLES: Record<EdgeType, EdgeVisualStyle> = {
  pathway: {
    label: "Pathway Progression",
    stroke: "#0F172A",
  },
  requires: {
    label: "Required Skill / Tool",
    stroke: "#0284C7",
    strokeDasharray: "6 3",
  },
  builds_to: {
    label: "Starter Project / Applied",
    stroke: "#4F46E5",
    strokeDasharray: "2 4",
  },
  pivot: {
    label: "Recommended Pivot",
    stroke: "#D97706",
    strokeDasharray: "8 4",
  },
};

export function buildRoadmapFlowGraph(
  apiNodes: readonly RoadmapNodeItem[],
  apiEdges: readonly RoadmapEdgeItem[],
  selectedNodeId: string | null,
  onSelectNode: (nodeId: string) => void,
  onInspectMomentum: (nodeId: string) => void,
  skillGapResult: SkillGapSimulateResponse | null = null
): { nodes: RoadmapFlowNode[]; edges: Edge[] } {
  const graph = new dagre.graphlib.Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({
    rankdir: "TB",
    nodesep: 96,
    edgesep: 36,
    ranksep: 120,
    marginx: 40,
    marginy: 40,
  });

  const sortedNodes = [...apiNodes].sort((a, b) =>
    a.node_id.localeCompare(b.node_id)
  );
  const sortedEdges = [...apiEdges].sort((a, b) =>
    a.edge_id.localeCompare(b.edge_id)
  );

  for (const node of sortedNodes) {
    graph.setNode(node.node_id, {
      width: ROADMAP_NODE_WIDTH,
      height: ROADMAP_NODE_HEIGHT,
    });
  }

  const nodeIds = new Set(sortedNodes.map((node) => node.node_id));
  for (const edge of sortedEdges) {
    if (nodeIds.has(edge.source_node_id) && nodeIds.has(edge.target_node_id)) {
      graph.setEdge(edge.source_node_id, edge.target_node_id);
    }
  }

  dagre.layout(graph);

  const flowNodes: RoadmapFlowNode[] = sortedNodes.map((item) => {
    const position = graph.node(item.node_id);
    const x = position ? position.x - ROADMAP_NODE_WIDTH / 2 : 0;
    const y = position ? position.y - ROADMAP_NODE_HEIGHT / 2 : 0;

    return {
      id: item.node_id,
      type: "roadmapNode",
      position: { x, y },
      selected: item.node_id === selectedNodeId,
      data: {
        item,
        isSelected: item.node_id === selectedNodeId,
        overlayState: resolveSkillGapOverlayState(item.node_id, skillGapResult),
        onSelectNode,
        onInspectMomentum,
      },
    };
  });

  const flowEdges: Edge[] = sortedEdges
    .filter(
      (edge) =>
        nodeIds.has(edge.source_node_id) && nodeIds.has(edge.target_node_id)
    )
    .map((edge) => {
      const styleMeta = EDGE_VISUAL_STYLES[edge.edge_type];
      return {
        id: edge.edge_id,
        source: edge.source_node_id,
        target: edge.target_node_id,
        type: "smoothstep",
        label: edge.condition_label ?? undefined,
        animated: edge.edge_type === "pivot",
        style: {
          stroke: styleMeta.stroke,
          strokeWidth: 2,
          strokeDasharray: styleMeta.strokeDasharray,
        },
        labelStyle: {
          fill: "#0F172A",
          fontSize: 11,
          fontWeight: 600,
        },
        labelBgStyle: {
          fill: "#FFFFFF",
          fillOpacity: 0.96,
          stroke: "#CBD5E1",
          strokeWidth: 1,
        },
        labelBgPadding: [6, 3],
        labelBgBorderRadius: 6,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: styleMeta.stroke,
          width: 18,
          height: 18,
        },
      };
    });

  return { nodes: flowNodes, edges: flowEdges };
}
