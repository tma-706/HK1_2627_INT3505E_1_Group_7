"""Shared HTTP client and business checks for the local Core HTTPS gateway."""

import os
import random
import re
from contextlib import contextmanager
from pathlib import Path
from time import perf_counter, time
from urllib.parse import urlsplit

from gevent import GreenletExit, sleep


class FlowError(Exception):
    """A stable, reportable business failure without credentials or fixture IDs."""


def require(condition, reason):
    if not condition:
        raise FlowError(reason)


def origin(variable, default, scheme):
    value = os.getenv(variable, default).rstrip("/")
    parts = urlsplit(value)
    require(parts.scheme == scheme and parts.hostname == "127.0.0.1"
            and parts.netloc == f"127.0.0.1:{parts.port}"
            and not (parts.path or parts.query or parts.fragment),
            "target_must_be_an_isolated_loopback_origin")
    return value


GATEWAY = origin("LF_TEST_GATEWAY_URL", "https://127.0.0.1:8443", "https")
MEDIA = origin("LF_TEST_MEDIA_URL", "https://127.0.0.1:8444", "https")
MAILBOX = origin("LF_TEST_MAILBOX_URL", "http://127.0.0.1:8025", "http")
CA = os.getenv("LF_TEST_CA", str(Path(__file__).resolve().parents[3] / ".local/tls/gateway-ca.crt"))


def performance_origin(value):
    require(re.fullmatch(r"https://[a-z0-9-]+-perf(?:ormance)?(?:-[a-z0-9]+)?\.onrender\.com", value),
            "expected_dedicated_render_performance_service")
    return value


DEPLOYED = os.getenv("LF_PERF_MODE") == "deployed"
if DEPLOYED:
    GATEWAY = MEDIA = performance_origin(os.getenv("LF_PERF_CORE", ""))
    MAILBOX = performance_origin(os.environ["LF_PERF_MAILBOX"]) if os.getenv("LF_PERF_MAILBOX") else None
    CA = True
PASSWORD = os.urandom(18).hex() if DEPLOYED else "synthetic-perf-password-01"
NEXT_PASSWORD = os.urandom(18).hex() if DEPLOYED else "synthetic-perf-password-02"


def pace(low=0.8, high=2.5):
    sleep(random.uniform(low, high))


def failure_reason(exc):
    return str(exc) if isinstance(exc, FlowError) else type(exc).__name__


@contextmanager
def measure(actor, name, kind="FLOW"):
    started_at = time()
    started = perf_counter()
    try:
        yield
    except GreenletExit:
        if kind == "FLOW" and actor.track_cancellations:
            actor.event("FLOW_CANCELLED", name, started, started_at)
        raise
    except Exception as exc:
        actor.event(kind, name, started, started_at, FlowError(failure_reason(exc)))
        raise
    else:
        actor.event(kind, name, started, started_at)


class Actor:
    def __init__(self, client, request_event, *, track_cancellations=False):
        self.client = client
        self.request_event = request_event
        self.track_cancellations = track_cancellations
        self.token = None
        self.client.verify = CA
        self.client.trust_env = False

    def event(self, kind, name, started, started_at, failure=None):
        self.request_event.fire(
            request_type=kind, name=name, response_time=(perf_counter() - started) * 1000,
            response_length=0, exception=failure, start_time=started_at,
        )

    def request(self, operation, path, expected=200, *, method="GET", body=None,
                params=None, headers=None, data=None, anonymous=False, validate=None,
                target="api", binary=False):
        if target == "mail":
            require(MAILBOX, "missing_test_mailbox")
        url = {"api": GATEWAY + "/api/v1/", "mail": (MAILBOX or "") + "/"}.get(target, "") + path
        if DEPLOYED and target == "media":
            require(url == MEDIA + "/_media/upload", "unexpected_supabase_upload_proxy")
        allowed = {"api": GATEWAY, "mail": MAILBOX, "media": MEDIA}[target]
        require(url.startswith(allowed + "/"), f"{operation}: unexpected_target_origin")
        request_headers = dict(headers or {})
        if target == "api" and self.token and not anonymous:
            request_headers["Authorization"] = f"Bearer {self.token}"
        statuses = (expected,) if isinstance(expected, int) else expected
        with self.client.request(
            method, url, name=operation, catch_response=True, timeout=(3, 10),
            allow_redirects=False, headers=request_headers, params=params, json=body, data=data,
            context={"surface": target},
        ) as response:
            problem = None
            payload = None
            try:
                if response.status_code not in statuses:
                    code = ""
                    if target == "api":
                        try:
                            value = response.json().get("code", "")
                            if isinstance(value, str) and value.replace("_", "").isalnum() and len(value) <= 64:
                                code = f" {value}"
                        except (ValueError, AttributeError):
                            pass
                    actual = response.status_code or "transport_error"
                    raise FlowError(f"{operation}: HTTP {actual}{code}, expected {statuses}")
                if target != "media" and response.content:
                    payload = response.content if binary else response.json()
                if validate:
                    validate(payload, response.headers)
                response.success()
            except Exception as exc:
                problem = FlowError(failure_reason(exc))
                response.failure(problem)
        if problem:
            raise problem
        return payload
