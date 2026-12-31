"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BookOpenCheck,
  Briefcase,
  Calculator,
  Check,
  GitBranch,
  GraduationCap,
  HelpCircle,
  Link2,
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
import { PrintCareerPlan } from "@/components/PrintCareerPlan";
import type { PrintScope, RoiPrintSnapshot } from "@/components/PrintCareerPlan";
import { RoadmapCanvas } from "@/components/RoadmapCanvas";
import type { CanvasFocusRequest } from "@/components/RoadmapCanvas";
import { SavedBookmarksPopover } from "@/components/SavedBookmarksPopover";
import { ScoreBreakdownModal } from "@/components/ScoreBreakdownModal";
import { SkillGapSimulatorModal } from "@/components/SkillGapSimulatorModal";
import { SkillGapSummaryBar } from "@/components/SkillGapSummaryBar";
import {
  ApiClientError,
  COLD_START_RETRY_DELAY_MS,
  COLD_START_WINDOW_MS,
  fetchNodeDetail,
  fetchNodeForecast,
  fetchRoadmap,
  isBrowserOffline,
  isColdStartRetryableError,
  simulateSkillGap,
} from "@/lib/api";
import {
  copyTextToClipboard,
  createBookmarkFromNode,
  loadBookmarks,
  MAX_BOOKMARKS,
  refreshBookmarksFromNodes,
  saveBookmarks,
} from "@/lib/bookmarks";
import type { SavedBookmark } from "@/lib/bookmarks";
import {
  buildComparisonPairKey,
  createSavedComparisonFromNodes,
  loadSavedComparisons,
  MAX_SAVED_COMPARISONS,
  refreshSavedComparisonsFromNodes,
  saveSavedComparisons,
} from "@/lib/savedComparisons";
import type { SavedComparisonPair } from "@/lib/savedComparisons";
import {
  buildStudyPlan,
  loadStudyProgressKeys,
  resetRoleStudyProgress,
  saveStudyProgressKeys,
  toggleStudyProgressKey,
} from "@/lib/studyPlan";
import {
  buildRoadmapUrlSearch,
  buildShareableUrl,
  normalizeSkillIdList,
  parseRoadmapUrlParams,
} from "@/lib/urlState";
import type { TierFilterValue } from "@/lib/urlState";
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
const WAKING_BANNER_DELAY_MS = 4_000;

interface PrintJobState {
  scope: PrintScope;
  nonce: number;
  ready: boolean;
  generatedAt: string;
}

interface ToastState {
  message: string;
  tone: "success" | "error";
}

function formatPrintTimestamp(date: Date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const timerId = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timerId);
      resolve(false);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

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
  const [tierFilter, setTierFilter] = useState<TierFilterValue>("all");
  const [urlHydrated, setUrlHydrated] = useState<boolean>(false);
  const [advisorOpen, setAdvisorOpen] = useState<boolean>(false);
  const [savedOpen, setSavedOpen] = useState<boolean>(false);
  const [scoreInfoOpen, setScoreInfoOpen] = useState<boolean>(false);
  const [onboardingVisible, setOnboardingVisible] = useState<boolean>(false);
  const [bookmarks, setBookmarks] = useState<SavedBookmark[]>([]);
  const [savedComparisons, setSavedComparisons] = useState<
    SavedComparisonPair[]
  >([]);
  const [studyProgressKeys, setStudyProgressKeys] = useState<string[]>([]);
  const [focusStudyPlanNonce, setFocusStudyPlanNonce] = useState<number>(0);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [printJob, setPrintJob] = useState<PrintJobState | null>(null);
  const [roiSnapshotsById, setRoiSnapshotsById] = useState<
    Record<string, RoiPrintSnapshot>
  >({});

  const [roadmap, setRoadmap] = useState<RoadmapResponse | null>(null);
  const [roadmapLoading, setRoadmapLoading] = useState<boolean>(true);
  const [roadmapWaking, setRoadmapWaking] = useState<boolean>(false);
  const [roadmapWakeStartedAt, setRoadmapWakeStartedAt] = useState<
    number | null
  >(null);
  const [roadmapError, setRoadmapError] = useState<string | null>(null);
  const [roadmapReloadNonce, setRoadmapReloadNonce] = useState<number>(0);
  const [healthRefreshSignal, setHealthRefreshSignal] = useState<number>(0);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("overview");
  const [compareOpen, setCompareOpen] = useState<boolean>(false);
  const [compareInitialSecondaryId, setCompareInitialSecondaryId] = useState<
    string | null
  >(null);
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
  const pendingComparePairRef = useRef<SavedComparisonPair | null>(null);
  const pendingUrlNodeRef = useRef<string | null>(null);
  const pendingUrlSkillsRef = useRef<string[] | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastPrintedNonceRef = useRef<number>(0);

  const showToast = useCallback(
    (message: string, tone: ToastState["tone"] = "success") => {
      setToast({ message, tone });
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, 2400);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Hydration-safe onboarding, bookmarks, saved comparisons, study progress, and URL state initialization
  useEffect(() => {
    const parsedUrl = parseRoadmapUrlParams(window.location.search);
    const storedBookmarks = loadBookmarks();
    const storedComparisons = loadSavedComparisons();
    const storedStudyKeys = loadStudyProgressKeys();
    let showOnboarding = false;
    try {
      showOnboarding =
        window.localStorage.getItem(ONBOARDING_STORAGE_KEY) !== "1";
    } catch {
      // Ignore storage access errors in restricted browsing contexts.
    }

    const frameId = window.requestAnimationFrame(() => {
      if (showOnboarding) {
        setOnboardingVisible(true);
      }
      setBookmarks(storedBookmarks);
      setSavedComparisons(storedComparisons);
      setStudyProgressKeys(storedStudyKeys);
      pendingUrlNodeRef.current = parsedUrl.nodeId;
      if (parsedUrl.skills.length > 0) {
        pendingUrlSkillsRef.current = parsedUrl.skills;
        setSkillGapKnownSkillIds(parsedUrl.skills);
      }
      if (parsedUrl.tier) {
        setTierFilter(parsedUrl.tier);
      }
      if (parsedUrl.mode && parsedUrl.mode !== "graduate") {
        setMode(parsedUrl.mode);
      }
      setUrlHydrated(true);
    });

    return () => window.cancelAnimationFrame(frameId);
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
    if (!urlHydrated) {
      return;
    }

    const controller = new AbortController();
    const startedAt = Date.now();
    let enteredWaking = false;

    const wakingNoticeTimer = window.setTimeout(() => {
      if (!controller.signal.aborted && !enteredWaking && !isBrowserOffline()) {
        enteredWaking = true;
        setRoadmapWaking(true);
        setRoadmapWakeStartedAt(startedAt);
      }
    }, WAKING_BANNER_DELAY_MS);

    const runRoadmapLoad = async () => {
      try {
        while (!controller.signal.aborted) {
          try {
            const payload = await fetchRoadmap(mode, controller.signal);
            if (controller.signal.aborted) {
              return;
            }
            window.clearTimeout(wakingNoticeTimer);
            setRoadmap(payload);
            setRoadmapError(null);
            setRoadmapLoading(false);
            setRoadmapWaking(false);
            setRoadmapWakeStartedAt(null);
            setHealthRefreshSignal((n) => n + 1);

            // Refresh saved bookmark labels/tiers/scores when live graph loads.
            setBookmarks((prev) => {
              const refreshed = refreshBookmarksFromNodes(prev, payload.nodes);
              if (refreshed.changed) {
                saveBookmarks(refreshed.bookmarks);
                return refreshed.bookmarks;
              }
              return prev;
            });

            // Refresh saved comparison titles when live graph loads.
            setSavedComparisons((prev) => {
              const refreshed = refreshSavedComparisonsFromNodes(
                prev,
                payload.nodes
              );
              if (refreshed.changed) {
                saveSavedComparisons(refreshed.pairs);
                return refreshed.pairs;
              }
              return prev;
            });

            // Only validate/prune URL skills when graduate graph is loaded.
            if (payload.mode === "graduate" && pendingUrlSkillsRef.current) {
              const validSkillIds = new Set(
                payload.nodes
                  .filter(
                    (node) =>
                      node.node_type === "skill" || node.node_type === "tool"
                  )
                  .map((node) => node.node_id)
              );
              const validatedSkills = normalizeSkillIdList(
                pendingUrlSkillsRef.current.filter((id) =>
                  validSkillIds.has(id)
                )
              );
              pendingUrlSkillsRef.current = null;
              setSkillGapKnownSkillIds(validatedSkills);
            }

            // Validate pending URL node against loaded graph before selecting.
            const pendingUrlNodeId = pendingUrlNodeRef.current;
            if (pendingUrlNodeId !== null) {
              pendingUrlNodeRef.current = null;
              if (
                payload.nodes.some((node) => node.node_id === pendingUrlNodeId)
              ) {
                setSelectedNodeId(pendingUrlNodeId);
                setDrawerTab("overview");
                setRoiResultHasMock(false);
                setFocusRequest((prev) => ({
                  nodeId: pendingUrlNodeId,
                  nonce: (prev?.nonce ?? 0) + 1,
                }));
                loadNodeDetailRef.current(pendingUrlNodeId);
                loadNodeForecastRef.current(pendingUrlNodeId);
              }
              return;
            }

            const pendingPair = pendingComparePairRef.current;
            if (pendingPair && pendingPair.mode === payload.mode) {
              pendingComparePairRef.current = null;
              const hasNodeA = payload.nodes.some(
                (node) => node.node_id === pendingPair.node_a_id
              );
              const hasNodeB = payload.nodes.some(
                (node) => node.node_id === pendingPair.node_b_id
              );
              if (hasNodeA && hasNodeB) {
                setSelectedNodeId(pendingPair.node_a_id);
                setDrawerTab("overview");
                setCompareInitialSecondaryId(pendingPair.node_b_id);
                setCompareOpen(true);
                setRoiResultHasMock(false);
                setFocusRequest((prev) => ({
                  nodeId: pendingPair.node_a_id,
                  nonce: (prev?.nonce ?? 0) + 1,
                }));
                loadNodeDetailRef.current(pendingPair.node_a_id);
                loadNodeForecastRef.current(pendingPair.node_a_id);
                loadNodeDetailRef.current(pendingPair.node_b_id);
                loadNodeForecastRef.current(pendingPair.node_b_id);
              } else {
                const missingLabel = !hasNodeA
                  ? pendingPair.node_a_title
                  : pendingPair.node_b_title;
                showToast(
                  `Cannot reopen comparison: "${missingLabel}" is not available in the loaded roadmap.`,
                  "error"
                );
              }
              return;
            }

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
            return;
          } catch (error: unknown) {
            if (controller.signal.aborted) {
              return;
            }
            const elapsedMs = Date.now() - startedAt;
            const canRetry =
              isColdStartRetryableError(error) &&
              elapsedMs < COLD_START_WINDOW_MS;

            if (!canRetry) {
              window.clearTimeout(wakingNoticeTimer);
              setRoadmap(null);
              setRoadmapWaking(false);
              setRoadmapWakeStartedAt(null);
              setRoadmapError(formatApiErrorMessage(error));
              setRoadmapLoading(false);
              return;
            }

            if (!enteredWaking) {
              enteredWaking = true;
              setRoadmapWaking(true);
              setRoadmapWakeStartedAt(startedAt);
            }

            const remainingMs = Math.max(0, COLD_START_WINDOW_MS - elapsedMs);
            const delayMs = Math.min(COLD_START_RETRY_DELAY_MS, remainingMs);
            if (delayMs <= 0) {
              window.clearTimeout(wakingNoticeTimer);
              setRoadmap(null);
              setRoadmapWaking(false);
              setRoadmapWakeStartedAt(null);
              setRoadmapError(formatApiErrorMessage(error));
              setRoadmapLoading(false);
              return;
            }

            const continued = await sleepWithAbort(delayMs, controller.signal);
            if (!continued) {
              return;
            }
          }
        }
      } finally {
        window.clearTimeout(wakingNoticeTimer);
      }
    };

    void runRoadmapLoad();

    return () => {
      window.clearTimeout(wakingNoticeTimer);
      controller.abort();
    };
  }, [mode, roadmapReloadNonce, showToast, urlHydrated]);

  // Sync shareable URL state via replaceState without polluting browser Back history
  useEffect(() => {
    if (!urlHydrated || roadmapLoading) {
      return;
    }
    if (pendingUrlNodeRef.current !== null) {
      return;
    }
    if (mode === "graduate" && pendingUrlSkillsRef.current !== null) {
      return;
    }
    const nextSearch = buildRoadmapUrlSearch({
      mode,
      nodeId: selectedNodeId,
      tier: tierFilter,
      skills: skillGapKnownSkillIds,
    });
    if (nextSearch !== window.location.search) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${nextSearch}${window.location.hash}`
      );
    }
  }, [
    mode,
    roadmapLoading,
    selectedNodeId,
    skillGapKnownSkillIds,
    tierFilter,
    urlHydrated,
  ]);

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
    pendingComparePairRef.current = null;
    pendingUrlNodeRef.current = null;
    setMode(nextMode);
    setTierFilter("all");
    setSelectedNodeId(null);
    setDrawerTab("overview");
    setCompareOpen(false);
    setCompareInitialSecondaryId(null);
    setCompareResultHasMock(false);
    setFocusRequest(null);
    setModalNodeId(null);
    setRoiResultHasMock(false);
    setSkillGapOpen(false);
    setSkillGapResult(null);
    setSkillGapError(null);
    setRoadmapLoading(true);
    setRoadmapWaking(false);
    setRoadmapWakeStartedAt(null);
    setRoadmapError(null);
  }, []);

  const handleRetryRoadmap = useCallback(() => {
    setRoadmapLoading(true);
    setRoadmapWaking(false);
    setRoadmapWakeStartedAt(null);
    setRoadmapError(null);
    setRoadmapReloadNonce((n) => n + 1);
  }, []);

  const handleCopyShareLink = useCallback(async () => {
    const shareUrl = buildShareableUrl(window.location.href, {
      mode,
      nodeId: selectedNodeId,
      tier: tierFilter,
      skills: skillGapKnownSkillIds,
    });
    const copied = await copyTextToClipboard(shareUrl);
    if (copied) {
      showToast("Share link copied!", "success");
    } else {
      showToast("Could not copy share link — please copy URL manually.", "error");
    }
  }, [mode, selectedNodeId, showToast, skillGapKnownSkillIds, tierFilter]);

  const handleRoiSnapshotChange = useCallback((snapshot: RoiPrintSnapshot) => {
    setRoiSnapshotsById((prev) => ({
      ...prev,
      [snapshot.nodeId]: snapshot,
    }));
  }, []);

  const handleToggleBookmarkForNode = useCallback(
    (node: RoadmapNodeItem) => {
      const exists = bookmarks.some((item) => item.node_id === node.node_id);
      if (exists) {
        const next = bookmarks.filter((item) => item.node_id !== node.node_id);
        setBookmarks(next);
        saveBookmarks(next);
        showToast(`Removed ${node.title} from saved`, "success");
        return;
      }
      if (bookmarks.length >= MAX_BOOKMARKS) {
        showToast(`Saved list limit reached (${MAX_BOOKMARKS} max).`, "error");
        return;
      }
      const next = [createBookmarkFromNode(node), ...bookmarks];
      setBookmarks(next);
      saveBookmarks(next);
      showToast(`Saved ${node.title} to bookmarks`, "success");
    },
    [bookmarks, showToast]
  );

  const handleRemoveBookmark = useCallback(
    (nodeId: string) => {
      setBookmarks((prev) => {
        const next = prev.filter((item) => item.node_id !== nodeId);
        saveBookmarks(next);
        return next;
      });
      showToast("Removed from saved bookmarks", "success");
    },
    [showToast]
  );

  const handleClearAllBookmarks = useCallback(() => {
    setBookmarks([]);
    saveBookmarks([]);
    showToast("Cleared saved bookmarks", "success");
  }, [showToast]);

  const handleTogglePinComparison = useCallback(
    (nodeA: RoadmapNodeItem, nodeB: RoadmapNodeItem) => {
      const pairKey = buildComparisonPairKey(nodeA.node_id, nodeB.node_id);
      const exists = savedComparisons.some((item) => item.pair_key === pairKey);
      if (exists) {
        const next = savedComparisons.filter(
          (item) => item.pair_key !== pairKey
        );
        setSavedComparisons(next);
        saveSavedComparisons(next);
        showToast("Removed pinned comparison", "success");
        return;
      }
      if (savedComparisons.length >= MAX_SAVED_COMPARISONS) {
        showToast(
          `Saved comparisons limit reached (${MAX_SAVED_COMPARISONS} max).`,
          "error"
        );
        return;
      }
      const next = [
        createSavedComparisonFromNodes(nodeA, nodeB),
        ...savedComparisons,
      ];
      setSavedComparisons(next);
      saveSavedComparisons(next);
      showToast(`Pinned ${nodeA.title} vs ${nodeB.title}`, "success");
    },
    [savedComparisons, showToast]
  );

  const handleRemoveSavedComparison = useCallback(
    (pairKey: string) => {
      setSavedComparisons((prev) => {
        const next = prev.filter((item) => item.pair_key !== pairKey);
        saveSavedComparisons(next);
        return next;
      });
      showToast("Removed saved comparison", "success");
    },
    [showToast]
  );

  const handleOpenSavedComparison = useCallback(
    (pair: SavedComparisonPair) => {
      setSavedOpen(false);
      pendingStarterGoalRef.current = null;
      pendingUrlNodeRef.current = null;

      if (pair.mode === mode && roadmap && roadmap.mode === mode) {
        const hasNodeA = roadmap.nodes.some(
          (node) => node.node_id === pair.node_a_id
        );
        const hasNodeB = roadmap.nodes.some(
          (node) => node.node_id === pair.node_b_id
        );
        if (!hasNodeA || !hasNodeB) {
          const missingLabel = !hasNodeA ? pair.node_a_title : pair.node_b_title;
          showToast(
            `Cannot reopen comparison: "${missingLabel}" is not available in the loaded roadmap.`,
            "error"
          );
          return;
        }
        setSelectedNodeId(pair.node_a_id);
        setDrawerTab("overview");
        setCompareInitialSecondaryId(pair.node_b_id);
        setCompareOpen(true);
        setRoiResultHasMock(false);
        setFocusRequest((prev) => ({
          nodeId: pair.node_a_id,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
        loadNodeDetail(pair.node_a_id);
        loadNodeForecast(pair.node_a_id);
        loadNodeDetail(pair.node_b_id);
        loadNodeForecast(pair.node_b_id);
        return;
      }

      pendingComparePairRef.current = pair;
      setMode(pair.mode);
      setTierFilter("all");
      setSelectedNodeId(null);
      setDrawerTab("overview");
      setCompareOpen(false);
      setCompareInitialSecondaryId(null);
      setCompareResultHasMock(false);
      setModalNodeId(null);
      setRoiResultHasMock(false);
      setSkillGapOpen(false);
      setSkillGapResult(null);
      setSkillGapError(null);
      setRoadmapLoading(true);
      setRoadmapWaking(false);
      setRoadmapWakeStartedAt(null);
      setRoadmapError(null);
    },
    [loadNodeDetail, loadNodeForecast, mode, roadmap, showToast]
  );

  const handleToggleStudyStep = useCallback((progressKey: string) => {
    setStudyProgressKeys((prev) => {
      const next = toggleStudyProgressKey(prev, progressKey);
      saveStudyProgressKeys(next);
      return next;
    });
  }, []);

  const handleResetStudyPlan = useCallback(() => {
    if (!selectedNodeId) {
      return;
    }
    setStudyProgressKeys((prev) => {
      const next = resetRoleStudyProgress(prev, selectedNodeId);
      saveStudyProgressKeys(next);
      return next;
    });
    showToast("Action plan progress reset for this role", "success");
  }, [selectedNodeId, showToast]);

  const handleViewSkillGapActionPlan = useCallback(() => {
    if (!skillGapResult) {
      return;
    }
    const targetId = skillGapResult.target_role_id;
    setSelectedNodeId(targetId);
    setDrawerTab("overview");
    setCompareOpen(false);
    setCompareInitialSecondaryId(null);
    setRoiResultHasMock(false);
    setFocusRequest((prev) => ({
      nodeId: targetId,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
    setFocusStudyPlanNonce((n) => n + 1);
    loadNodeDetail(targetId);
    loadNodeForecast(targetId);
  }, [loadNodeDetail, loadNodeForecast, skillGapResult]);

  const handleRequestPrintNode = useCallback(
    (nodeId: string) => {
      const nonce = Date.now();
      const generatedAt = formatPrintTimestamp();
      setPrintJob({ scope: "node", nonce, ready: false, generatedAt });

      const tasks: Promise<void>[] = [];
      if (!nodeDetailsById[nodeId]) {
        tasks.push(
          fetchNodeDetail(nodeId)
            .then((detail) => {
              setNodeDetailsById((prev) => ({ ...prev, [nodeId]: detail }));
            })
            .catch(() => {
              // Fall back gracefully to loaded roadmap node metadata.
            })
        );
      }
      if (!Object.prototype.hasOwnProperty.call(forecastsById, nodeId)) {
        tasks.push(
          fetchNodeForecast(nodeId)
            .then((forecast) => {
              setForecastsById((prev) => ({ ...prev, [nodeId]: forecast }));
            })
            .catch(() => {
              // Forecast table omitted cleanly if unavailable.
            })
        );
      }

      if (tasks.length === 0) {
        setPrintJob({ scope: "node", nonce, ready: true, generatedAt });
        return;
      }

      void Promise.allSettled(tasks).then(() => {
        setPrintJob((current) =>
          current && current.nonce === nonce
            ? { ...current, ready: true }
            : current
        );
      });
    },
    [forecastsById, nodeDetailsById]
  );

  const handleRequestPrintSaved = useCallback(() => {
    setSavedOpen(false);
    const nonce = Date.now();
    const generatedAt = formatPrintTimestamp();
    setPrintJob({ scope: "saved", nonce, ready: false, generatedAt });

    const tasks: Promise<void>[] = [];
    for (const bookmark of bookmarks) {
      if (!nodeDetailsById[bookmark.node_id]) {
        tasks.push(
          fetchNodeDetail(bookmark.node_id)
            .then((detail) => {
              setNodeDetailsById((prev) => ({
                ...prev,
                [bookmark.node_id]: detail,
              }));
            })
            .catch(() => {
              // Fall back gracefully to saved bookmark snapshot metadata.
            })
        );
      }
      if (
        !Object.prototype.hasOwnProperty.call(forecastsById, bookmark.node_id)
      ) {
        tasks.push(
          fetchNodeForecast(bookmark.node_id)
            .then((forecast) => {
              setForecastsById((prev) => ({
                ...prev,
                [bookmark.node_id]: forecast,
              }));
            })
            .catch(() => {
              // Omit forecast line cleanly if fetch fails.
            })
        );
      }
    }

    if (tasks.length === 0) {
      setPrintJob({ scope: "saved", nonce, ready: true, generatedAt });
      return;
    }

    void Promise.allSettled(tasks).then(() => {
      setPrintJob((current) =>
        current && current.nonce === nonce
          ? { ...current, ready: true }
          : current
      );
    });
  }, [bookmarks, forecastsById, nodeDetailsById]);

  useEffect(() => {
    const handleAfterPrint = () => {
      setPrintJob(null);
    };
    window.addEventListener("afterprint", handleAfterPrint);
    return () => {
      window.removeEventListener("afterprint", handleAfterPrint);
    };
  }, []);

  useEffect(() => {
    if (!printJob || !printJob.ready) {
      return;
    }
    if (lastPrintedNonceRef.current === printJob.nonce) {
      return;
    }
    lastPrintedNonceRef.current = printJob.nonce;

    let innerFrameId = 0;
    const outerFrameId = window.requestAnimationFrame(() => {
      innerFrameId = window.requestAnimationFrame(() => {
        window.print();
      });
    });

    return () => {
      window.cancelAnimationFrame(outerFrameId);
      if (innerFrameId) {
        window.cancelAnimationFrame(innerFrameId);
      }
    };
  }, [printJob]);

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

  const handleJumpToBookmark = useCallback(
    (bookmark: SavedBookmark) => {
      setSavedOpen(false);
      void handleJumpToCitationNode(bookmark.node_id).then((errorMessage) => {
        if (errorMessage) {
          showToast(errorMessage, "error");
        }
      });
    },
    [handleJumpToCitationNode, showToast]
  );

  const handleCloseAdvisor = useCallback(() => {
    setAdvisorOpen(false);
  }, []);

  const handleCloseSaved = useCallback(() => {
    setSavedOpen(false);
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

  const completedStudyKeysSet = useMemo(
    () => new Set(studyProgressKeys),
    [studyProgressKeys]
  );

  const pinnedComparisonKeysSet = useMemo(
    () => new Set(savedComparisons.map((item) => item.pair_key)),
    [savedComparisons]
  );

  const activeStudyPlan = useMemo(() => {
    if (!selectedRoadmapNode || !roadmap) {
      return null;
    }
    return buildStudyPlan({
      targetNodeId: selectedRoadmapNode.node_id,
      targetNodeTitle: activeDetail?.title ?? selectedRoadmapNode.title,
      allNodes: roadmap.nodes,
      allEdges: roadmap.edges,
      knownSkillIds: mode === "graduate" ? skillGapKnownSkillIds : [],
      starterProjects: activeDetail?.starter_projects ?? [],
    });
  }, [activeDetail, mode, roadmap, selectedRoadmapNode, skillGapKnownSkillIds]);

  const isSelectedNodeBookmarked = useMemo(() => {
    if (!selectedNodeId) {
      return false;
    }
    return bookmarks.some((item) => item.node_id === selectedNodeId);
  }, [bookmarks, selectedNodeId]);

  const activeRoiSnapshot = selectedNodeId
    ? (roiSnapshotsById[selectedNodeId] ?? null)
    : null;

  return (
    <>
      <div
        data-print-hide="true"
        className="min-h-screen bg-[#F8FAFC] text-[#0F172A]"
      >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#0F172A] focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:outline-2 focus:outline-offset-2 focus:outline-sky-400"
      >
        Skip to main content
      </a>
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
              <span className="hidden text-xs font-medium text-slate-600 sm:block">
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
                compareOpen ||
                savedOpen
              }
              onSelectResult={handleSelectSearchResult}
              onSearchMockChange={setSearchResultHasMock}
            />

            <SavedBookmarksPopover
              isOpen={savedOpen}
              bookmarks={bookmarks}
              savedComparisons={savedComparisons}
              onToggleOpen={() => setSavedOpen((prev) => !prev)}
              onClose={handleCloseSaved}
              onJumpToBookmark={handleJumpToBookmark}
              onRemoveBookmark={handleRemoveBookmark}
              onOpenComparison={handleOpenSavedComparison}
              onRemoveComparison={handleRemoveSavedComparison}
              onClearAll={handleClearAllBookmarks}
              onPrintSaved={handleRequestPrintSaved}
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
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl px-3 py-3 focus:outline-none sm:px-6 sm:py-3.5"
      >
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
              <span className="hidden text-xs text-slate-600 lg:inline">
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

              <Link
                href="/methodology"
                data-testid="methodology-toolbar-link"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 transition hover:border-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                <BookOpenCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Methodology</span>
              </Link>

              <button
                type="button"
                data-testid="copy-share-link-button"
                onClick={() => {
                  void handleCopyShareLink();
                }}
                aria-label="Copy shareable link to current view"
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 transition hover:border-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Copy Share Link</span>
              </button>

              <button
                type="button"
                data-testid="score-info-tooltip-button"
                aria-expanded={scoreInfoOpen}
                aria-label="How this score works"
                onClick={() => setScoreInfoOpen((prev) => !prev)}
                className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 transition hover:border-slate-400 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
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
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-sky-800 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 sm:min-h-[36px] sm:min-w-[36px]"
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
            onViewActionPlan={handleViewSkillGapActionPlan}
            onReset={handleResetSkillGap}
          />
        )}

        {/* Side-by-Side React Flow Canvas + Node Intelligence Drawer */}
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
          <RoadmapCanvas
            mode={mode}
            roadmap={roadmap}
            loading={roadmapLoading}
            waking={roadmapWaking}
            wakeStartedAt={roadmapWakeStartedAt}
            error={roadmapError}
            tierFilter={tierFilter}
            onTierFilterChange={setTierFilter}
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
              isModalOpen={
                modalNodeId !== null ||
                advisorOpen ||
                compareOpen ||
                savedOpen ||
                skillGapOpen
              }
              activeTab={drawerTab}
              onTabChange={setDrawerTab}
              canCompare={canCompareSelectedNode}
              onOpenCompare={() => {
                setCompareInitialSecondaryId(null);
                setCompareOpen(true);
              }}
              isBookmarked={isSelectedNodeBookmarked}
              onToggleBookmark={() =>
                handleToggleBookmarkForNode(selectedRoadmapNode)
              }
              onCopyShareLink={() => {
                void handleCopyShareLink();
              }}
              onPrintSummary={() =>
                handleRequestPrintNode(selectedRoadmapNode.node_id)
              }
              onClose={() => {
                setSelectedNodeId(null);
                setCompareOpen(false);
                setCompareInitialSecondaryId(null);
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
              onRoiSnapshotChange={handleRoiSnapshotChange}
              studyPlan={activeStudyPlan}
              completedStudyKeys={completedStudyKeysSet}
              onToggleStudyStep={handleToggleStudyStep}
              onResetStudyPlan={handleResetStudyPlan}
              focusStudyPlanNonce={focusStudyPlanNonce}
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
          key={`${mode}:${selectedRoadmapNode.node_id}:${compareInitialSecondaryId ?? ""}`}
          isOpen={compareOpen}
          mode={mode}
          primaryNode={selectedRoadmapNode}
          initialSecondaryNodeId={compareInitialSecondaryId}
          allNodes={roadmap.nodes}
          allEdges={roadmap.edges}
          comparableNodes={comparableNodes}
          nodeDetailsById={nodeDetailsById}
          forecastsById={forecastsById}
          detailErrorsById={detailErrorsById}
          forecastErrorsById={forecastErrorsById}
          pinnedPairKeys={pinnedComparisonKeysSet}
          onTogglePinComparison={handleTogglePinComparison}
          onEnsureNodeData={handleEnsureNodeData}
          onCompareMockChange={setCompareResultHasMock}
          onClose={() => {
            setCompareOpen(false);
            setCompareInitialSecondaryId(null);
          }}
        />
      )}
      {/* Confirmation Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="app-toast"
          className={`fixed bottom-5 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full border px-4 py-2.5 text-xs font-semibold shadow-lg ${
            toast.tone === "success"
              ? "border-[#059669] bg-[#0F172A] text-white"
              : "border-red-300 bg-red-50 text-red-950"
          }`}
        >
          {toast.tone === "success" && (
            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>

    {/* Print-Only Career Plan (Mounted outside overflow/fixed wrappers) */}
    <PrintCareerPlan
      scope={printJob?.scope ?? (selectedRoadmapNode ? "node" : "saved")}
      generatedAt={printJob?.generatedAt ?? ""}
      selectedNode={selectedRoadmapNode}
      selectedDetail={activeDetail}
      selectedForecast={activeForecast}
      selectedRoiSnapshot={activeRoiSnapshot}
      allNodes={roadmap?.nodes ?? []}
      allEdges={roadmap?.edges ?? []}
      skillGapResult={mode === "graduate" ? skillGapResult : null}
      studyPlan={activeStudyPlan}
      completedStudyKeys={completedStudyKeysSet}
      bookmarks={bookmarks}
      nodeDetailsById={nodeDetailsById}
      forecastsById={forecastsById}
    />
  </>
  );
}
