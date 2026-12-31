"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { Loader2, Search, X } from "lucide-react";
import { MomentumBadge } from "@/components/MomentumBadge";
import { ApiClientError, searchNodes } from "@/lib/api";
import type {
  AudienceMode,
  MomentumTier,
  NodeType,
  SearchResultItem,
} from "@/types/api";

const NODE_TYPE_LABELS: Record<NodeType, string> = {
  stage: "Stage",
  exam: "Exam",
  degree: "Degree",
  specialization: "Specialization",
  role: "Job Role",
  skill: "Skill",
  tool: "Tool",
  project: "Project",
};

const MODE_LABELS: Record<AudienceMode, string> = {
  student: "Student",
  graduate: "Graduate",
};

const MODE_OPTIONS: ReadonlyArray<{
  value: "all" | AudienceMode;
  label: string;
}> = [
  { value: "all", label: "All Modes" },
  { value: "student", label: "Student" },
  { value: "graduate", label: "Graduate" },
];

const TIER_OPTIONS: ReadonlyArray<{
  value: "all" | MomentumTier;
  label: string;
}> = [
  { value: "all", label: "All Tiers" },
  { value: "green", label: "Green" },
  { value: "orange", label: "Orange" },
  { value: "red", label: "Red" },
];

export interface GlobalSearchBarProps {
  activeMode: AudienceMode;
  shortcutsDisabled?: boolean;
  onSelectResult: (item: SearchResultItem) => void;
  onSearchMockChange: (hasMock: boolean) => void;
}

interface SearchFetchState {
  completedKey: string;
  results: SearchResultItem[];
  error: string | null;
}

export function GlobalSearchBar({
  activeMode,
  shortcutsDisabled = false,
  onSelectResult,
  onSearchMockChange,
}: GlobalSearchBarProps) {
  const [query, setQuery] = useState<string>("");
  const [modeFilter, setModeFilter] = useState<"all" | AudienceMode>("all");
  const [tierFilter, setTierFilter] = useState<"all" | MomentumTier>("all");
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [searchState, setSearchState] = useState<SearchFetchState>({
    completedKey: "",
    results: [],
    error: null,
  });
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [retryNonce, setRetryNonce] = useState<number>(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const trimmedQuery = query.trim();
  const showDropdown = isOpen && trimmedQuery.length > 0;
  const activeSearchKey = `${trimmedQuery}\u0000${modeFilter}\u0000${tierFilter}\u0000${retryNonce}`;
  const isSettled =
    trimmedQuery.length > 0 && searchState.completedKey === activeSearchKey;
  const loading = trimmedQuery.length > 0 && !isSettled;
  const results = isSettled ? searchState.results : [];
  const error = isSettled ? searchState.error : null;

  // Global Ctrl+K / Cmd+K shortcut to focus search (disabled while Advisor modal is open)
  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (shortcutsDisabled) {
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        if (query.trim().length > 0) {
          setIsOpen(true);
        }
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [query, shortcutsDisabled]);

  // Outside-click dismissal (never premature onBlur so result/filter clicks register cleanly)
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handlePointerDownOutside = (event: MouseEvent) => {
      const target = event.target;
      if (
        containerRef.current &&
        target instanceof Node &&
        !containerRef.current.contains(target)
      ) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    };

    document.addEventListener("mousedown", handlePointerDownOutside);
    return () => {
      document.removeEventListener("mousedown", handlePointerDownOutside);
    };
  }, [isOpen]);

  // Debounced search request with AbortController cleanup for superseded queries
  useEffect(() => {
    if (trimmedQuery.length === 0) {
      return;
    }

    const controller = new AbortController();
    const requestKey = activeSearchKey;

    const timeoutId = window.setTimeout(() => {
      void searchNodes(
        {
          q: trimmedQuery,
          mode: modeFilter === "all" ? undefined : modeFilter,
          tier: tierFilter === "all" ? undefined : tierFilter,
          limit: 20,
        },
        controller.signal
      )
        .then((payload) => {
          if (controller.signal.aborted) {
            return;
          }
          setSearchState({
            completedKey: requestKey,
            results: payload.results,
            error: null,
          });
          setActiveIndex(payload.results.length > 0 ? 0 : -1);
          onSearchMockChange(payload.has_mock_data);
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) {
            return;
          }
          if (err instanceof Error && err.name === "AbortError") {
            return;
          }
          const message =
            err instanceof ApiClientError
              ? err.message
              : "Unable to complete search request.";
          setSearchState({
            completedKey: requestKey,
            results: [],
            error: message,
          });
          setActiveIndex(-1);
        });
    }, 180);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [
    activeSearchKey,
    trimmedQuery,
    modeFilter,
    tierFilter,
    onSearchMockChange,
  ]);

  const handlePickResult = useCallback(
    (item: SearchResultItem) => {
      setIsOpen(false);
      setActiveIndex(-1);
      onSelectResult(item);
    },
    [onSelectResult]
  );

  const handleClearQuery = useCallback(() => {
    setQuery("");
    setSearchState({ completedKey: "", results: [], error: null });
    setIsOpen(false);
    setActiveIndex(-1);
    onSearchMockChange(false);
    inputRef.current?.focus();
  }, [onSearchMockChange]);

  const handleContainerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && showDropdown) {
      event.preventDefault();
      event.stopPropagation();
      setIsOpen(false);
      setActiveIndex(-1);
      inputRef.current?.focus();
    }
  };

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      return;
    }

    if (event.key === "ArrowDown") {
      if (trimmedQuery.length === 0) {
        return;
      }
      event.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      if (results.length > 0) {
        setActiveIndex((prev) => (prev + 1) % results.length);
      }
      return;
    }

    if (event.key === "ArrowUp") {
      if (!showDropdown || results.length === 0) {
        return;
      }
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
      return;
    }

    if (event.key === "Enter" && showDropdown && results.length > 0) {
      event.preventDefault();
      const target = results[activeIndex >= 0 ? activeIndex : 0];
      if (target) {
        handlePickResult(target);
      }
    }
  };

  const activeDescendantId =
    showDropdown && activeIndex >= 0 && results[activeIndex]
      ? `global-search-option-${results[activeIndex].node_id}`
      : undefined;

  return (
    <div
      ref={containerRef}
      onKeyDown={handleContainerKeyDown}
      className="relative w-full min-w-[240px] max-w-full flex-1 sm:w-72 sm:min-w-[280px] lg:w-80 lg:min-w-[300px] lg:flex-initial"
    >
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
        aria-hidden="true"
      />

      <input
        ref={inputRef}
        type="text"
        role="combobox"
        data-testid="global-search-input"
        value={query}
        onFocus={() => {
          if (trimmedQuery.length > 0) {
            setIsOpen(true);
          }
        }}
        onChange={(event) => {
          const nextValue = event.target.value;
          setQuery(nextValue);
          const hasText = nextValue.trim().length > 0;
          setIsOpen(hasText);
          if (!hasText) {
            setSearchState({ completedKey: "", results: [], error: null });
            setActiveIndex(-1);
            onSearchMockChange(false);
          }
        }}
        onKeyDown={handleInputKeyDown}
        aria-label="Global search across courses, exams, roles, and skills"
        aria-expanded={showDropdown}
        aria-controls="global-search-listbox"
        aria-autocomplete="list"
        aria-activedescendant={activeDescendantId}
        placeholder="Search paths, exams, roles..."
        className={`min-h-[44px] w-full max-w-full text-ellipsis rounded-xl border border-slate-300 bg-white pl-9 text-sm text-slate-900 placeholder:text-slate-500 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15 ${
          query.length > 0 ? "pr-12" : "pr-20"
        }`}
      />

      {query.length > 0 ? (
        <button
          type="button"
          onClick={handleClearQuery}
          aria-label="Clear search"
          data-testid="global-search-clear"
          className="absolute right-0.5 top-1/2 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : (
        <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600">
          Ctrl+K
        </kbd>
      )}

      {showDropdown && (
        <div
          data-testid="global-search-dropdown"
          className="absolute left-0 top-[calc(100%+8px)] z-50 w-full min-w-[300px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:w-[440px]"
        >
          {/* Mode & Momentum Tier Filter Controls */}
          <div className="border-b border-slate-100 bg-slate-50/90 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {MODE_OPTIONS.map((option) => {
                const selected = modeFilter === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    data-testid={`search-filter-mode-${option.value}`}
                    aria-pressed={selected}
                    onClick={() => setModeFilter(option.value)}
                    className={`min-h-[44px] min-w-[44px] cursor-pointer rounded-lg border px-2.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                      selected
                        ? "border-[#0F172A] bg-[#0F172A] text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {TIER_OPTIONS.map((option) => {
                const selected = tierFilter === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    data-testid={`search-filter-tier-${option.value}`}
                    aria-pressed={selected}
                    onClick={() => setTierFilter(option.value)}
                    className={`min-h-[44px] min-w-[44px] cursor-pointer rounded-lg border px-2.5 text-[11px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                      selected
                        ? "border-slate-900 bg-slate-200 text-slate-900"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-400"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search Results Listbox */}
          <div className="max-h-[380px] overflow-y-auto p-2">
            {loading && (
              <div
                data-testid="global-search-loading"
                className="flex items-center gap-2 px-3 py-4 text-xs font-medium text-slate-600"
              >
                <Loader2
                  className="h-4 w-4 animate-spin text-slate-700"
                  aria-hidden="true"
                />
                <span>Searching verified PathPulse nodes...</span>
              </div>
            )}

            {!loading && error && (
              <div
                data-testid="global-search-error"
                className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900"
              >
                <p className="font-semibold">Search unavailable</p>
                <p className="mt-0.5 text-red-800">{error}</p>
                <button
                  type="button"
                  onClick={() => setRetryNonce((n) => n + 1)}
                  className="mt-2 min-h-[44px] min-w-[44px] cursor-pointer rounded-lg bg-[#0F172A] px-3 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Retry
                </button>
              </div>
            )}

            {!loading && !error && results.length === 0 && (
              <p
                data-testid="global-search-empty"
                className="px-3 py-5 text-center text-xs text-slate-600"
              >
                No matching nodes found for{" "}
                <strong className="font-semibold text-slate-900">
                  &ldquo;{trimmedQuery}&rdquo;
                </strong>
                .
              </p>
            )}

            {!loading && !error && results.length > 0 && (
              <ul
                id="global-search-listbox"
                role="listbox"
                aria-label="Search results"
                className="flex flex-col gap-1"
              >
                {results.map((item, index) => {
                  const isHighlighted = index === activeIndex;
                  const crossMode = item.mode !== activeMode;
                  return (
                    <li key={item.node_id} role="presentation">
                      <button
                        type="button"
                        role="option"
                        id={`global-search-option-${item.node_id}`}
                        aria-selected={isHighlighted}
                        data-testid={`search-result-${item.node_id}`}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => handlePickResult(item)}
                        className={`flex min-h-[44px] w-full cursor-pointer flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                          isHighlighted
                            ? "border-[#0F172A] bg-slate-100"
                            : "border-transparent bg-white hover:border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-bold text-[#0F172A]">
                            {item.title}
                          </span>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                              {NODE_TYPE_LABELS[item.node_type]}
                            </span>
                            <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-900">
                              {MODE_LABELS[item.mode]}
                            </span>
                            {crossMode && (
                              <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-900">
                                Switch mode
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {item.tier ? (
                            <MomentumBadge
                              tier={item.tier}
                              score={item.momentum_score ?? undefined}
                            />
                          ) : (
                            <span className="text-[11px] font-medium text-slate-500">
                              Foundation / Skill Node
                            </span>
                          )}

                          <span className="font-mono text-[11px] text-slate-500">
                            Verified: {item.last_verified}
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
