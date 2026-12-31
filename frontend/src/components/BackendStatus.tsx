"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, Database, Loader2, RefreshCw, WifiOff } from "lucide-react";
import {
  COLD_START_RETRY_DELAY_MS,
  COLD_START_WINDOW_MS,
  isBrowserOffline,
  resolveApiBaseUrl,
} from "@/lib/api";
import type { HealthResponse } from "@/types/api";

const HEALTH_TIMEOUT_MS = 10_000;
const WAKING_BANNER_DELAY_MS = 4_000;

type ConnectivityState =
  | { kind: "checking" }
  | { kind: "waking"; startedAt: number }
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
): Promise<{ state: ConnectivityState; retryable: boolean }> {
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
      const retryableStatus =
        response.status === 502 ||
        response.status === 503 ||
        response.status === 504;
      return {
        state: {
          kind: "offline",
          message: `API HTTP ${response.status}`,
        },
        retryable: retryableStatus && !isBrowserOffline(),
      };
    }

    const payload: unknown = await response.json();
    if (!isHealthResponse(payload)) {
      return {
        state: {
          kind: "offline",
          message: "Unexpected /health payload",
        },
        retryable: false,
      };
    }

    return {
      state: { kind: "online", data: payload },
      retryable: payload.database === "disconnected" && !isBrowserOffline(),
    };
  } catch (error: unknown) {
    const isTimeout =
      error instanceof Error && error.name === "AbortError" && didTimeout;
    const reason = isTimeout ? "Health check timed out" : "Backend offline";
    return {
      state: { kind: "offline", message: reason },
      retryable: !isBrowserOffline(),
    };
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
  signal: AbortSignal,
  startedAt: number,
  onEnterWaking: (wakingStartedAt: number) => void
): Promise<ConnectivityState> {
  let latest: ConnectivityState = { kind: "offline", message: "Backend offline" };
  let notifiedWaking = false;

  const wakingNoticeTimer = window.setTimeout(() => {
    if (!signal.aborted && !notifiedWaking && !isBrowserOffline()) {
      notifiedWaking = true;
      onEnterWaking(startedAt);
    }
  }, WAKING_BANNER_DELAY_MS);

  try {
    while (!signal.aborted) {
      const attempt = await fetchHealthOnce(apiBaseUrl, signal);
      latest = attempt.state;

      if (signal.aborted) {
        return latest;
      }

      const isHealthy =
        latest.kind === "online" &&
        latest.data.status === "ok" &&
        latest.data.database === "connected";
      if (isHealthy) {
        return latest;
      }

      const elapsedMs = Date.now() - startedAt;
      const canRetry =
        attempt.retryable &&
        !isBrowserOffline() &&
        elapsedMs < COLD_START_WINDOW_MS;

      if (!canRetry) {
        return latest;
      }

      if (!notifiedWaking) {
        notifiedWaking = true;
        onEnterWaking(startedAt);
      }

      const remainingMs = Math.max(0, COLD_START_WINDOW_MS - elapsedMs);
      const delayMs = Math.min(COLD_START_RETRY_DELAY_MS, remainingMs);
      if (delayMs <= 0) {
        return latest;
      }

      const continued = await sleepWithAbort(delayMs, signal);
      if (!continued) {
        return latest;
      }
    }
  } finally {
    window.clearTimeout(wakingNoticeTimer);
  }

  return latest;
}

export function BackendStatus({ refreshSignal = 0 }: BackendStatusProps) {
  const [status, setStatus] = useState<ConnectivityState>({ kind: "checking" });
  const [manualNonce, setManualNonce] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(0);
  const apiBaseUrl = resolveApiBaseUrl();

  const handleManualRefresh = useCallback(() => {
    setStatus({ kind: "checking" });
    setNowMs(Date.now());
    setManualNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const startedAt = Date.now();

    if (isBrowserOffline()) {
      const frameId = window.requestAnimationFrame(() => {
        if (!controller.signal.aborted) {
          setStatus({ kind: "offline", message: "Backend offline" });
        }
      });
      return () => {
        window.cancelAnimationFrame(frameId);
        controller.abort();
      };
    }

    void fetchHealthWithColdStartRetry(
      apiBaseUrl,
      controller.signal,
      startedAt,
      (wakingStartedAt) => {
        if (!controller.signal.aborted) {
          setNowMs(Date.now());
          setStatus({ kind: "waking", startedAt: wakingStartedAt });
        }
      }
    ).then((next) => {
      if (!controller.signal.aborted) {
        setStatus(next);
      }
    });

    return () => {
      controller.abort();
    };
  }, [apiBaseUrl, refreshSignal, manualNonce]);

  useEffect(() => {
    if (status.kind !== "waking") {
      return;
    }
    const timerId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(timerId);
    };
  }, [status.kind]);

  const elapsedSeconds =
    status.kind === "waking"
      ? Math.max(0, Math.floor((nowMs - status.startedAt) / 1000))
      : 0;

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

      {status.kind === "waking" && (
        <span
          data-testid="backend-status-waking"
          className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 font-medium text-amber-900"
        >
          <Loader2
            className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-700"
            aria-hidden="true"
          />
          <span>Waking up live server... ({elapsedSeconds}s)</span>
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
        <span
          data-testid="backend-status-offline"
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-slate-100 px-3 py-1.5 font-medium text-slate-700"
        >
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
