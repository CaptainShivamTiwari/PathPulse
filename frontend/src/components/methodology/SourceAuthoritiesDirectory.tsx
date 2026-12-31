"use client";

import { useMemo, useState } from "react";
import { BookOpenCheck, ExternalLink, Search, X } from "lucide-react";
import type { SourceAuthorityItem, SourcesOrigin } from "@/types/api";

export interface SourceAuthoritiesDirectoryProps {
  sources: readonly SourceAuthorityItem[];
  origin: SourcesOrigin;
}

function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.host.length > 0
    );
  } catch {
    return false;
  }
}

export function SourceAuthoritiesDirectory({
  sources,
  origin,
}: SourceAuthoritiesDirectoryProps) {
  const [query, setQuery] = useState<string>("");
  const [cadenceFilter, setCadenceFilter] = useState<string>("all");

  const cadenceOptions = useMemo(() => {
    const set = new Set<string>();
    for (const source of sources) {
      if (source.refresh_cadence.trim()) {
        set.add(source.refresh_cadence.trim().toLowerCase());
      }
    }
    return ["all", ...Array.from(set).sort()];
  }, [sources]);

  const filteredSources = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return sources.filter((source) => {
      const cadenceMatches =
        cadenceFilter === "all" ||
        source.refresh_cadence.trim().toLowerCase() === cadenceFilter;
      if (!cadenceMatches) {
        return false;
      }
      if (!normalizedQuery) {
        return true;
      }
      const haystack = [
        source.source_id,
        source.title,
        source.publisher,
        source.source_url,
        source.license_or_type,
        source.notes,
        ...source.target_tables,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [cadenceFilter, query, sources]);

  return (
    <section
      aria-labelledby="sources-directory-heading"
      data-testid="sources-directory-section"
      className="print-section rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BookOpenCheck
              className="h-5 w-5 text-[#0F172A]"
              aria-hidden="true"
            />
            <h2
              id="sources-directory-heading"
              className="text-lg font-bold tracking-tight text-[#0F172A]"
            >
              Verified Source Authorities Directory
            </h2>
          </div>
          <p aria-live="polite" className="mt-1 text-sm text-slate-600">
            Showing <strong>{filteredSources.length}</strong> of{" "}
            <strong>{sources.length}</strong> canonical public authorities.
          </p>
        </div>

        <span
          data-testid="sources-origin-badge"
          className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700"
        >
          {origin === "manifest"
            ? "Loaded from sources_manifest.json"
            : "Database provenance fallback"}
        </span>
      </div>

      {/* Search & Cadence Filter */}
      <div
        data-print-hide="true"
        className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="relative w-full lg:max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            data-testid="sources-search-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search publisher, title, table (e.g. roi_profiles)..."
            aria-label="Search verified source authorities"
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pl-9 pr-12 text-sm text-[#0F172A] placeholder:text-slate-500 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
          {query.length > 0 && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear source search"
              data-testid="sources-search-clear"
              className="absolute right-1 top-1/2 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Filter sources by refresh cadence"
          className="flex flex-wrap items-center gap-1.5"
        >
          {cadenceOptions.map((cadence) => {
            const active = cadenceFilter === cadence;
            const label =
              cadence === "all"
                ? "All Cadences"
                : cadence.charAt(0).toUpperCase() + cadence.slice(1);
            return (
              <button
                key={cadence}
                type="button"
                data-testid={`sources-cadence-${cadence}`}
                aria-pressed={active}
                onClick={() => setCadenceFilter(cadence)}
                className={`inline-flex min-h-[44px] cursor-pointer items-center rounded-lg border px-3 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                  active
                    ? "border-[#0F172A] bg-[#0F172A] text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:border-slate-900 hover:bg-slate-50"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Directory Grid */}
      {filteredSources.length === 0 ? (
        <p className="mt-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">
          No verified authorities match your current search or cadence filter.
        </p>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredSources.map((source) => {
            const safeUrl = isSafeExternalHttpUrl(source.source_url);
            return (
              <article
                key={source.source_id}
                data-testid={`source-card-${source.source_id}`}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[#0F172A]">
                        {source.title}
                      </h3>
                      <p className="mt-0.5 text-xs font-medium text-slate-600">
                        {source.publisher}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold capitalize text-slate-700">
                      {source.refresh_cadence}
                    </span>
                  </div>

                  {source.notes && (
                    <p className="mt-2 text-xs leading-relaxed text-slate-600">
                      {source.notes}
                    </p>
                  )}

                  {source.target_tables.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      {source.target_tables.map((table) => (
                        <code
                          key={table}
                          className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200"
                        >
                          {table}
                        </code>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2.5 text-[11px] text-slate-600">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>
                      Collected: <strong>{source.collected_at}</strong>
                    </span>
                    <span aria-hidden="true">•</span>
                    <span>{source.license_or_type}</span>
                  </div>

                  {safeUrl ? (
                    <a
                      href={source.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 font-semibold text-[#0F172A] transition hover:border-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                    >
                      <span>Visit Source</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </a>
                  ) : (
                    <span className="font-mono text-[10px] text-slate-600">
                      URL unavailable
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
