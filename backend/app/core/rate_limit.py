"""Thread-safe sliding-window IP rate limiter and global daily circuit breaker."""

from __future__ import annotations

import ipaddress
import math
import threading
import time
from collections import deque
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta

from fastapi import Request

DEFAULT_ADVISOR_IP_LIMIT = 10
DEFAULT_ADVISOR_WINDOW_SECONDS = 3600
DEFAULT_ADVISOR_GLOBAL_DAILY_LIMIT = 100
DEFAULT_FLAGS_IP_LIMIT = 10
DEFAULT_FLAGS_WINDOW_SECONDS = 3600


class RateLimitExceededError(Exception):
    """Raised when an IP window or global daily LLM budget is exceeded."""

    def __init__(self, message: str, *, retry_after: int) -> None:
        super().__init__(message)
        self.retry_after = max(1, retry_after)


def _parse_valid_ip(raw_candidate: str) -> str | None:
    """Validate and normalize an IPv4/IPv6 address string, returning None if invalid."""
    candidate = raw_candidate.strip()
    if not candidate:
        return None
    try:
        return str(ipaddress.ip_address(candidate))
    except ValueError:
        return None


def extract_client_ip(request: Request) -> str:
    """Safely extract and validate client IP across Cloudflare/Render proxy headers."""
    for single_header in ("cf-connecting-ip", "true-client-ip"):
        header_val = request.headers.get(single_header)
        if header_val:
            parsed = _parse_valid_ip(header_val)
            if parsed is not None:
                return parsed

    forwarded_for = request.headers.get("x-forwarded-for")
    if forwarded_for:
        for segment in forwarded_for.split(","):
            parsed = _parse_valid_ip(segment)
            if parsed is not None:
                return parsed

    if request.client is not None and request.client.host:
        parsed = _parse_valid_ip(request.client.host)
        if parsed is not None:
            return parsed
    return "unknown"


class AdvisorRateLimiter:
    """In-memory sliding-window IP limiter plus global daily LLM circuit breaker."""

    def __init__(
        self,
        *,
        per_ip_limit: int = DEFAULT_ADVISOR_IP_LIMIT,
        per_ip_window_seconds: int = DEFAULT_ADVISOR_WINDOW_SECONDS,
        global_daily_limit: int = DEFAULT_ADVISOR_GLOBAL_DAILY_LIMIT,
        ip_limit_message: str = (
            "Advisor rate limit exceeded (10 requests/hour/IP). Please try again later."
        ),
        clock: Callable[[], float] | None = None,
        day_clock: Callable[[], date] | None = None,
    ) -> None:
        self.per_ip_limit = per_ip_limit
        self.per_ip_window_seconds = per_ip_window_seconds
        self.global_daily_limit = global_daily_limit
        self._ip_limit_message = ip_limit_message
        self._clock = clock or time.monotonic
        self._day_clock = day_clock or (lambda: datetime.now(UTC).date())
        self._lock = threading.Lock()
        self._ip_hits: dict[str, deque[float]] = {}
        self._current_day: date = self._day_clock()
        self._global_daily_count = 0

    def _roll_day_if_needed(self) -> None:
        today = self._day_clock()
        if today != self._current_day:
            self._current_day = today
            self._global_daily_count = 0

    def _prune_expired_buckets(self, cutoff: float) -> None:
        empty_keys: list[str] = []
        for ip_key, hits in self._ip_hits.items():
            while hits and hits[0] <= cutoff:
                hits.popleft()
            if not hits:
                empty_keys.append(ip_key)
        for ip_key in empty_keys:
            del self._ip_hits[ip_key]

    @staticmethod
    def _seconds_until_utc_midnight() -> int:
        now_utc = datetime.now(UTC)
        next_midnight = datetime.combine(
            now_utc.date() + timedelta(days=1),
            datetime.min.time(),
            tzinfo=UTC,
        )
        return max(1, math.ceil((next_midnight - now_utc).total_seconds()))

    def check_ip_limit(self, client_ip: str) -> None:
        """Enforce per-IP sliding window limit and prune expired buckets."""
        now = self._clock()
        cutoff = now - self.per_ip_window_seconds
        key = client_ip.strip() or "unknown"

        with self._lock:
            self._prune_expired_buckets(cutoff)
            hits = self._ip_hits.setdefault(key, deque())

            if len(hits) >= self.per_ip_limit:
                retry_after = max(1, math.ceil((hits[0] + self.per_ip_window_seconds) - now))
                raise RateLimitExceededError(
                    self._ip_limit_message,
                    retry_after=retry_after,
                )

            hits.append(now)

    def check_global_daily_budget(self) -> None:
        """Verify the global daily uncached LLM circuit breaker (`100 req/day`)."""
        with self._lock:
            self._roll_day_if_needed()
            if self._global_daily_count >= self.global_daily_limit:
                raise RateLimitExceededError(
                    "Daily AI Advisor capacity reached (100 uncached queries/day). "
                    "Cached answers remain available; please try again tomorrow.",
                    retry_after=self._seconds_until_utc_midnight(),
                )

    def record_global_llm_call(self) -> int:
        """Increment global daily uncached LLM counter and return updated total."""
        with self._lock:
            self._roll_day_if_needed()
            self._global_daily_count += 1
            return self._global_daily_count

    def reset(self) -> None:
        """Clear all rate-limit buckets and daily counters (intended for test isolation)."""
        with self._lock:
            self._ip_hits.clear()
            self._current_day = self._day_clock()
            self._global_daily_count = 0


advisor_rate_limiter = AdvisorRateLimiter()
flags_rate_limiter = AdvisorRateLimiter(
    per_ip_limit=DEFAULT_FLAGS_IP_LIMIT,
    per_ip_window_seconds=DEFAULT_FLAGS_WINDOW_SECONDS,
    ip_limit_message=(
        "Content flag rate limit exceeded (10 requests/hour/IP). Please try again later."
    ),
)
