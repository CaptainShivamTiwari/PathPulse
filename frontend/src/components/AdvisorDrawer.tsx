"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Clock,
  Copy,
  Database,
  ExternalLink,
  Loader2,
  MapPin,
  SearchX,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  appendAdvisorThreadTurn,
  clearAdvisorThreadStorage,
  createAdvisorTurnId,
  hasMockInAdvisorThread,
  loadAdvisorThread,
  saveAdvisorThread,
} from "@/lib/advisorThread";
import type { AdvisorThreadTurn } from "@/lib/advisorThread";
import { ApiClientError, queryAdvisor } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/bookmarks";
import type {
  AdvisorCitationItem,
  AudienceMode,
  RoadmapNodeItem,
} from "@/types/api";

export interface AdvisorDrawerProps {
  activeMode: AudienceMode;
  selectedNode: RoadmapNodeItem | null;
  onClose: () => void;
  onJumpToNode: (nodeId: string) => Promise<string | null>;
  onAdvisorMockChange: (hasMock: boolean) => void;
}

interface StarterPrompt {
  id: string;
  label: string;
  question: string;
  modes: readonly AudienceMode[];
}

const STARTER_PROMPTS: readonly StarterPrompt[] = [
  {
    id: "data-analyst-overview",
    label: "Data Analyst skills & salary",
    question:
      "What are the core skills and entry-level salary range for a Data Analyst in India?",
    modes: ["graduate", "student"],
  },
  {
    id: "green-tier-pivots",
    label: "Best High-Growth roles to pivot",
    question:
      "Which High-Growth STEM and tech roles have strong hiring momentum to pivot toward?",
    modes: ["graduate", "student"],
  },
  {
    id: "btech-vs-bsc-roi",
    label: "B.Tech vs B.Sc Data Science ROI",
    question:
      "Compare B.Tech / B.E. and B.Sc Data Science tuition, duration, and ROI in India.",
    modes: ["student", "graduate"],
  },
  {
    id: "jee-vs-cuet",
    label: "JEE Main vs CUET UG routes",
    question:
      "What are the differences between JEE Main and CUET UG admission routes after Class 12 PCM?",
    modes: ["student", "graduate"],
  },
];

const SUGGESTED_FALLBACK_PROMPTS: readonly string[] = [
  "What are the core skills and entry-level salary range for a Data Analyst in India?",
  "What are the differences between JEE Main and CUET UG admission routes after Class 12 PCM?",
  "Which High-Growth STEM and tech roles have strong hiring momentum to pivot toward?",
];

interface LastSubmittedQuery {
  question: string;
  nodeId: string | null;
  nodeTitle: string | null;
}

interface AdvisorErrorState {
  message: string;
  isRateLimited: boolean;
  isServiceUnavailable: boolean;
}

function formatTurnTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  if (safe < 60) {
    return `${safe}s`;
  }
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

function getLatestCollectedDate(
  citations: readonly AdvisorCitationItem[]
): string | null {
  let latest: string | null = null;
  for (const citation of citations) {
    if (citation.collected_at && (!latest || citation.collected_at > latest)) {
      latest = citation.collected_at;
    }
  }
  return latest;
}

interface IndexedCitation {
  index: number;
  citation: AdvisorCitationItem;
}

const CITATION_BRACKET_RE =
  /\[([A-Za-z0-9_.:-]+(?:\s*,\s*[A-Za-z0-9_.:-]+)*)\]/g;
const RAW_CHUNK_ID_RE = /^chunk_[A-Za-z0-9_.:-]+$/;

function buildCitationIndexMap(
  citations: readonly AdvisorCitationItem[]
): Map<string, IndexedCitation> {
  const map = new Map<string, IndexedCitation>();
  citations.forEach((citation, idx) => {
    if (!map.has(citation.chunk_id)) {
      map.set(citation.chunk_id, { index: idx + 1, citation });
    }
  });
  return map;
}

function normalizeProsePunctuation(text: string): string {
  return text.replace(/[ \t]+([.,;:!?])/g, "$1");
}

type CitationNormalizedPart =
  | { kind: "text"; value: string }
  | { kind: "citation"; entry: IndexedCitation };

/**
 * Shared citation-normalization helper used by both JSX rendering and plain-text copy.
 * Handles `[chunk_a]`, `[chunk_a][chunk_b]`, `[chunk_a, chunk_b]`, and strips unmatched `chunk_*` tokens.
 */
function normalizeCitationParts(
  text: string,
  citationMap: ReadonlyMap<string, IndexedCitation>
): CitationNormalizedPart[] {
  const parts: CitationNormalizedPart[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  CITATION_BRACKET_RE.lastIndex = 0;

  while ((match = CITATION_BRACKET_RE.exec(text)) !== null) {
    const rawGroup = match[1];
    const tokens = rawGroup
      .split(",")
      .map((token) => token.trim())
      .filter(Boolean);

    const hasCitationOrChunk = tokens.some(
      (token) => citationMap.has(token) || RAW_CHUNK_ID_RE.test(token)
    );
    if (!hasCitationOrChunk) {
      continue;
    }

    const before = text.slice(lastIndex, match.index);
    if (before) {
      const cleanedBefore = normalizeProsePunctuation(
        before.replace(/[ \t]+$/, "")
      );
      if (cleanedBefore) {
        parts.push({ kind: "text", value: cleanedBefore });
      }
    }

    for (const token of tokens) {
      const found = citationMap.get(token);
      if (found) {
        parts.push({ kind: "citation", entry: found });
      }
    }

    lastIndex = CITATION_BRACKET_RE.lastIndex;
  }

  const remainder = text.slice(lastIndex);
  if (remainder) {
    const cleanedRemainder =
      lastIndex > 0
        ? normalizeProsePunctuation(remainder.replace(/^[ \t]+([.,;:!?])/, "$1"))
        : normalizeProsePunctuation(remainder);
    if (cleanedRemainder) {
      parts.push({ kind: "text", value: cleanedRemainder });
    }
  }

  return parts;
}

function formatAnswerForCopy(
  answer: string,
  citations: readonly AdvisorCitationItem[]
): string {
  const citationMap = buildCitationIndexMap(citations);
  const segments = parseAnswerSegments(answer);

  const normalizePlainSegment = (raw: string): string => {
    const strippedBold = raw.replace(/\*\*([^*\n]+?)\*\*/g, "$1");
    const parts = normalizeCitationParts(strippedBold, citationMap);
    const joined = parts
      .map((part) =>
        part.kind === "text" ? part.value : ` [${part.entry.index}]`
      )
      .join("");
    return normalizeProsePunctuation(joined.replace(/[ \t]{2,}/g, " ")).trim();
  };

  const bodyBlocks =
    segments.length > 0
      ? segments.map((segment) =>
          segment.kind === "list"
            ? segment.items
                .map((item) => `- ${normalizePlainSegment(item)}`)
                .join("\n")
            : normalizePlainSegment(segment.text)
        )
      : [normalizePlainSegment(answer)];

  const cleanBody = bodyBlocks.filter(Boolean).join("\n\n");
  if (citations.length === 0) {
    return cleanBody;
  }

  const sourceLines = citations.map((citation, idx) => {
    const label = `[${idx + 1}] ${citation.title}`;
    return isSafeHttpUrl(citation.source_url)
      ? `${label} — ${citation.source_url}`
      : label;
  });

  return `${cleanBody}\n\nSources:\n${sourceLines.join("\n")}`;
}

function renderCitationSuperscript(
  entry: IndexedCitation,
  key: string,
  onFocusCitation: (chunkId: string) => void
): ReactNode {
  return (
    <sup key={key} className="ml-0.5 inline-flex align-super">
      <button
        type="button"
        data-testid={`advisor-inline-citation-${entry.index}`}
        title={`Jump to source ${entry.index}: ${entry.citation.title}`}
        aria-label={`Source ${entry.index}: ${entry.citation.title}`}
        onClick={() => onFocusCitation(entry.citation.chunk_id)}
        className="inline-flex min-h-[18px] min-w-[20px] cursor-pointer items-center justify-center rounded border border-sky-200 bg-sky-50 px-1 text-[10px] font-bold leading-none text-sky-900 transition hover:border-sky-400 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-slate-900"
      >
        [{entry.index}]
      </button>
    </sup>
  );
}

function renderTextWithCitations(
  text: string,
  citationMap: ReadonlyMap<string, IndexedCitation>,
  onFocusCitation: (chunkId: string) => void,
  keyPrefix: string
): ReactNode[] {
  const parts = normalizeCitationParts(text, citationMap);
  return parts.map((part, idx) =>
    part.kind === "text"
      ? part.value
      : renderCitationSuperscript(
          part.entry,
          `${keyPrefix}-cit-${idx}-${part.entry.index}`,
          onFocusCitation
        )
  );
}

function renderInlineMarkdown(
  text: string,
  citationMap: ReadonlyMap<string, IndexedCitation>,
  onFocusCitation: (chunkId: string) => void,
  keyPrefix: string
): ReactNode[] {
  const cleaned = normalizeProsePunctuation(
    text.replace(/(\])\s+([.,;:!?])/g, "$1$2")
  );
  const boldParts = cleaned.split(/(\*\*[^*\n]+?\*\*)/g);
  const output: ReactNode[] = [];

  boldParts.forEach((part, partIndex) => {
    if (!part) {
      return;
    }
    const boldMatch = /^\*\*([^*\n]+?)\*\*$/.exec(part);
    if (boldMatch) {
      output.push(
        <strong
          key={`${keyPrefix}-bold-${partIndex}`}
          className="font-semibold text-[#0F172A]"
        >
          {renderTextWithCitations(
            boldMatch[1],
            citationMap,
            onFocusCitation,
            `${keyPrefix}-b${partIndex}`
          )}
        </strong>
      );
    } else {
      output.push(
        ...renderTextWithCitations(
          part,
          citationMap,
          onFocusCitation,
          `${keyPrefix}-t${partIndex}`
        )
      );
    }
  });

  return output;
}

type AnswerSegment =
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: string[] };

function parseAnswerSegments(answer: string): AnswerSegment[] {
  const normalized = answer.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const segments: AnswerSegment[] = [];
  let paragraphLines: string[] = [];
  let listItems: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length > 0) {
      const joined = normalizeProsePunctuation(
        paragraphLines.join(" ").replace(/\s{2,}/g, " ").trim()
      );
      if (joined) {
        segments.push({ kind: "paragraph", text: joined });
      }
      paragraphLines = [];
    }
  };

  const flushList = () => {
    if (listItems.length > 0) {
      segments.push({ kind: "list", items: listItems });
      listItems = [];
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    const bulletMatch = /^[-*]\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      flushParagraph();
      listItems.push(bulletMatch[1].trim());
    } else {
      flushList();
      paragraphLines.push(trimmed);
    }
  }

  flushParagraph();
  flushList();
  return segments;
}

function renderFormattedAnswer(
  answer: string,
  citationMap: ReadonlyMap<string, IndexedCitation>,
  onFocusCitation: (chunkId: string) => void
): ReactNode {
  const segments = parseAnswerSegments(answer);

  if (segments.length === 0) {
    return (
      <p className="whitespace-normal text-sm leading-relaxed text-slate-700">
        {answer}
      </p>
    );
  }

  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-slate-800">
      {segments.map((segment, segIndex) => {
        if (segment.kind === "list") {
          return (
            <ul
              key={`seg-${segIndex}`}
              className="list-disc space-y-1.5 pl-5 text-slate-800"
            >
              {segment.items.map((item, itemIndex) => (
                <li
                  key={`seg-${segIndex}-item-${itemIndex}`}
                  className="whitespace-normal"
                >
                  {renderInlineMarkdown(
                    item,
                    citationMap,
                    onFocusCitation,
                    `seg-${segIndex}-item-${itemIndex}`
                  )}
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={`seg-${segIndex}`} className="whitespace-normal">
            {renderInlineMarkdown(
              segment.text,
              citationMap,
              onFocusCitation,
              `seg-${segIndex}`
            )}
          </p>
        );
      })}
    </div>
  );
}

export function AdvisorDrawer({
  activeMode,
  selectedNode,
  onClose,
  onJumpToNode,
  onAdvisorMockChange,
}: AdvisorDrawerProps) {
  const [question, setQuestion] = useState<string>("");
  const [useNodeContext, setUseNodeContext] = useState<boolean>(
    selectedNode !== null
  );
  const [turns, setTurns] = useState<AdvisorThreadTurn[]>([]);
  const [threadHydrated, setThreadHydrated] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [lastQuery, setLastQuery] = useState<LastSubmittedQuery | null>(null);
  const [errorState, setErrorState] = useState<AdvisorErrorState | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);
  const [jumpingKey, setJumpingKey] = useState<string | null>(null);
  const [jumpError, setJumpError] = useState<string | null>(null);
  const [highlightedCitation, setHighlightedCitation] = useState<{
    turnId: string;
    chunkId: string;
    nonce: number;
  } | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<{
    turnId: string;
    status: "copied" | "failed";
  } | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const citationCardRefs = useRef<Map<string, HTMLLIElement>>(new Map());
  const copyResetTimerRef = useRef<number | null>(null);
  const endOfThreadRef = useRef<HTMLDivElement | null>(null);
  const prevTurnCountRef = useRef<number>(0);
  const prevLoadingRef = useRef<boolean>(false);
  const turnsRef = useRef<AdvisorThreadTurn[]>([]);

  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  // Hydration-safe sessionStorage thread restore (no SSR mismatch)
  useEffect(() => {
    const stored = loadAdvisorThread();
    const frameId = window.requestAnimationFrame(() => {
      setTurns(stored);
      prevTurnCountRef.current = stored.length;
      setThreadHydrated(true);
      onAdvisorMockChange(hasMockInAdvisorThread(stored));
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [onAdvisorMockChange]);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
        copyResetTimerRef.current = null;
      }
    };
  }, []);

  const handleCopyAnswer = useCallback(async (turn: AdvisorThreadTurn) => {
    if (turn.response.refused) {
      return;
    }
    const text = formatAnswerForCopy(
      turn.response.answer,
      turn.response.citations
    );
    const copied = await copyTextToClipboard(text);
    if (copyResetTimerRef.current !== null) {
      window.clearTimeout(copyResetTimerRef.current);
      copyResetTimerRef.current = null;
    }
    setCopyFeedback({
      turnId: turn.id,
      status: copied ? "copied" : "failed",
    });
    copyResetTimerRef.current = window.setTimeout(() => {
      setCopyFeedback(null);
      copyResetTimerRef.current = null;
    }, 2200);
  }, []);

  const handleFocusCitation = useCallback((turnId: string, chunkId: string) => {
    setHighlightedCitation((prev) => ({
      turnId,
      chunkId,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  useEffect(() => {
    if (!highlightedCitation) {
      return;
    }
    const refKey = `${highlightedCitation.turnId}:${highlightedCitation.chunkId}`;
    const card = citationCardRefs.current.get(refKey);
    if (card) {
      card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    const timerId = window.setTimeout(() => {
      setHighlightedCitation((current) =>
        current && current.nonce === highlightedCitation.nonce ? null : current
      );
    }, 2400);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [highlightedCitation]);

  // Auto-scroll to newest turn when a turn is appended or a query starts loading
  useEffect(() => {
    const turnAdded = turns.length > prevTurnCountRef.current;
    const startedLoading = loading && !prevLoadingRef.current;
    prevTurnCountRef.current = turns.length;
    prevLoadingRef.current = loading;

    if (threadHydrated && (turnAdded || startedLoading)) {
      endOfThreadRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "end",
      });
    }
  }, [loading, threadHydrated, turns.length]);

  const orderedPrompts = useMemo(() => {
    const primary = STARTER_PROMPTS.filter(
      (prompt) => prompt.modes[0] === activeMode
    );
    const secondary = STARTER_PROMPTS.filter(
      (prompt) => prompt.modes[0] !== activeMode
    );
    return [...primary, ...secondary];
  }, [activeMode]);

  // Focus trap, Escape dismissal, and focus restoration
  useEffect(() => {
    const previousFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    inputRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }

      if (event.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) {
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (!dialogRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
          return;
        }

        if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      activeAbortRef.current?.abort();
      previousFocused?.focus();
    };
  }, [onClose]);

  // Countdown tick for HTTP 429 Retry-After cooldown
  useEffect(() => {
    if (cooldownSeconds <= 0) {
      return;
    }

    const timerId = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => {
      window.clearInterval(timerId);
    };
  }, [cooldownSeconds]);

  const executeQuery = useCallback(
    (
      rawQuestion: string,
      targetNodeId: string | null,
      targetNodeTitle: string | null = null
    ) => {
      const trimmed = rawQuestion.trim();
      if (!trimmed || cooldownSeconds > 0) {
        return;
      }

      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;

      setLoading(true);
      setErrorState(null);
      setJumpError(null);
      setLastQuery({
        question: trimmed,
        nodeId: targetNodeId,
        nodeTitle: targetNodeTitle,
      });

      void queryAdvisor(
        {
          question: trimmed,
          node_id: targetNodeId,
        },
        controller.signal
      )
        .then((payload) => {
          if (controller.signal.aborted) {
            return;
          }
          const newTurn: AdvisorThreadTurn = {
            id: createAdvisorTurnId(),
            question: trimmed,
            nodeId: targetNodeId,
            nodeTitle: targetNodeTitle,
            createdAt: new Date().toISOString(),
            response: payload,
          };
          const nextTurns = appendAdvisorThreadTurn(turnsRef.current, newTurn);
          // Always keep the turn in React state even if sessionStorage throws (quota / private mode).
          turnsRef.current = nextTurns;
          setTurns(nextTurns);
          saveAdvisorThread(nextTurns);
          setLoading(false);
          onAdvisorMockChange(hasMockInAdvisorThread(nextTurns));
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) {
            return;
          }
          if (error instanceof Error && error.name === "AbortError") {
            return;
          }

          setLoading(false);
          if (error instanceof ApiClientError) {
            if (error.status === 429) {
              if (error.retryAfterSeconds && error.retryAfterSeconds > 0) {
                setCooldownSeconds(error.retryAfterSeconds);
              }
              setErrorState({
                message: error.message,
                isRateLimited: true,
                isServiceUnavailable: false,
              });
              return;
            }
            if (error.status === 503) {
              setErrorState({
                message: error.message,
                isRateLimited: false,
                isServiceUnavailable: true,
              });
              return;
            }
            setErrorState({
              message: error.message,
              isRateLimited: false,
              isServiceUnavailable: false,
            });
            return;
          }

          setErrorState({
            message:
              "Unable to reach the AI Advisor right now. Please try again in a moment.",
            isRateLimited: false,
            isServiceUnavailable: true,
          });
        });
    },
    [cooldownSeconds, onAdvisorMockChange]
  );

  const handleClearThread = useCallback(() => {
    activeAbortRef.current?.abort();
    if (copyResetTimerRef.current !== null) {
      window.clearTimeout(copyResetTimerRef.current);
      copyResetTimerRef.current = null;
    }
    turnsRef.current = [];
    setTurns([]);
    clearAdvisorThreadStorage();
    setLoading(false);
    setLastQuery(null);
    setErrorState(null);
    setJumpError(null);
    setHighlightedCitation(null);
    setCopyFeedback(null);
    onAdvisorMockChange(false);
    inputRef.current?.focus();
  }, [onAdvisorMockChange]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const scopedNodeId =
      selectedNode && useNodeContext ? selectedNode.node_id : null;
    const scopedNodeTitle =
      selectedNode && useNodeContext ? selectedNode.title : null;
    executeQuery(question, scopedNodeId, scopedNodeTitle);
  };

  // Guardrail: general starter prompt chips ALWAYS send node_id: null
  const handleStarterPromptClick = (promptQuestion: string) => {
    setQuestion(promptQuestion);
    executeQuery(promptQuestion, null, null);
  };

  const handleRetry = () => {
    if (!lastQuery) {
      return;
    }
    executeQuery(lastQuery.question, lastQuery.nodeId, lastQuery.nodeTitle);
  };

  const handleJumpCitation = (turnId: string, nodeId: string) => {
    const key = `${turnId}:${nodeId}`;
    setJumpingKey(key);
    setJumpError(null);
    void onJumpToNode(nodeId)
      .then((errorMessage) => {
        setJumpingKey((current) => (current === key ? null : current));
        if (errorMessage) {
          setJumpError(errorMessage);
        }
      })
      .catch(() => {
        setJumpingKey((current) => (current === key ? null : current));
        setJumpError(
          `Could not open roadmap node "${nodeId}". Please try again.`
        );
      });
  };

  const isRateLimitedActive = cooldownSeconds > 0;
  const canSubmit =
    question.trim().length > 0 && !loading && !isRateLimitedActive;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center lg:items-stretch lg:justify-end"
      data-testid="ai-advisor-overlay"
    >
      {/* Backdrop */}
      <div
        aria-hidden="true"
        data-testid="advisor-backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
      />

      {/* Slide-over panel (desktop) / bottom sheet (mobile/tablet) */}
      <div
        ref={dialogRef}
        id="ai-advisor-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-advisor-title"
        data-testid="ai-advisor-drawer"
        className="relative z-10 flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl lg:h-full lg:max-h-full lg:max-w-[460px] lg:rounded-none lg:border-y-0 lg:border-r-0 lg:border-l"
      >
        {/* Mobile drag handle */}
        <div
          aria-hidden="true"
          className="mx-auto mt-2.5 h-1.5 w-12 rounded-full bg-slate-300 lg:hidden"
        />

        {/* Header */}
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F172A] text-sky-300">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </span>
              <h2
                id="ai-advisor-title"
                className="text-base font-bold text-[#0F172A]"
              >
                AI Career Advisor
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Citation-locked answers grounded only in verified PathPulse
              records. No guessing on unverified fees or cutoffs.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Career Advisor"
            data-testid="advisor-close-button"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Optional Active Node Context Toggle */}
          {selectedNode && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <MapPin
                    className="h-3.5 w-3.5 shrink-0 text-slate-600"
                    aria-hidden="true"
                  />
                  <span className="truncate font-semibold text-slate-900">
                    Ask about {selectedNode.title}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={useNodeContext}
                  data-testid="advisor-node-context-toggle"
                  onClick={() => setUseNodeContext((prev) => !prev)}
                  className={`inline-flex min-h-[44px] min-w-[68px] shrink-0 cursor-pointer items-center justify-center rounded-lg border px-2.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    useNodeContext
                      ? "border-[#0F172A] bg-[#0F172A] text-white"
                      : "border-slate-300 bg-white text-slate-700 hover:border-slate-500"
                  }`}
                >
                  {useNodeContext ? "On" : "Off"}
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                {useNodeContext
                  ? `Custom questions are scoped to ${selectedNode.title}. Starter chips always search all verified records.`
                  : "Searching across all verified PathPulse records."}
              </p>
            </div>
          )}

          {/* Starter Prompt Chips */}
          <section aria-label="Suggested starter questions">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Try a verified question
            </h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {orderedPrompts.map((prompt) => (
                <button
                  key={prompt.id}
                  type="button"
                  disabled={loading || isRateLimitedActive}
                  data-testid={`advisor-starter-${prompt.id}`}
                  onClick={() => handleStarterPromptClick(prompt.question)}
                  className="inline-flex min-h-[44px] cursor-pointer items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs font-semibold text-slate-800 transition hover:border-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {prompt.label}
                </button>
              ))}
            </div>
          </section>

          {/* Persistent Thread Header Bar */}
          {turns.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
              <span
                data-testid="advisor-thread-count"
                className="text-[11px] font-semibold text-slate-600"
              >
                Session thread ({turns.length}{" "}
                {turns.length === 1 ? "turn" : "turns"})
              </span>
              <button
                type="button"
                data-testid="advisor-clear-thread-button"
                onClick={handleClearThread}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-red-300 hover:bg-red-50 hover:text-red-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Clear Thread</span>
              </button>
            </div>
          )}

          {/* Cross-mode Jump Failure Notice */}
          {jumpError && (
            <div
              role="alert"
              data-testid="advisor-jump-error"
              className="flex items-start justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
            >
              <span>{jumpError}</span>
              <button
                type="button"
                onClick={() => setJumpError(null)}
                aria-label="Dismiss node jump notice"
                className="inline-flex min-h-[44px] min-w-[44px] -my-2 -mr-2 shrink-0 cursor-pointer items-center justify-center rounded-lg text-amber-800 hover:bg-amber-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Chronological Multi-Turn Thread */}
          {turns.length > 0 && (
            <div
              data-testid="advisor-thread-list"
              aria-label="Advisor conversation thread"
              className="space-y-4"
            >
              {turns.map((turn) => {
                const turnResponse = turn.response;
                const turnCitationMap = buildCitationIndexMap(
                  turnResponse.citations
                );
                const turnLatestCollectedAt = getLatestCollectedDate(
                  turnResponse.citations
                );
                const turnCopyStatus =
                  copyFeedback?.turnId === turn.id
                    ? copyFeedback.status
                    : "idle";
                const turnTime = formatTurnTime(turn.createdAt);

                return (
                  <article
                    key={turn.id}
                    data-testid="advisor-thread-turn"
                    data-turn-id={turn.id}
                    className="space-y-2.5"
                  >
                    {/* User Question Bubble */}
                    <div className="flex flex-col items-end">
                      <div className="max-w-[92%] rounded-2xl rounded-tr-sm bg-[#0F172A] px-3.5 py-2.5 text-xs leading-relaxed text-white shadow-xs">
                        <p className="whitespace-pre-wrap break-words font-medium">
                          {turn.question}
                        </p>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center justify-end gap-1.5 text-[10px] text-slate-500">
                        {turn.nodeId && (
                          <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-semibold text-slate-700">
                            <MapPin className="h-2.5 w-2.5" aria-hidden="true" />
                            <span>{turn.nodeTitle ?? turn.nodeId}</span>
                          </span>
                        )}
                        {turnTime && (
                          <span className="font-mono">{turnTime}</span>
                        )}
                      </div>
                    </div>

                    {/* Refused Response ("Verified source not found") */}
                    {turnResponse.refused ? (
                      <section
                        data-testid="advisor-refused-card"
                        aria-label="Verified source not found"
                        className="rounded-2xl border border-slate-300 bg-slate-50 p-4"
                      >
                        <div className="flex items-start gap-2.5">
                          <SearchX
                            className="mt-0.5 h-5 w-5 shrink-0 text-slate-600"
                            aria-hidden="true"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-bold text-[#0F172A]">
                                Verified source not found
                              </h3>
                              {turnResponse.cached && (
                                <span className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                                  Cached
                                </span>
                              )}
                            </div>
                            <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                              {turnResponse.answer}
                            </p>
                            <p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                              Try one of these verified topics
                            </p>
                            <div className="mt-2 flex flex-col gap-1.5">
                              {SUGGESTED_FALLBACK_PROMPTS.map((suggestion) => (
                                <button
                                  key={suggestion}
                                  type="button"
                                  disabled={loading || isRateLimitedActive}
                                  onClick={() =>
                                    handleStarterPromptClick(suggestion)
                                  }
                                  className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs font-medium text-slate-800 transition hover:border-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <span>{suggestion}</span>
                                  <ArrowUpRight
                                    className="h-3.5 w-3.5 shrink-0 text-slate-500"
                                    aria-hidden="true"
                                  />
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </section>
                    ) : (
                      /* Grounded Answer + Scoped Citation Cards */
                      <section
                        data-testid="advisor-answer-card"
                        aria-label="Verified advisor answer"
                        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                      >
                        {/* Status & Freshness Row */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              data-testid="advisor-cache-badge"
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                turnResponse.cached
                                  ? "border-slate-300 bg-slate-100 text-slate-700"
                                  : "border-emerald-200 bg-emerald-50 text-emerald-800"
                              }`}
                            >
                              <Database className="h-3 w-3" aria-hidden="true" />
                              <span>
                                {turnResponse.cached ? "Cached" : "Fresh"}
                              </span>
                            </span>
                            {turnResponse.has_mock_data && (
                              <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                                Demo citation
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {turnLatestCollectedAt && (
                              <span className="font-mono text-[11px] text-slate-500">
                                Verified: {turnLatestCollectedAt}
                              </span>
                            )}
                            <button
                              type="button"
                              data-testid="advisor-copy-answer-button"
                              onClick={() => {
                                void handleCopyAnswer(turn);
                              }}
                              aria-label="Copy answer and numbered source links"
                              className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                                turnCopyStatus === "copied"
                                  ? "border-[#059669] bg-[#ECFDF5] text-[#065F46]"
                                  : turnCopyStatus === "failed"
                                    ? "border-red-300 bg-red-50 text-red-900"
                                    : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-400 hover:bg-white hover:text-slate-900"
                              }`}
                            >
                              {turnCopyStatus === "copied" ? (
                                <>
                                  <Check
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {turnCopyStatus === "failed"
                                      ? "Copy failed"
                                      : "Copy"}
                                  </span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Formatted Answer Body */}
                        <div data-testid="advisor-answer-prose">
                          {renderFormattedAnswer(
                            turnResponse.answer,
                            turnCitationMap,
                            (chunkId) => handleFocusCitation(turn.id, chunkId)
                          )}
                        </div>

                        {/* Clickable Citations (scoped per turn via turnId:chunkId) */}
                        {turnResponse.citations.length > 0 && (
                          <div
                            className="border-t border-slate-100 pt-3"
                            data-testid="advisor-citations"
                          >
                            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                              Verified Sources ({turnResponse.citations.length})
                            </h3>
                            <ul className="mt-2 space-y-2">
                              {turnResponse.citations.map((citation, index) => {
                                const hasSafeUrl = isSafeHttpUrl(
                                  citation.source_url
                                );
                                const citationNodeId = citation.node_id;
                                const refKey = `${turn.id}:${citation.chunk_id}`;
                                const jumpKey = citationNodeId
                                  ? `${turn.id}:${citationNodeId}`
                                  : null;
                                const isJumping =
                                  jumpKey !== null && jumpingKey === jumpKey;
                                const isHighlighted =
                                  highlightedCitation?.turnId === turn.id &&
                                  highlightedCitation.chunkId ===
                                    citation.chunk_id;
                                const displayIndex = index + 1;

                                return (
                                  <li
                                    key={refKey}
                                    ref={(el) => {
                                      if (el) {
                                        citationCardRefs.current.set(refKey, el);
                                      } else {
                                        citationCardRefs.current.delete(refKey);
                                      }
                                    }}
                                    data-testid={`advisor-citation-${citation.chunk_id}`}
                                    data-highlighted={
                                      isHighlighted ? "true" : undefined
                                    }
                                    className={`rounded-xl border p-3 transition ${
                                      isHighlighted
                                        ? "border-sky-500 bg-sky-50 ring-2 ring-sky-200"
                                        : "border-slate-200 bg-slate-50"
                                    }`}
                                  >
                                    <div className="flex items-start gap-2">
                                      <span className="inline-flex h-5 min-w-[24px] shrink-0 items-center justify-center rounded border border-sky-200 bg-white px-1 text-[11px] font-bold text-sky-900">
                                        [{displayIndex}]
                                      </span>
                                      <div className="min-w-0 flex-1">
                                        <span className="block text-xs font-bold leading-snug text-[#0F172A]">
                                          {citation.title}
                                        </span>
                                        <span className="mt-0.5 block text-[11px] text-slate-500">
                                          Verified: {citation.collected_at}
                                        </span>
                                      </div>
                                    </div>

                                    <div className="mt-2 flex flex-wrap items-center gap-2">
                                      {citationNodeId !== null && (
                                        <button
                                          type="button"
                                          disabled={isJumping}
                                          data-testid={`advisor-jump-${citationNodeId}`}
                                          onClick={() =>
                                            handleJumpCitation(
                                              turn.id,
                                              citationNodeId
                                            )
                                          }
                                          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-900 bg-white px-3 text-xs font-semibold text-[#0F172A] transition hover:bg-slate-900 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-wait disabled:opacity-60"
                                        >
                                          {isJumping ? (
                                            <Loader2
                                              className="h-3.5 w-3.5 animate-spin"
                                              aria-hidden="true"
                                            />
                                          ) : (
                                            <MapPin
                                              className="h-3.5 w-3.5"
                                              aria-hidden="true"
                                            />
                                          )}
                                          <span>View node</span>
                                        </button>
                                      )}

                                      {hasSafeUrl ? (
                                        <a
                                          href={citation.source_url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-sky-900 transition hover:border-sky-400 hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                                        >
                                          <span>Source</span>
                                          <ExternalLink
                                            className="h-3.5 w-3.5"
                                            aria-hidden="true"
                                          />
                                        </a>
                                      ) : (
                                        <span className="inline-flex min-h-[44px] items-center px-2 text-xs text-slate-500">
                                          Source URL unavailable
                                        </span>
                                      )}
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}
                      </section>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {/* Screen-reader clipboard status announcement */}
          <span className="sr-only" role="status" aria-live="polite">
            {copyFeedback?.status === "copied"
              ? "Answer and sources copied to clipboard."
              : copyFeedback?.status === "failed"
                ? "Could not copy answer to clipboard."
                : ""}
          </span>

          {/* Loading State */}
          {loading && (
            <div
              role="status"
              aria-live="polite"
              data-testid="advisor-loading"
              className="flex items-center gap-3 rounded-2xl border border-sky-200 bg-sky-50/70 px-4 py-4 text-sm text-sky-950"
            >
              <Loader2
                className="h-5 w-5 shrink-0 animate-spin text-sky-700"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">
                  Searching verified PathPulse sources...
                </p>
                {lastQuery && (
                  <p className="mt-0.5 text-xs text-sky-800">
                    {lastQuery.nodeId
                      ? `Checking verified chunks for ${lastQuery.nodeTitle ?? selectedNode?.title ?? lastQuery.nodeId}.`
                      : "Checking verified chunks across all modes."}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Error / Rate-Limit State */}
          {!loading && errorState && (
            <div
              role="alert"
              data-testid={
                errorState.isRateLimited
                  ? "advisor-rate-limit-alert"
                  : "advisor-error-alert"
              }
              className={`rounded-2xl border p-4 text-sm ${
                errorState.isRateLimited
                  ? "border-amber-300 bg-amber-50 text-amber-950"
                  : "border-red-200 bg-red-50 text-red-950"
              }`}
            >
              <div className="flex items-start gap-2.5">
                {errorState.isRateLimited ? (
                  <Clock
                    className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertCircle
                    className="mt-0.5 h-5 w-5 shrink-0 text-red-700"
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {errorState.isRateLimited
                      ? "Rate limit reached"
                      : errorState.isServiceUnavailable
                        ? "Advisor temporarily unavailable"
                        : "Unable to complete your question"}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed">
                    {errorState.message}
                  </p>
                  {errorState.isRateLimited && cooldownSeconds > 0 && (
                    <p
                      data-testid="advisor-retry-countdown"
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-amber-900"
                    >
                      Retry available in {formatCountdown(cooldownSeconds)}
                    </p>
                  )}
                  {!errorState.isRateLimited && lastQuery && (
                    <button
                      type="button"
                      data-testid="advisor-retry-button"
                      onClick={handleRetry}
                      className="mt-3 inline-flex min-h-[44px] cursor-pointer items-center rounded-xl bg-[#0F172A] px-3.5 text-xs font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                    >
                      Try again
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          <div ref={endOfThreadRef} aria-hidden="true" />
        </div>

        {/* Sticky Question Composer */}
        <form
          onSubmit={handleSubmit}
          className="border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-5"
        >
          <label htmlFor="advisor-question-input" className="sr-only">
            Ask the PathPulse AI Career Advisor
          </label>
          <div className="flex flex-col gap-2">
            <textarea
              ref={inputRef}
              id="advisor-question-input"
              data-testid="advisor-question-input"
              rows={2}
              maxLength={1000}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  if (canSubmit) {
                    const scopedNodeId =
                      selectedNode && useNodeContext
                        ? selectedNode.node_id
                        : null;
                    const scopedNodeTitle =
                      selectedNode && useNodeContext
                        ? selectedNode.title
                        : null;
                    executeQuery(question, scopedNodeId, scopedNodeTitle);
                  }
                }
              }}
              placeholder="Ask about verified salaries, skills, exams, or ROI..."
              className="w-full resize-none rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-slate-600">
                {question.length}/1000 • Press Esc to close
              </span>
              <button
                type="submit"
                disabled={!canSubmit}
                data-testid="advisor-submit-button"
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-[#0F172A] px-4 text-xs font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isRateLimitedActive
                    ? `Wait ${formatCountdown(cooldownSeconds)}`
                    : "Ask Advisor"}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
