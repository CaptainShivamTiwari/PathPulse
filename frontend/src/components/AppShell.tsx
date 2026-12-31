"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import {
  AlertTriangle,
  Briefcase,
  Calculator,
  GitBranch,
  GraduationCap,
  HelpCircle,
  RefreshCw,
  Sparkles,
  Target,
  TrendingUp,
  X,
} from "lucide-react";
import { AdvisorDrawer } from "@/components/AdvisorDrawer";
import { BackendStatus } from "@/components/BackendStatus";
import { CompareModal } from "@/components/CompareModal";
import { DemoDataBanner } from "@/components/DemoDataBanner";
import { GlobalSearchBar } from "@/components/GlobalSearchBar";
import { NodeInspectorDrawer } from "@/components/NodeInspectorDrawer";
import type { DrawerTab } from "@/components/NodeInspectorDrawer";
import { OfflineBanner } from "@/components/OfflineBanner";
import { RoadmapCanvas } from "@/components/RoadmapCanvas";
import type { CanvasFocusRequest } from "@/components/RoadmapCanvas";
import { ScoreBreakdownModal } from "@/components/ScoreBreakdownModal";
import { SkillGapSimulatorModal } from "@/components/SkillGapSimulatorModal";
import { SkillGapSummaryBar } from "@/components/SkillGapSummaryBar";
import {
  ApiClientError,
  fetchNodeDetail,
  fetchNodeForecast,
  fetchRoadmap,
  simulateSkillGap,
} from "@/lib/api";
import type {
  AudienceMode,
  NodeDetailResponse,
  NodeForecastResponse,
  NodeType,
  RoadmapNodeItem,
  RoadmapResponse,
  SearchResultItem,
  SkillGapSimulateRequest,
  SkillGapSimulateResponse,
} from "@/types/api";

const ONBOARDING_STORAGE_KEY = "pathpulse_onboarding_dismissed_v1";

interface ModeDescriptor {
  label: string;
  shortLabel: string;
  description: string;
}

const MODE_CONTENT: Record<AudienceMode, ModeDescriptor> = {
  student: {
    label: "Student Pathways",
    shortLabel: "Student",
    description:
      "Verified Indian STEM degree routes, entrance exams, fee tiers, and ROI payback timelines.",
  },
  graduate: {
    label: "Graduate Job Roles",
    shortLabel: "Graduate",
    description:
      "STEM & Tech roles with Hiring & Growth Scores, 3-Year Demand Outlook, skill bridges, and starter projects.",
  },
};

type StarterGoalId =
  | "after_school"
  | "college_student"
  | "tech_fresher"
  | "compare_roi";

interface StarterGoalConfig {
  id: StarterGoalId;
  label: string;
  targetMode: AudienceMode;
  preferredNodeIds: readonly string[];
  fallbackTypes: readonly NodeType[];
  targetTab: DrawerTab;
}

const STARTER_GOALS: readonly StarterGoalConfig[] = [
  {
    id: "after_school",
    label: "After Class 10/12",
    targetMode: "student",
    preferredNodeIds: ["stage_class_12_pcm", "stage_class_10_foundation"],
    fallbackTypes: ["stage", "exam"],
    targetTab: "overview",
  },
  {
    id: "college_student",
    label: "College Student",
    targetMode: "student",
    preferredNodeIds: ["degree_btech_be", "degree_bsc_ds_cs"],
    fallbackTypes: ["degree", "specialization"],
    targetTab: "overview",
  },
  {
    id: "tech_fresher",
    label: "Tech Fresher",
    targetMode: "graduate",
    preferredNodeIds: ["role_data_analyst"],
    fallbackTypes: ["role", "specialization"],
    targetTab: "overview",
  },
  {
    id: "compare_roi",
    label: "Compare ROI",
    targetMode: "student",
    preferredNodeIds: ["degree_btech_be", "degree_bsc_ds_cs"],
    fallbackTypes: ["degree", "role"],
    targetTab: "roi",
  },
];

function resolveStarterNodeId(
  nodes: readonly RoadmapNodeItem[],
  goal: StarterGoalConfig
): string | null {
  for (const preferredId of goal.preferredNodeIds) {
    if (nodes.some((node) => node.node_id === preferredId)) {
      return preferredId;
    }
  }
  for (const fallbackType of goal.fallbackTypes) {
    const match = nodes.find((node) => node.node_type === fallbackType);
    if (match) {
      return match.node_id;
    }
  }
  return nodes[0]?.node_id ?? null;
}

function formatApiErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Unexpected error communicating with PathPulse API.";
}

export function AppShell() {
  const [mode, setMode] = useState<AudienceMode>("graduate");
  const [advisorOpen, setAdvisorOpen] = useState<boolean>(false);
  const [scoreInfoOpen, setScoreInfoOpen] = useState<boolean>(false);
  const [onboardingVisible, setOnboardingVisible] = useState<boolean>(false);

  const [roadmap, setRoadmap] = useState<RoadmapResponse | null>(null);
  const [roadmapLoading, setRoadmapLoading] = useState<boolean>(true);
  const [roadmapError, setRoadmapError] = useState<string | null>(null);
  const [roadmapReloadNonce, setRoadmapReloadNonce] = useState<number>(0);
  const [healthRefreshSignal, setHealthRefreshSignal] = useState<number>(0);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("overview");
  const [compareOpen, setCompareOpen] = useState<boolean>(false);
  const [focusRequest, setFocusRequest] = useState<CanvasFocusRequest | null>(
    null
  );
  const [modalNodeId, setModalNodeId] = useState<string | null>(null);
  const [roiResultHasMock, setRoiResultHasMock] = useState<boolean>(false);
  const [searchResultHasMock, setSearchResultHasMock] =
    useState<boolean>(false);
  const [advisorResultHasMock, setAdvisorResultHasMock] =
    useState<boolean>(false);
  const [compareResultHasMock, setCompareResultHasMock] =
    useState<boolean>(false);

  const [skillGapOpen, setSkillGapOpen] = useState<boolean>(false);
  const [skillGapBackground, setSkillGapBackground] =
    useState<string>("B.E. ECE");
  const [skillGapTargetRoleId, setSkillGapTargetRoleId] = useState<string>("");
  const [skillGapKnownSkillIds, setSkillGapKnownSkillIds] = useState<string[]>(
    []
  );
  const [skillGapResult, setSkillGapResult] =
    useState<SkillGapSimulateResponse | null>(null);
  const [skillGapSubmitting, setSkillGapSubmitting] = useState<boolean>(false);
  const [skillGapError, setSkillGapError] = useState<string | null>(null);
  const [nodeDetailsById, setNodeDetailsById] = useState<
    Record<string, NodeDetailResponse>
  >({});
  const [detailLoadingId, setDetailLoadingId] = useState<string | null>(null);
  const [detailErrorsById, setDetailErrorsById] = useState<
    Record<string, string>
  >({});

  const [forecastsById, setForecastsById] = useState<
    Record<string, NodeForecastResponse | null>
  >({});
  const [forecastLoadingId, setForecastLoadingId] = useState<string | null>(
    null
  );
  const [forecastErrorsById, setForecastErrorsById] = useState<
    Record<string, string>
  >({});

  const advisorTriggerRef = useRef<HTMLButtonElement | null>(null);
  const studentTabRef = useRef<HTMLButtonElement | null>(null);
  const graduateTabRef = useRef<HTMLButtonElement | null>(null);
  const pendingStarterGoalRef = useRef<StarterGoalConfig | null>(null);

  // Hydration-safe onboarding visibility check
  useEffect(() => {
    try {
      const dismissed = window.localStorage.getItem(ONBOARDING_STORAGE_KEY);
      if (dismissed !== "1") {
        // Defer via microtask/rAF to avoid synchronous setState-in-effect warnings.
        const frameId = window.requestAnimationFrame(() => {
          setOnboardingVisible(true);
        });
        return () => window.cancelAnimationFrame(frameId);
      }
    } catch {
      // Ignore storage access errors in restricted browsing contexts.
    }
    return undefined;
  }, []);

  const handleDismissOnboarding = useCallback(() => {
    setOnboardingVisible(false);
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
    } catch {
      // Ignore storage write errors.
    }
  }, []);

  const loadNodeDetailRef = useRef<(nodeId: string, forceRefresh?: boolean) => void>(
    () => {}
  );
  const loadNodeForecastRef = useRef<
    (nodeId: string, forceRefresh?: boolean) => void
  >(() => {});

  useEffect(() => {
    const controller = new AbortController();

    void fetchRoadmap(mode, controller.signal)
      .then((payload) => {
        if (controller.signal.aborted) {
          return;
        }
        setRoadmap(payload);
        setRoadmapError(null);
        setRoadmapLoading(false);
        setHealthRefreshSignal((n) => n + 1);

        const pendingGoal = pendingStarterGoalRef.current;
        if (pendingGoal && pendingGoal.targetMode === payload.mode) {
          pendingStarterGoalRef.current = null;
          const targetId = resolveStarterNodeId(payload.nodes, pendingGoal);
          if (targetId) {
            setSelectedNodeId(targetId);
            setDrawerTab(pendingGoal.targetTab);
            setRoiResultHasMock(false);
            setFocusRequest((prev) => ({
              nodeId: targetId,
              nonce: (prev?.nonce ?? 0) + 1,
            }));
            loadNodeDetailRef.current(targetId);
            loadNodeForecastRef.current(targetId);
          }
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        setRoadmap(null);
        setRoadmapError(formatApiErrorMessage(error));
        setRoadmapLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [mode, roadmapReloadNonce]);

  const loadNodeDetail = useCallback(
    (nodeId: string, forceRefresh = false) => {
      if (!forceRefresh && nodeDetailsById[nodeId]) {
        return;
      }

      setDetailLoadingId(nodeId);
      setDetailErrorsById((prev) => {
        const next = { ...prev };
        delete next[nodeId];
        return next;
      });

      void fetchNodeDetail(nodeId)
        .then((detail) => {
          setNodeDetailsById((prev) => ({
            ...prev,
            [nodeId]: detail,
          }));
          setDetailLoadingId((current) => (current === nodeId ? null : current));
        })
        .catch((error: unknown) => {
          setDetailErrorsById((prev) => ({
            ...prev,
            [nodeId]: formatApiErrorMessage(error),
          }));
          setDetailLoadingId((current) => (current === nodeId ? null : current));
        });
    },
    [nodeDetailsById]
  );

  const loadNodeForecast = useCallback(
    (nodeId: string, forceRefresh = false) => {
      if (
        !forceRefresh &&
        Object.prototype.hasOwnProperty.call(forecastsById, nodeId)
      ) {
        return;
      }

      setForecastLoadingId(nodeId);
      setForecastErrorsById((prev) => {
        const next = { ...prev };
        delete next[nodeId];
        return next;
      });

      void fetchNodeForecast(nodeId)
        .then((forecast) => {
          setForecastsById((prev) => ({
            ...prev,
            [nodeId]: forecast,
          }));
          setForecastLoadingId((current) =>
            current === nodeId ? null : current
          );
        })
        .catch((error: unknown) => {
          setForecastErrorsById((prev) => ({
            ...prev,
            [nodeId]: formatApiErrorMessage(error),
          }));
          setForecastLoadingId((current) =>
            current === nodeId ? null : current
          );
        });
    },
    [forecastsById]
  );

  useEffect(() => {
    loadNodeDetailRef.current = loadNodeDetail;
    loadNodeForecastRef.current = loadNodeForecast;
  }, [loadNodeDetail, loadNodeForecast]);

  const handleEnsureNodeData = useCallback(
    (nodeId: string) => {
      loadNodeDetail(nodeId);
      loadNodeForecast(nodeId);
    },
    [loadNodeDetail, loadNodeForecast]
  );

  const handleModeChange = useCallback((nextMode: AudienceMode) => {
    pendingStarterGoalRef.current = null;
    setMode(nextMode);
    setSelectedNodeId(null);
    setDrawerTab("overview");
    setCompareOpen(false);
    setCompareResultHasMock(false);
    setFocusRequest(null);
    setModalNodeId(null);
    setRoiResultHasMock(false);
    setSkillGapOpen(false);
    setSkillGapResult(null);
    setSkillGapError(null);
    setRoadmapLoading(true);
    setRoadmapError(null);
  }, []);

  const handleRetryRoadmap = useCallback(() => {
    setRoadmapLoading(true);
    setRoadmapError(null);
    setRoadmapReloadNonce((n) => n + 1);
  }, []);

  const handleSelectNode = useCallback(
    (nodeId: string) => {
      setSelectedNodeId(nodeId);
      setDrawerTab("overview");
      setRoiResultHasMock(false);
      loadNodeDetail(nodeId);
      loadNodeForecast(nodeId);
    },
    [loadNodeDetail, loadNodeForecast]
  );

  const handleStarterGoalClick = useCallback(
    (goal: StarterGoalConfig) => {
      setCompareOpen(false);
      setModalNodeId(null);
      if (goal.targetMode === mode && roadmap && roadmap.mode === mode) {
        const targetId = resolveStarterNodeId(roadmap.nodes, goal);
        if (targetId) {
          setSelectedNodeId(targetId);
          setDrawerTab(goal.targetTab);
          setRoiResultHasMock(false);
          setFocusRequest((prev) => ({
            nodeId: targetId,
            nonce: (prev?.nonce ?? 0) + 1,
          }));
          loadNodeDetail(targetId);
          loadNodeForecast(targetId);
        }
        return;
      }

      pendingStarterGoalRef.current = goal;
      setMode(goal.targetMode);
      setSelectedNodeId(null);
      setDrawerTab(goal.targetTab);
      setRoiResultHasMock(false);
      setSkillGapOpen(false);
      setSkillGapResult(null);
      setSkillGapError(null);
      setRoadmapLoading(true);
      setRoadmapError(null);
    },
    [loadNodeDetail, loadNodeForecast, mode, roadmap]
  );

  const handleSelectSearchResult = useCallback(
    (item: SearchResultItem) => {
      pendingStarterGoalRef.current = null;
      if (item.mode !== mode) {
        setMode(item.mode);
        setModalNodeId(null);
        setCompareOpen(false);
        setSkillGapOpen(false);
        setSkillGapResult(null);
        setSkillGapError(null);
        setRoadmapLoading(true);
        setRoadmapError(null);
      }
      setSelectedNodeId(item.node_id);
      setDrawerTab("overview");
      setRoiResultHasMock(false);
      setFocusRequest((prev) => ({
        nodeId: item.node_id,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
      loadNodeDetail(item.node_id);
      loadNodeForecast(item.node_id);
    },
    [loadNodeDetail, loadNodeForecast, mode]
  );

  const handleInspectMomentum = useCallback(
    (nodeId: string) => {
      setSelectedNodeId(nodeId);
      setModalNodeId(nodeId);
      loadNodeDetail(nodeId);
      loadNodeForecast(nodeId);
    },
    [loadNodeDetail, loadNodeForecast]
  );

  const handleRunSkillGap = useCallback(
    (payload: SkillGapSimulateRequest) => {
      setSkillGapSubmitting(true);
      setSkillGapError(null);
      setSkillGapBackground(payload.current_background);
      setSkillGapTargetRoleId(payload.target_role_id);
      setSkillGapKnownSkillIds(payload.known_skill_ids);

      void simulateSkillGap(payload)
        .then((response) => {
          setSkillGapResult(response);
          setSkillGapOpen(false);
          setSkillGapSubmitting(false);
        })
        .catch((error: unknown) => {
          setSkillGapError(formatApiErrorMessage(error));
          setSkillGapSubmitting(false);
        });
    },
    []
  );

  const handleResetSkillGap = useCallback(() => {
    setSkillGapResult(null);
    setSkillGapError(null);
  }, []);

  const handleJumpToCitationNode = useCallback(
    async (nodeId: string): Promise<string | null> => {
      const inCurrentMode = roadmap?.nodes.some(
        (node) => node.node_id === nodeId
      );

      if (inCurrentMode) {
        setSelectedNodeId(nodeId);
        setDrawerTab("overview");
        setCompareOpen(false);
        setRoiResultHasMock(false);
        setFocusRequest((prev) => ({
          nodeId,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
        loadNodeDetail(nodeId);
        loadNodeForecast(nodeId);
        if (window.matchMedia("(max-width: 1023px)").matches) {
          setAdvisorOpen(false);
        }
        return null;
      }

      try {
        const detail = await fetchNodeDetail(nodeId);
        setNodeDetailsById((prev) => ({
          ...prev,
          [nodeId]: detail,
        }));
        if (detail.mode !== mode) {
          setMode(detail.mode);
          setModalNodeId(null);
          setCompareOpen(false);
          setSkillGapOpen(false);
          setSkillGapResult(null);
          setSkillGapError(null);
          setRoadmapLoading(true);
          setRoadmapError(null);
        }
        setSelectedNodeId(nodeId);
        setDrawerTab("overview");
        setRoiResultHasMock(false);
        setFocusRequest((prev) => ({
          nodeId,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
        loadNodeForecast(nodeId);
        if (window.matchMedia("(max-width: 1023px)").matches) {
          setAdvisorOpen(false);
        }
        return null;
      } catch (error: unknown) {
        return `Unable to open roadmap node "${nodeId}": ${formatApiErrorMessage(error)}`;
      }
    },
    [loadNodeDetail, loadNodeForecast, mode, roadmap]
  );

  const handleCloseAdvisor = useCallback(() => {
    setAdvisorOpen(false);
  }, []);

  const handleModeKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    current: AudienceMode
  ) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const next: AudienceMode = current === "student" ? "graduate" : "student";
      handleModeChange(next);
      if (next === "student") {
        studentTabRef.current?.focus();
      } else {
        graduateTabRef.current?.focus();
      }
    }
  };

  const activeContent = MODE_CONTENT[mode];

  const selectedRoadmapNode = useMemo(() => {
    if (!roadmap || !selectedNodeId) {
      return null;
    }
    return roadmap.nodes.find((node) => node.node_id === selectedNodeId) ?? null;
  }, [roadmap, selectedNodeId]);

  const activeDetail = selectedNodeId
    ? (nodeDetailsById[selectedNodeId] ?? null)
    : null;
  const activeForecast = selectedNodeId
    ? (forecastsById[selectedNodeId] ?? null)
    : null;
  const modalDetail = modalNodeId
    ? (nodeDetailsById[modalNodeId] ?? null)
    : null;
  const modalRoadmapNode = useMemo(() => {
    if (!roadmap || !modalNodeId) {
      return null;
    }
    return roadmap.nodes.find((node) => node.node_id === modalNodeId) ?? null;
  }, [roadmap, modalNodeId]);

  const graduateRoles = useMemo(() => {
    if (!roadmap || roadmap.mode !== "graduate") {
      return [];
    }
    return roadmap.nodes.filter(
      (node) =>
        node.node_type === "role" || node.node_type === "specialization"
    );
  }, [roadmap]);

  const graduateSkills = useMemo(() => {
    if (!roadmap || roadmap.mode !== "graduate") {
      return [];
    }
    return roadmap.nodes.filter(
      (node) => node.node_type === "skill" || node.node_type === "tool"
    );
  }, [roadmap]);

  const comparableNodes = useMemo(() => {
    if (!roadmap) {
      return [];
    }
    return roadmap.nodes.filter((node) =>
      mode === "graduate"
        ? node.node_type === "role" || node.node_type === "specialization"
        : node.node_type === "degree" || node.node_type === "specialization"
    );
  }, [mode, roadmap]);

  const canCompareSelectedNode = useMemo(() => {
    if (!selectedRoadmapNode || comparableNodes.length < 2) {
      return false;
    }
    return comparableNodes.some(
      (node) => node.node_id === selectedRoadmapNode.node_id
    );
  }, [comparableNodes, selectedRoadmapNode]);

  const resolvedTargetRoleId = useMemo(() => {
    if (
      skillGapTargetRoleId &&
      graduateRoles.some((role) => role.node_id === skillGapTargetRoleId)
    ) {
      return skillGapTargetRoleId;
    }
    return graduateRoles[0]?.node_id ?? "";
  }, [graduateRoles, skillGapTargetRoleId]);

  const targetRoleTitle = useMemo(() => {
    if (!skillGapResult) {
      return "";
    }
    return (
      graduateRoles.find(
        (role) => role.node_id === skillGapResult.target_role_id
      )?.title ?? skillGapResult.target_role_id
    );
  }, [graduateRoles, skillGapResult]);

  const { hasMockData, provisionalFields } = useMemo(() => {
    const fields: string[] = [];
    const roadmapHasMock = roadmap?.has_mock_data ?? false;
    const activeDetailHasMock = activeDetail?.has_mock_data ?? false;
    const activeForecastHasMock = activeForecast?.has_mock_data ?? false;
    const modalDetailHasMock = modalDetail?.has_mock_data ?? false;
    const skillGapHasMock = skillGapResult?.has_mock_data ?? false;

    if (roadmap?.nodes.some((n) => n.is_mock)) {
      fields.push("Roadmap Nodes");
    }
    if (roadmap?.edges.some((e) => e.is_mock)) {
      fields.push("Roadmap Edges");
    }
    if (
      roadmapHasMock &&
      !roadmap?.nodes.some((n) => n.is_mock) &&
      !roadmap?.edges.some((e) => e.is_mock)
    ) {
      fields.push("Market Momentum Score & Demand Inputs");
    }

    const inspected = modalDetail ?? activeDetail;
    if (
      inspected?.market_score?.is_mock &&
      !fields.includes("Market Momentum Score & Demand Inputs")
    ) {
      fields.push("Market Momentum Score & Demand Inputs");
    }
    if (inspected?.roi_profiles.some((profile) => profile.is_mock) || roiResultHasMock) {
      fields.push("ROI Tuition & Salary Profiles");
    }
    if (activeForecastHasMock) {
      fields.push("Demand Time-Series & Forecast");
    }
    if (skillGapHasMock) {
      fields.push("Skill-Gap Simulator Nodes");
    }
    if (searchResultHasMock) {
      fields.push("Global Search Index");
    }
    if (advisorResultHasMock) {
      fields.push("AI Advisor Citations");
    }
    if (compareResultHasMock) {
      fields.push("Side-by-Side Comparison Data");
    }

    const anyMock =
      roadmapHasMock ||
      activeDetailHasMock ||
      activeForecastHasMock ||
      modalDetailHasMock ||
      roiResultHasMock ||
      skillGapHasMock ||
      searchResultHasMock ||
      advisorResultHasMock ||
      compareResultHasMock;
    if (anyMock && fields.length === 0) {
      fields.push("Provisional Dataset Records");
    }

    return { hasMockData: anyMock, provisionalFields: fields };
  }, [
    roadmap,
    activeDetail,
    activeForecast,
    modalDetail,
    roiResultHasMock,
    skillGapResult,
    searchResultHasMock,
    advisorResultHasMock,
    compareResultHasMock,
  ]);

  const latestVerifiedDate = useMemo<string | null>(() => {
    if (!roadmap || roadmap.nodes.length === 0) {
      return null;
    }
    let latest: string | null = null;
    for (const node of roadmap.nodes) {
      if (node.last_verified && (!latest || node.last_verified > latest)) {
        latest = node.last_verified;
      }
    }
    return latest;
  }, [roadmap]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Top Application Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand Logo */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F172A] text-white shadow-sm">
              <svg
                viewBox="0 0 32 32"
                className="h-6 w-6"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M4 17H9L12.5 9L17 23L20.5 14L23 17H28"
                  stroke="#38BDF8"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="28" cy="17" r="2.2" fill="#10B981" />
              </svg>
            </div>
            <div>
              <span className="block text-lg font-bold tracking-tight text-[#0F172A]">
                PathPulse
              </span>
              <span className="hidden text-xs font-medium text-slate-500 sm:block">
                Career Intelligence Platform
              </span>
            </div>
          </div>

          {/* Accessible Audience Mode Toggle */}
          <div
            role="tablist"
            aria-label="Audience mode"
            className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1"
          >
            <button
              ref={studentTabRef}
              type="button"
              role="tab"
              id="tab-student"
              aria-selected={mode === "student"}
              aria-controls="workspace-panel"
              tabIndex={mode === "student" ? 0 : -1}
              onClick={() => handleModeChange("student")}
              onKeyDown={(e) => handleModeKeyDown(e, "student")}
              className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                mode === "student"
                  ? "bg-[#0F172A] text-white shadow-sm"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              <GraduationCap className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">
                {MODE_CONTENT.student.shortLabel}
              </span>
              <span className="hidden sm:inline">
                {MODE_CONTENT.student.label}
              </span>
            </button>

            <button
              ref={graduateTabRef}
              type="button"
              role="tab"
              id="tab-graduate"
              aria-selected={mode === "graduate"}
              aria-controls="workspace-panel"
              tabIndex={mode === "graduate" ? 0 : -1}
              onClick={() => handleModeChange("graduate")}
              onKeyDown={(e) => handleModeKeyDown(e, "graduate")}
              className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                mode === "graduate"
                  ? "bg-[#0F172A] text-white shadow-sm"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              <GitBranch className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">
                {MODE_CONTENT.graduate.shortLabel}
              </span>
              <span className="hidden sm:inline">
                {MODE_CONTENT.graduate.label}
              </span>
            </button>
          </div>

          {/* Global Fuzzy Search Bar + Skill-Gap + AI Advisor + Backend Status */}
          <div className="flex w-full flex-wrap items-center justify-between gap-2 lg:w-auto lg:justify-end">
            <GlobalSearchBar
              activeMode={mode}
              shortcutsDisabled={
                advisorOpen ||
                skillGapOpen ||
                modalNodeId !== null ||
                compareOpen
              }
              onSelectResult={handleSelectSearchResult}
              onSearchMockChange={setSearchResultHasMock}
            />

            {mode === "graduate" && (
              <button
                type="button"
                data-testid="skill-gap-trigger-button"
                onClick={() => {
                  setSkillGapError(null);
                  setSkillGapOpen(true);
                }}
                disabled={graduateRoles.length === 0}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-900 transition hover:border-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Target className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                <span>Skill-Gap Simulator</span>
              </button>
            )}

            <button
              ref={advisorTriggerRef}
              type="button"
              data-testid="advisor-trigger-button"
              aria-expanded={advisorOpen}
              aria-controls="ai-advisor-drawer"
              onClick={() => setAdvisorOpen((prev) => !prev)}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-slate-900 bg-[#0F172A] px-3.5 text-sm font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <Sparkles className="h-4 w-4 text-sky-300" aria-hidden="true" />
              <span>AI Advisor</span>
            </button>

            <BackendStatus refreshSignal={healthRefreshSignal} />
          </div>
        </div>
      </header>

      {/* Offline Cached View Notice (`docs/design.md` Section 5) */}
      <OfflineBanner lastVerifiedDate={latestVerifiedDate} />

      {/* Demo Data Guardrail Banner (`docs/rules.md` Rule 1.2) */}
      <DemoDataBanner
        visible={hasMockData}
        provisionalFields={provisionalFields}
      />

      {/* Main Interactive Workspace */}
      <main className="mx-auto w-full max-w-7xl px-3 py-3 sm:px-6 sm:py-3.5">
        <div
          id="workspace-panel"
          role="tabpanel"
          aria-labelledby={mode === "student" ? "tab-student" : "tab-graduate"}
          className="flex flex-col gap-3"
        >
        {/* Compact Above-the-Fold Workspace Strip */}
        <section className="relative rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-xs sm:px-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="text-base font-bold tracking-tight text-[#0F172A] sm:text-lg">
                {activeContent.label}
              </h1>
              <span className="hidden text-xs text-slate-500 lg:inline">
                {activeContent.description}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-700">
              <span
                data-testid="momentum-color-key"
                className="flex flex-wrap items-center gap-x-2.5 gap-y-1"
              >
                <span className="inline-flex items-center gap-1 text-[#065F46]">
                  <TrendingUp className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Green: High Growth</span>
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  •
                </span>
                <span className="inline-flex items-center gap-1 text-[#92400E]">
                  <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Orange: Skill-Dependent</span>
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  •
                </span>
                <span className="inline-flex items-center gap-1 text-[#991B1B]">
                  <RefreshCw className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Red: Pivot Recommended</span>
                </span>
              </span>

              <button
                type="button"
                data-testid="score-info-tooltip-button"
                aria-expanded={scoreInfoOpen}
                aria-label="How this score works"
                onClick={() => setScoreInfoOpen((prev) => !prev)}
                className="inline-flex min-h-[32px] min-w-[32px] cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 transition hover:border-slate-400 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                <HelpCircle className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {scoreInfoOpen && (
            <div
              role="note"
              data-testid="score-info-popover"
              className="mt-2 flex items-start justify-between gap-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-950"
            >
              <p className="leading-relaxed">
                <strong>How this score works:</strong> Every job role gets a{" "}
                <strong>Hiring &amp; Growth Score</strong> (0–100) from hiring
                growth, competition balance, entry salary, automation
                resilience, and data confidence, paired with a{" "}
                <strong>3-Year Demand Outlook</strong>. Click any badge on the
                map to inspect the full numbers.
              </p>
              <button
                type="button"
                onClick={() => setScoreInfoOpen(false)}
                aria-label="Dismiss score info"
                className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-sky-800 hover:bg-sky-100"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </section>

        {/* Dismissible 1-Click Onboarding Starter Bar */}
        {onboardingVisible && (
          <section
            aria-label="Quick start goals"
            data-testid="onboarding-starter-bar"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 sm:px-4"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#0F172A]">
                Where are you right now?
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {STARTER_GOALS.map((goal) => (
                  <button
                    key={goal.id}
                    type="button"
                    data-testid={`starter-goal-${goal.id}`}
                    onClick={() => handleStarterGoalClick(goal)}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg border border-sky-300 bg-white px-2.5 text-xs font-semibold text-[#0F172A] transition hover:border-slate-900 hover:bg-slate-900 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 sm:min-h-[36px]"
                  >
                    {goal.id === "after_school" && (
                      <GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    {goal.id === "college_student" && (
                      <GitBranch className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    {goal.id === "tech_fresher" && (
                      <Briefcase className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    {goal.id === "compare_roi" && (
                      <Calculator className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{goal.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleDismissOnboarding}
              aria-label="Dismiss quick start bar"
              data-testid="onboarding-dismiss-button"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-sky-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 sm:min-h-[36px] sm:min-w-[36px]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </section>
        )}

        {/* Sticky Skill-Gap Simulator Summary Bar */}
        {mode === "graduate" && skillGapResult && (
          <SkillGapSummaryBar
            result={skillGapResult}
            targetRoleTitle={targetRoleTitle}
            currentBackground={skillGapBackground}
            onEdit={() => {
              setSkillGapError(null);
              setSkillGapOpen(true);
            }}
            onReset={handleResetSkillGap}
          />
        )}

        {/* Side-by-Side React Flow Canvas + Node Intelligence Drawer */}
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
          <RoadmapCanvas
            mode={mode}
            roadmap={roadmap}
            loading={roadmapLoading}
            error={roadmapError}
            selectedNodeId={selectedNodeId}
            focusRequest={focusRequest}
            skillGapResult={mode === "graduate" ? skillGapResult : null}
            onSelectNode={handleSelectNode}
            onInspectMomentum={handleInspectMomentum}
            onRetry={handleRetryRoadmap}
          />

          {selectedRoadmapNode && (
            <NodeInspectorDrawer
              key={selectedRoadmapNode.node_id}
              selectedRoadmapNode={selectedRoadmapNode}
              detail={activeDetail}
              detailLoading={detailLoadingId === selectedRoadmapNode.node_id}
              detailError={
                detailErrorsById[selectedRoadmapNode.node_id] ?? null
              }
              forecast={activeForecast}
              forecastLoading={
                forecastLoadingId === selectedRoadmapNode.node_id
              }
              forecastError={
                forecastErrorsById[selectedRoadmapNode.node_id] ?? null
              }
              isModalOpen={modalNodeId !== null || advisorOpen || compareOpen}
              activeTab={drawerTab}
              onTabChange={setDrawerTab}
              canCompare={canCompareSelectedNode}
              onOpenCompare={() => setCompareOpen(true)}
              onClose={() => {
                setSelectedNodeId(null);
                setCompareOpen(false);
                setRoiResultHasMock(false);
              }}
              onRetryDetail={() =>
                loadNodeDetail(selectedRoadmapNode.node_id, true)
              }
              onRetryForecast={() =>
                loadNodeForecast(selectedRoadmapNode.node_id, true)
              }
              onInspectMomentum={handleInspectMomentum}
              onSelectNode={handleSelectNode}
              onRoiResultMockChange={setRoiResultHasMock}
            />
          )}
        </div>
        </div>
      </main>

      {/* Glass-Box Score Breakdown Modal */}
      <ScoreBreakdownModal
        isOpen={modalNodeId !== null}
        nodeTitle={modalRoadmapNode?.title ?? modalNodeId ?? "Market Momentum"}
        nodeId={modalNodeId}
        detail={modalDetail}
        loading={modalNodeId !== null && detailLoadingId === modalNodeId}
        error={modalNodeId ? (detailErrorsById[modalNodeId] ?? null) : null}
        onClose={() => setModalNodeId(null)}
        onRetry={() => {
          if (modalNodeId) {
            loadNodeDetail(modalNodeId, true);
          }
        }}
        onSelectPivotNode={handleSelectNode}
      />

      {/* Interactive Skill-Gap Simulator Modal */}
      {skillGapOpen && (
        <SkillGapSimulatorModal
          isOpen={skillGapOpen}
          roles={graduateRoles}
          skills={graduateSkills}
          initialBackground={skillGapBackground}
          initialTargetRoleId={resolvedTargetRoleId}
          initialKnownSkillIds={skillGapKnownSkillIds}
          submitting={skillGapSubmitting}
          error={skillGapError}
          onClose={() => setSkillGapOpen(false)}
          onSubmit={handleRunSkillGap}
        />
      )}
      {/* Citation-Locked AI Career Advisor Drawer */}
      {advisorOpen && (
        <AdvisorDrawer
          activeMode={mode}
          selectedNode={selectedRoadmapNode}
          onClose={handleCloseAdvisor}
          onJumpToNode={handleJumpToCitationNode}
          onAdvisorMockChange={setAdvisorResultHasMock}
        />
      )}

      {/* Side-by-Side Comparison Modal */}
      {compareOpen && selectedRoadmapNode && roadmap && (
        <CompareModal
          key={`${mode}:${selectedRoadmapNode.node_id}`}
          isOpen={compareOpen}
          mode={mode}
          primaryNode={selectedRoadmapNode}
          allNodes={roadmap.nodes}
          allEdges={roadmap.edges}
          comparableNodes={comparableNodes}
          nodeDetailsById={nodeDetailsById}
          forecastsById={forecastsById}
          detailErrorsById={detailErrorsById}
          forecastErrorsById={forecastErrorsById}
          onEnsureNodeData={handleEnsureNodeData}
          onCompareMockChange={setCompareResultHasMock}
          onClose={() => setCompareOpen(false)}
        />
      )}
    </div>
  );
}
