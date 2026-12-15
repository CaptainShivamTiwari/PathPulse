"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import {
  Compass,
  GitBranch,
  GraduationCap,
  Search,
  Sparkles,
  Target,
  X,
} from "lucide-react";
import { BackendStatus } from "@/components/BackendStatus";
import { DemoDataBanner } from "@/components/DemoDataBanner";
import { NodeInspectorDrawer } from "@/components/NodeInspectorDrawer";
import { RoadmapCanvas } from "@/components/RoadmapCanvas";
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
  RoadmapResponse,
  SkillGapSimulateRequest,
  SkillGapSimulateResponse,
} from "@/types/api";

interface ModeDescriptor {
  label: string;
  shortLabel: string;
  headline: string;
  description: string;
}

const MODE_CONTENT: Record<AudienceMode, ModeDescriptor> = {
  student: {
    label: "Student Pathways",
    shortLabel: "Student",
    headline: "Class 10/12 PCM -> Exams -> Degrees -> Specializations",
    description:
      "Explore verified Indian STEM degree routes (B.Tech/B.E., B.Sc CS/DS, BCA, Polytechnic), entrance exams (JEE, GATE, CUET, State CETs), fee tiers, and ROI payback timelines.",
  },
  graduate: {
    label: "Graduate Job Roles",
    shortLabel: "Graduate",
    headline: "Role Trees -> Core Skills -> Tools -> Portfolio Projects",
    description:
      "Inspect STEM & Tech roles with deterministic Market Momentum tiers, Ridge 3-year demand forecasts, Skill-Gap bridge overlays, and starter portfolio projects.",
  },
};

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
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [advisorOpen, setAdvisorOpen] = useState<boolean>(false);

  const [roadmap, setRoadmap] = useState<RoadmapResponse | null>(null);
  const [roadmapLoading, setRoadmapLoading] = useState<boolean>(true);
  const [roadmapError, setRoadmapError] = useState<string | null>(null);
  const [roadmapReloadNonce, setRoadmapReloadNonce] = useState<number>(0);
  const [healthRefreshSignal, setHealthRefreshSignal] = useState<number>(0);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [modalNodeId, setModalNodeId] = useState<string | null>(null);
  const [roiResultHasMock, setRoiResultHasMock] = useState<boolean>(false);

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

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const advisorTriggerRef = useRef<HTMLButtonElement | null>(null);
  const studentTabRef = useRef<HTMLButtonElement | null>(null);
  const graduateTabRef = useRef<HTMLButtonElement | null>(null);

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

  const handleModeChange = useCallback((nextMode: AudienceMode) => {
    setMode(nextMode);
    setSelectedNodeId(null);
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
      setRoiResultHasMock(false);
      loadNodeDetail(nodeId);
      loadNodeForecast(nodeId);
    },
    [loadNodeDetail, loadNodeForecast]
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

  useEffect(() => {
    const handleGlobalKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (
        event.key === "Escape" &&
        advisorOpen &&
        !modalNodeId &&
        !selectedNodeId &&
        !skillGapOpen
      ) {
        event.preventDefault();
        setAdvisorOpen(false);
        advisorTriggerRef.current?.focus();
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [advisorOpen, modalNodeId, selectedNodeId, skillGapOpen]);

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

    const anyMock =
      roadmapHasMock ||
      activeDetailHasMock ||
      activeForecastHasMock ||
      modalDetailHasMock ||
      roiResultHasMock ||
      skillGapHasMock;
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
  ]);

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

          {/* Search Bar & AI Advisor Placeholder + Live Backend Status */}
          <div className="flex w-full flex-wrap items-center justify-between gap-2 lg:w-auto lg:justify-end">
            <div className="relative flex-1 sm:w-64 lg:flex-initial">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setSearchQuery("");
                    searchInputRef.current?.blur();
                  }
                }}
                aria-label="Global search across courses, exams, roles, and skills"
                placeholder="Search paths, exams, roles..."
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pl-9 pr-16 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-500">
                Ctrl+K
              </kbd>
            </div>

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
              aria-expanded={advisorOpen}
              aria-controls="ai-advisor-placeholder"
              onClick={() => setAdvisorOpen((prev) => !prev)}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-slate-900 bg-[#0F172A] px-3.5 text-sm font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <Sparkles className="h-4 w-4 text-sky-300" aria-hidden="true" />
              <span>AI Advisor</span>
            </button>

            <BackendStatus refreshSignal={healthRefreshSignal} />
          </div>
        </div>

        {/* Search Input Placeholder Feedback */}
        {searchQuery.trim().length > 0 && (
          <div className="border-t border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-700 sm:px-6">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-2">
              <span>
                Search query{" "}
                <strong className="font-semibold">
                  &ldquo;{searchQuery}&rdquo;
                </strong>{" "}
                — Global fuzzy search (<code>GET /api/v1/search</code>) will
                connect in Phase 3 (T-17).
              </span>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="font-semibold text-slate-900 underline underline-offset-2"
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Demo Data Guardrail Banner (`docs/rules.md` Rule 1.2) */}
      <DemoDataBanner
        visible={hasMockData}
        provisionalFields={provisionalFields}
      />

      {/* AI Advisor Placeholder Banner */}
      {advisorOpen && (
        <section
          id="ai-advisor-placeholder"
          aria-label="AI Advisor placeholder"
          className="border-b border-sky-200 bg-sky-50 px-4 py-3 text-sm text-slate-800 sm:px-6"
        >
          <div className="mx-auto flex max-w-7xl items-start justify-between gap-4">
            <div className="flex items-start gap-2.5">
              <Sparkles
                className="mt-0.5 h-4 w-4 shrink-0 text-sky-700"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold text-slate-900">
                  AI Career Advisor Drawer Placeholder (Phase 2 — T-14)
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Citation-locked RAG Q&amp;A backed by PostgreSQL +{" "}
                  <code>pgvector</code> will open here with strict record
                  citations and refusal rules. Press{" "}
                  <kbd className="rounded border border-sky-300 bg-white px-1 font-mono text-[11px]">
                    Escape
                  </kbd>{" "}
                  to dismiss.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setAdvisorOpen(false);
                advisorTriggerRef.current?.focus();
              }}
              aria-label="Close AI Advisor placeholder"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-600 hover:bg-sky-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {/* Main Interactive Workspace */}
      <main
        id="workspace-panel"
        role="tabpanel"
        aria-labelledby={mode === "student" ? "tab-student" : "tab-graduate"}
        className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6"
      >
        {/* Active Mode Header Strip */}
        <section className="rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
                <Compass className="h-3.5 w-3.5 text-slate-700" aria-hidden="true" />
                <span>Active Workspace: {activeContent.label}</span>
              </div>
              <h1 className="mt-2 text-xl font-bold tracking-tight text-[#0F172A] sm:text-2xl">
                {activeContent.label}
              </h1>
              <p className="mt-1 font-mono text-xs font-medium text-slate-500">
                {activeContent.headline}
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                {activeContent.description}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
              Click any node to inspect summary • Click a{" "}
              <strong className="text-slate-900">Market Momentum Badge</strong>{" "}
              for glass-box math
            </div>
          </div>
        </section>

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
              isModalOpen={modalNodeId !== null}
              onClose={() => {
                setSelectedNodeId(null);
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
    </div>
  );
}
