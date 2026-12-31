"""Unit tests for proxy-aware client IP extraction and per-IP rate-limit isolation."""

from __future__ import annotations

from starlette.requests import Request

from app.core.rate_limit import AdvisorRateLimiter, RateLimitExceededError, extract_client_ip


def _build_request(
    *,
    headers: list[tuple[bytes, bytes]] | None = None,
    client: tuple[str, int] | None = ("10.0.0.1", 44321),
) -> Request:
    scope: dict[str, object] = {
        "type": "http",
        "method": "POST",
        "path": "/api/v1/advisor/query",
        "headers": headers or [],
        "client": client,
    }
    return Request(scope)


def test_extract_client_ip_prefers_first_x_forwarded_for_entry() -> None:
    """Extract the originating client IP from single or multi-hop X-Forwarded-For chains."""
    single = _build_request(headers=[(b"x-forwarded-for", b"203.0.113.42")])
    assert extract_client_ip(single) == "203.0.113.42"

    multi_hop = _build_request(
        headers=[(b"x-forwarded-for", b" 198.51.100.7 , 10.24.0.2, 172.16.0.9 ")],
        client=("127.0.0.1", 8000),
    )
    assert extract_client_ip(multi_hop) == "198.51.100.7"

    leading_comma = _build_request(
        headers=[(b"x-forwarded-for", b" , 198.51.100.8, 10.24.0.2")],
        client=("127.0.0.1", 8000),
    )
    assert extract_client_ip(leading_comma) == "198.51.100.8"


def test_extract_client_ip_falls_back_to_request_client_or_unknown() -> None:
    """Fall back to request.client.host when X-Forwarded-For is absent or blank."""
    no_header = _build_request(headers=[], client=("192.0.2.15", 50000))
    assert extract_client_ip(no_header) == "192.0.2.15"

    blank_header = _build_request(
        headers=[(b"x-forwarded-for", b"  ,  ")],
        client=(" 192.0.2.16 ", 50000),
    )
    assert extract_client_ip(blank_header) == "192.0.2.16"

    missing_client = _build_request(headers=[], client=None)
    assert extract_client_ip(missing_client) == "unknown"


def test_per_ip_rate_limit_isolates_clients_behind_shared_reverse_proxy() -> None:
    """Verify 10/hr/IP buckets track forwarded client IPs rather than the proxy IP."""
    now = [500.0]
    limiter = AdvisorRateLimiter(
        per_ip_limit=10,
        per_ip_window_seconds=3600,
        global_daily_limit=100,
        clock=lambda: now[0],
    )

    client_a_req = _build_request(
        headers=[(b"x-forwarded-for", b"203.0.113.10, 10.0.0.1")],
        client=("10.0.0.1", 12345),
    )
    client_b_req = _build_request(
        headers=[(b"x-forwarded-for", b"203.0.113.11, 10.0.0.1")],
        client=("10.0.0.1", 12346),
    )

    for _ in range(10):
        limiter.check_ip_limit(extract_client_ip(client_a_req))

    # 11th request from client A is blocked even if routed through a different proxy hop
    client_a_other_proxy = _build_request(
        headers=[(b"x-forwarded-for", b"203.0.113.10, 10.0.0.2")],
        client=("10.0.0.2", 22222),
    )
    try:
        limiter.check_ip_limit(extract_client_ip(client_a_other_proxy))
        raise AssertionError("Expected RateLimitExceededError for client A's 11th request")
    except RateLimitExceededError as exc:
        assert exc.retry_after >= 1

    # Client B behind the exact same reverse proxy still has a fresh 10/hr bucket
    limiter.check_ip_limit(extract_client_ip(client_b_req))


def test_extract_client_ip_prefers_cdn_headers_and_validates_ips() -> None:
    """Prefer CF-Connecting-IP, then True-Client-IP, then first valid X-Forwarded-For IP."""
    cf_wins = _build_request(
        headers=[
            (b"cf-connecting-ip", b"203.0.113.50"),
            (b"true-client-ip", b"198.51.100.1"),
            (b"x-forwarded-for", b"192.0.2.9, 10.0.0.1"),
        ],
        client=("10.0.0.1", 12345),
    )
    assert extract_client_ip(cf_wins) == "203.0.113.50"

    true_client_wins = _build_request(
        headers=[
            (b"cf-connecting-ip", b"not-an-ip"),
            (b"true-client-ip", b" 2001:db8::1 "),
            (b"x-forwarded-for", b"192.0.2.9, 10.0.0.1"),
        ],
        client=("10.0.0.1", 12345),
    )
    assert extract_client_ip(true_client_wins) == "2001:db8::1"

    skips_malformed_xff = _build_request(
        headers=[
            (b"x-forwarded-for", b"spoofed-value, 999.999.999.999, 198.51.100.42, 10.0.0.1"),
        ],
        client=("10.0.0.1", 12345),
    )
    assert extract_client_ip(skips_malformed_xff) == "198.51.100.42"

    invalid_everything = _build_request(
        headers=[
            (b"cf-connecting-ip", b"garbage"),
            (b"true-client-ip", b"invalid"),
            (b"x-forwarded-for", b"bad-ip"),
        ],
        client=("testclient", 12345),
    )
    assert extract_client_ip(invalid_everything) == "unknown"


def test_rate_limiter_prunes_expired_empty_buckets() -> None:
    """Ensure expired IP buckets are evicted so memory does not grow unboundedly."""
    now = [100.0]
    limiter = AdvisorRateLimiter(
        per_ip_limit=2,
        per_ip_window_seconds=60,
        global_daily_limit=10,
        clock=lambda: now[0],
    )

    limiter.check_ip_limit("203.0.113.1")
    limiter.check_ip_limit("203.0.113.2")
    assert set(limiter._ip_hits.keys()) == {"203.0.113.1", "203.0.113.2"}

    # Advance past the 60s window; next check should prune both stale buckets
    now[0] = 200.0
    limiter.check_ip_limit("203.0.113.3")
    assert set(limiter._ip_hits.keys()) == {"203.0.113.3"}
