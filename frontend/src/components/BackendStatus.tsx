"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, Database, RefreshCw, WifiOff } from "lucide-react";
import { resolveApiBaseUrl } from "@/lib/api";
import type { HealthResponse } from "@/types/api";

const HEALTH_TIMEOUT_MS = 10000;
const COLD_START_RETRY_DELAY_MS = 2500;
const MAX_COLD_START_RETRIES = 2;

type ConnectivityState =
  | { kind: "checking" }
  | { kind: "online"; data: HealthResponse }
  | { kind: "offline"; message: string };

export interface BackendStatusProps {
  refreshSignal?: number;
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

async function fetchHealthOnce(
  apiBaseUrl: string,
  parentSignal: AbortSignal
): Promise<ConnectivityState> {
  const attemptController = new AbortController();
  const abortAttempt = () => attemptController.abort();
  parentSignal.addEventListener("abort", abortAttempt, { once: true });

  let didTimeout = false;
  const timeoutId = window.setTimeout(() => {
    didTimeout = true;
    attemptController.abort();
  }, HEALTH_TIMEOUT_MS);

  try {
    const response = await fetch(`${apiBaseUrl}/health`, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: attemptController.signal,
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
      error instanceof Error && error.name === "AbortError" && didTimeout
        ? "Health check timed out"
        : "Backend offline";
    return { kind: "offline", message: reason };
  } finally {
    window.clearTimeout(timeoutId);
    parentSignal.removeEventListener("abort", abortAttempt);
  }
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

async function fetchHealthWithColdStartRetry(
  apiBaseUrl: string,
  signal: AbortSignal
): Promise<ConnectivityState> {
  let latest: ConnectivityState = { kind: "offline", message: "Backend offline" };

  for (let attempt = 0; attempt <= MAX_COLD_START_RETRIES; attempt += 1) {
    if (signal.aborted) {
      return latest;
    }

    latest = await fetchHealthOnce(apiBaseUrl, signal);

    const isHealthy =
      latest.kind === "online" &&
      latest.data.status === "ok" &&
      latest.data.database === "connected";
    if (isHealthy) {
      return latest;
    }

    const canRetryColdStart =
      attempt < MAX_COLD_START_RETRIES &&
      ((latest.kind === "online" && latest.data.database === "disconnected") ||
        (latest.kind === "offline" && latest.message === "Health check timed out"));

    if (!canRetryColdStart) {
      return latest;
    }

    const continued = await sleepWithAbort(COLD_START_RETRY_DELAY_MS, signal);
    if (!continued) {
      return latest;
    }
  }

  return latest;
}

export function BackendStatus({ refreshSignal = 0 }: BackendStatusProps) {
  const [status, setStatus] = useState<ConnectivityState>({ kind: "checking" });
  const [manualNonce, setManualNonce] = useState<number>(0);
  const apiBaseUrl = resolveApiBaseUrl();

  const handleManualRefresh = useCallback(() => {
    setStatus({ kind: "checking" });
    setManualNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    void fetchHealthWithColdStartRetry(apiBaseUrl, controller.signal).then(
      (next) => {
        if (!controller.signal.aborted) {
          setStatus(next);
        }
      }
    );

    return () => {
      controller.abort();
    };
  }, [apiBaseUrl, refreshSignal, manualNonce]);

  return (
    <div
      className="flex flex-wrap items-center gap-2 text-xs"
      role="status"
      aria-live="polite"
      aria-label="Backend API and database connectivity"
    >
      {status.kind === "checking" && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1.5 font-medium text-slate-700">
          <Activity
            className="h-3.5 w-3.5 animate-pulse text-slate-500"
            aria-hidden="true"
          />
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
            {status.data.database === "connected"
              ? "Connected"
              : "Disconnected"}
          </span>
        </span>
      )}

      {status.kind === "offline" && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-slate-100 px-3 py-1.5 font-medium text-slate-700">
          <WifiOff
            className="h-3.5 w-3.5 shrink-0 text-slate-600"
            aria-hidden="true"
          />
          <span>{status.message}</span>
        </span>
      )}

      <button
        type="button"
        onClick={handleManualRefresh}
        title={`Check ${apiBaseUrl}/health`}
        aria-label="Refresh backend health status"
        className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
      >
        <RefreshCw className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
