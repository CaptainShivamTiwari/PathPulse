"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, Database, RefreshCw, WifiOff } from "lucide-react";
import type { HealthResponse } from "@/types/api";

type ConnectivityState =
  | { kind: "checking" }
  | { kind: "online"; data: HealthResponse }
  | { kind: "offline"; message: string };

function resolveApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  const base = configured && configured.length > 0 ? configured : "http://127.0.0.1:8000";
  return base.replace(/\/+$/, "");
}

function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    (record.status === "ok" || record.status === "degraded") &&
    (record.database === "connected" || record.database === "disconnected") &&
    typeof record.environment === "string"
  );
}

async function fetchHealthStatus(
  apiBaseUrl: string,
  signal: AbortSignal
): Promise<ConnectivityState> {
  try {
    const response = await fetch(`${apiBaseUrl}/health`, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal,
    });

    if (!response.ok) {
      return {
        kind: "offline",
        message: `API HTTP ${response.status}`,
      };
    }

    const payload: unknown = await response.json();
    if (!isHealthResponse(payload)) {
      return {
        kind: "offline",
        message: "Unexpected /health payload",
      };
    }

    return { kind: "online", data: payload };
  } catch (error: unknown) {
    const reason =
      error instanceof Error && error.name === "AbortError"
        ? "Health check timed out"
        : "Backend offline";
    return { kind: "offline", message: reason };
  }
}

export function BackendStatus() {
  const [status, setStatus] = useState<ConnectivityState>({ kind: "checking" });
  const apiBaseUrl = resolveApiBaseUrl();

  const runHealthCheck = useCallback(async () => {
    setStatus({ kind: "checking" });
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 4000);
    try {
      const next = await fetchHealthStatus(apiBaseUrl, controller.signal);
      setStatus(next);
    } finally {
      window.clearTimeout(timeoutId);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 4000);

    void fetchHealthStatus(apiBaseUrl, controller.signal).then((next) => {
      if (!controller.signal.aborted) {
        setStatus(next);
      }
      window.clearTimeout(timeoutId);
    });

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [apiBaseUrl]);

  return (
    <div
      className="flex flex-wrap items-center gap-2 text-xs"
      role="status"
      aria-live="polite"
      aria-label="Backend API and database connectivity"
    >
      {status.kind === "checking" && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1.5 font-medium text-slate-700">
          <Activity className="h-3.5 w-3.5 animate-pulse text-slate-500" aria-hidden="true" />
          <span>Checking API...</span>
        </span>
      )}

      {status.kind === "online" && (
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-medium ${
            status.data.database === "connected"
              ? "border-[#059669] bg-[#ECFDF5] text-[#065F46]"
              : "border-[#D97706] bg-[#FFFBEB] text-[#92400E]"
          }`}
        >
          <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            API {status.data.status === "ok" ? "Online" : "Degraded"} • DB{" "}
            {status.data.database === "connected" ? "Connected" : "Disconnected"}
          </span>
        </span>
      )}

      {status.kind === "offline" && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-slate-100 px-3 py-1.5 font-medium text-slate-700">
          <WifiOff className="h-3.5 w-3.5 shrink-0 text-slate-600" aria-hidden="true" />
          <span>{status.message}</span>
        </span>
      )}

      <button
        type="button"
        onClick={() => {
          void runHealthCheck();
        }}
        title={`Check ${apiBaseUrl}/health`}
        aria-label="Refresh backend health status"
        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
      >
        <RefreshCw className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
