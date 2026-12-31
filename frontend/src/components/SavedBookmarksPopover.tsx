"use client";

import { useEffect, useRef } from "react";
import { ArrowLeftRight, Bookmark, Printer, Trash2, X } from "lucide-react";
import type { SavedBookmark } from "@/lib/bookmarks";
import type { SavedComparisonPair } from "@/lib/savedComparisons";
import type { MomentumTier } from "@/types/api";

export interface SavedBookmarksPopoverProps {
  isOpen: boolean;
  bookmarks: readonly SavedBookmark[];
  savedComparisons?: readonly SavedComparisonPair[];
  onToggleOpen: () => void;
  onClose: () => void;
  onJumpToBookmark: (bookmark: SavedBookmark) => void;
  onRemoveBookmark: (nodeId: string) => void;
  onOpenComparison?: (pair: SavedComparisonPair) => void;
  onRemoveComparison?: (pairKey: string) => void;
  onClearAll: () => void;
  onPrintSaved: () => void;
}

const TIER_DOT_CLASS: Record<MomentumTier, string> = {
  green: "border-[#059669] bg-[#ECFDF5] text-[#065F46]",
  orange: "border-[#D97706] bg-[#FFFBEB] text-[#92400E]",
  red: "border-[#DC2626] bg-[#FEF2F2] text-[#991B1B]",
};

const TIER_SHORT_LABEL: Record<MomentumTier, string> = {
  green: "High Growth",
  orange: "Skill-Dep.",
  red: "Pivot",
};

export function SavedBookmarksPopover({
  isOpen,
  bookmarks,
  savedComparisons = [],
  onToggleOpen,
  onClose,
  onJumpToBookmark,
  onRemoveBookmark,
  onOpenComparison,
  onRemoveComparison,
  onClearAll,
  onPrintSaved,
}: SavedBookmarksPopoverProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef<boolean>(false);
  const totalSavedCount = bookmarks.length + savedComparisons.length;
  const triggerAriaLabel = `Saved items: ${bookmarks.length} ${bookmarks.length === 1 ? "bookmark" : "bookmarks"} and ${savedComparisons.length} ${savedComparisons.length === 1 ? "comparison" : "comparisons"}`;

  useEffect(() => {
    if (!isOpen) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        triggerRef.current?.focus();
      }
      return;
    }
    wasOpenRef.current = true;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [isOpen, onClose]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        data-testid="saved-bookmarks-button"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-controls="saved-bookmarks-popover"
        aria-label={triggerAriaLabel}
        onClick={onToggleOpen}
        className="relative inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 text-sm font-semibold text-slate-900 transition hover:border-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 xl:px-3"
      >
        <Bookmark
          className={`h-4 w-4 shrink-0 ${totalSavedCount > 0 ? "fill-sky-600 text-sky-700" : "text-slate-600"}`}
          aria-hidden="true"
        />
        <span className="hidden xl:inline">Saved</span>
        {totalSavedCount > 0 && (
          <span
            data-testid="saved-bookmarks-count"
            className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#0F172A] px-1.5 font-mono text-[11px] font-bold leading-none text-white"
          >
            {totalSavedCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          id="saved-bookmarks-popover"
          role="dialog"
          aria-modal="false"
          aria-label="Saved career bookmarks and comparisons"
          data-testid="saved-bookmarks-popover"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(340px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[#0F172A]">
                Saved Plans ({bookmarks.length})
              </h2>
              <p className="text-[11px] text-slate-500">
                Stored locally in this browser.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close saved bookmarks"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-200 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="max-h-[70vh] overflow-y-auto">
            {bookmarks.length === 0 ? (
              <div
                data-testid="saved-bookmarks-empty"
                className="px-4 py-5 text-center text-xs text-slate-600"
              >
                <Bookmark
                  className="mx-auto h-5 w-5 text-slate-300"
                  aria-hidden="true"
                />
                <p className="mt-1.5 font-semibold text-slate-800">
                  No saved roles or degrees yet
                </p>
                <p className="mt-1 leading-relaxed text-slate-500">
                  Open any roadmap node and tap <strong>Bookmark</strong> to
                  build a shortlist you can revisit or print.
                </p>
              </div>
            ) : (
              <>
                <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto">
                  {bookmarks.map((bookmark) => (
                    <li
                      key={bookmark.node_id}
                      data-testid={`saved-bookmark-item-${bookmark.node_id}`}
                      className="flex items-center gap-1.5 px-2 py-1.5 hover:bg-slate-50"
                    >
                      <button
                        type="button"
                        onClick={() => onJumpToBookmark(bookmark)}
                        className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer flex-col items-start justify-center rounded-lg px-2 py-1 text-left transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-slate-900"
                      >
                        <span className="w-full truncate text-xs font-bold text-[#0F172A]">
                          {bookmark.title}
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold text-slate-500">
                          <span className="uppercase">{bookmark.mode}</span>
                          <span aria-hidden="true">•</span>
                          <span className="uppercase">{bookmark.node_type}</span>
                          {bookmark.tier && (
                            <span
                              className={`rounded border px-1.5 py-0.25 ${TIER_DOT_CLASS[bookmark.tier]}`}
                            >
                              {TIER_SHORT_LABEL[bookmark.tier]}
                              {bookmark.momentum_score !== null
                                ? ` ${bookmark.momentum_score.toFixed(1)}`
                                : ""}
                            </span>
                          )}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveBookmark(bookmark.node_id)}
                        aria-label={`Remove ${bookmark.title} from saved bookmarks`}
                        data-testid={`saved-bookmark-remove-${bookmark.node_id}`}
                        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-slate-900"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>

                <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={onClearAll}
                    data-testid="saved-clear-all-button"
                    className="inline-flex min-h-[44px] cursor-pointer items-center rounded-lg px-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-200 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    Clear all
                  </button>
                  <button
                    type="button"
                    onClick={onPrintSaved}
                    data-testid="saved-print-button"
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl bg-[#0F172A] px-3.5 text-xs font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Export / Print Saved</span>
                  </button>
                </div>
              </>
            )}

            {/* Saved Comparisons Section */}
            <section
              aria-label="Saved comparisons"
              data-testid="saved-comparisons-section"
              className="border-t border-slate-200 bg-slate-50/70"
            >
              <div className="flex items-center justify-between gap-2 px-3.5 py-2">
                <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                  <ArrowLeftRight
                    className="h-3.5 w-3.5 text-sky-700"
                    aria-hidden="true"
                  />
                  <span>Saved Comparisons ({savedComparisons.length})</span>
                </h3>
              </div>

              {savedComparisons.length === 0 ? (
                <p className="px-3.5 pb-3 text-[11px] text-slate-500">
                  Pin a side-by-side pair from <strong>Compare with...</strong>{" "}
                  to reopen it in one click.
                </p>
              ) : (
                <ul className="divide-y divide-slate-200/70 bg-white">
                  {savedComparisons.map((pair) => (
                    <li
                      key={pair.pair_key}
                      data-testid={`saved-comparison-item-${pair.pair_key}`}
                      className="flex items-center gap-1.5 px-2 py-1.5 hover:bg-slate-50"
                    >
                      <button
                        type="button"
                        data-testid={`saved-comparison-open-${pair.pair_key}`}
                        onClick={() => onOpenComparison?.(pair)}
                        className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer flex-col items-start justify-center rounded-lg px-2 py-1 text-left transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-slate-900"
                      >
                        <span className="w-full break-words text-xs font-bold leading-snug text-[#0F172A]">
                          {pair.node_a_title} vs {pair.node_b_title}
                        </span>
                        <span className="mt-0.5 text-[10px] font-semibold uppercase text-slate-500">
                          {pair.mode} • {pair.saved_at}
                        </span>
                      </button>

                      {onRemoveComparison && (
                        <button
                          type="button"
                          onClick={() => onRemoveComparison(pair.pair_key)}
                          aria-label={`Remove comparison ${pair.node_a_title} versus ${pair.node_b_title}`}
                          data-testid={`saved-comparison-remove-${pair.pair_key}`}
                          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-slate-900"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
