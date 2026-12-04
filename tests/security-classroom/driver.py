"""Exercise fixed, normal Campus Lost & Found journeys through passive ZAP."""

import hashlib
import http.client
import json
import os
import re
import secrets
import socket
import ssl
import sys
import time
from collections import Counter
from pathlib import Path
from urllib.parse import urlencode, urlsplit

MODE, ASSIGNMENT, SUBMISSION = sys.argv[1:]
OUT = Path("/tmp/classroom")
OUT.mkdir(mode=0o700)
PROXY = ("127.0.0.1", 8090)
ORIGIN = "https://nginx"
API_KEY = os.environ["ZAP_API_KEY"]
PASSWORD = secrets.token_urlsafe(24)
KNOWN_SECRETS = {API_KEY, PASSWORD}
RESULTS = []
TRANSACTIONS = {}


def write_json(name, value):
    (OUT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


def wire(conn, method, path, headers=None, body=None):
    try:
        conn.request(method, path, body=body, headers=headers or {})
        response = conn.getresponse()
        return response.status, dict((k.lower(), v) for k, v in response.getheaders()), response.read()
    finally:
        conn.close()


def zap(path, raw=False, **query):
    url = path + ("?" + urlencode(query) if query else "")
    status, _, data = wire(http.client.HTTPConnection(*PROXY, timeout=8), "GET", url,
                           {"X-ZAP-API-Key": API_KEY})
    if status != 200:
        raise RuntimeError(f"ZAP request failed ({path}, HTTP {status})")
    return data if raw else json.loads(data)


def wait_ready():
    deadline = time.monotonic() + 50
    while time.monotonic() < deadline:
        try:
            return zap("/JSON/core/view/version/")["version"]
        except (OSError, RuntimeError, ValueError, KeyError):
            time.sleep(1)
    raise RuntimeError("ZAP readiness deadline expired")


def check(check_id, passed, **signal):
    RESULTS.append({"id": check_id, "result": "pass" if passed else "check failed", **signal})
    write_json("results.json", RESULTS)


def required(condition, phase):
    if not condition:
        raise RuntimeError("Required fixture unavailable: " + phase)


def gateway(check_id, method, path, *, token=None, data=None, headers=None):
    connection = http.client.HTTPSConnection(*PROXY, timeout=10, context=proxy_tls)
    connection.set_tunnel("nginx", 443)
    request_headers = {"X-Classroom-Check": check_id, "Accept": "application/json", **(headers or {})}
    if token:
        request_headers["Authorization"] = "Bearer " + token
    if data is not None:
        request_headers["Content-Type"] = "application/json"
    status, response_headers, raw = wire(connection, method, path, request_headers,
                                          json.dumps(data) if data is not None else None)
    TRANSACTIONS[check_id] = (method, path, status)
    try:
        body = json.loads(raw) if raw else None
    except ValueError:
        body = None
    return status, response_headers, body


def no_store(headers):
    return "no-store" in [part.strip().lower() for part in headers.get("cache-control", "").split(",")]


def mailbox(path):
    status, _, raw = wire(http.client.HTTPConnection("mailbox", 8025, timeout=3), "GET", path)
    required(status == 200, "local mailbox response")
    return json.loads(raw)


def verification_token(email):
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        for message in mailbox("/api/v1/messages?limit=20")["messages"]:
            if any(recipient["Address"] == email for recipient in message["To"]):
                message_id = message["ID"]
                required(re.fullmatch(r"[A-Za-z0-9_-]+", message_id), "local mailbox message ID")
                content = mailbox("/api/v1/message/" + message_id)["Text"]
                token = re.search(r"#token=([A-Za-z0-9_-]{43})(?:\s|$)", content)
                required(token is not None, "verification link format")
                KNOWN_SECRETS.add(token[1])
                return token[1]
        time.sleep(0.5)
    raise RuntimeError("Local verification mail deadline expired")


def create_member(label):
    email = f"classroom-{label.lower()}@example.test"
    KNOWN_SECRETS.add(email)
    credentials = {"email": email, "password": PASSWORD}
    status, headers, receipt = gateway(f"REGISTER-{label}", "POST", "/api/v1/accounts", data=credentials)
    receipt_ok = isinstance(receipt, dict) and set(receipt) == {"receivedAt", "requestId", "status"}
    check(f"REGISTER-{label}", status == 202 and no_store(headers) and receipt_ok,
          status=status, no_store=no_store(headers), receipt_shape=receipt_ok)
    required(status == 202, "member registration")
    if receipt_ok:
        KNOWN_SECRETS.add(receipt["requestId"])
    verification = verification_token(email)
    status, headers, body = gateway(f"VERIFY-{label}", "POST", "/api/v1/email-verifications",
                                    data={"token": verification})
    check(f"VERIFY-{label}", status == 204 and body is None and no_store(headers),
          status=status, no_store=no_store(headers))
    required(status == 204, "member verification")
    status, headers, session = gateway(f"LOGIN-{label}", "POST", "/api/v1/auth/sessions", data=credentials)
    usable = isinstance(session, dict) and isinstance(session.get("accessToken"), str)
    usable = usable and bool(re.fullmatch(r"[A-Za-z0-9_-]{43}", session["accessToken"]))
    member = usable and session.get("role") == "member" and session.get("tokenType") == "Bearer"
    check(f"LOGIN-{label}", status == 200 and member and no_store(headers),
          status=status, no_store=no_store(headers), member_session=member)
    required(status == 200 and usable and isinstance(session.get("accountId"), str), "issued member session")
    KNOWN_SECRETS.update([session["accessToken"], session["accountId"]])
    return session["accessToken"], session["accountId"], email


def public_journey():
    fixture = "fixture-found-keys"
    status, headers, body = gateway("PUBLIC-FEED", "GET", "/api/v1/posts?limit=50",
                                    headers={"Origin": "http://127.0.0.1:5173"})
    items = body.get("items", []) if isinstance(body, dict) else []
    expected = {"fixture-found-keys", "fixture-found-bottle"}
    visible_ids = {item.get("postId") for item in items if isinstance(item, dict)}
    feed_ok = visible_ids == expected
    origin_ok = headers.get("access-control-allow-origin") == "http://127.0.0.1:5173"
    check("PUBLIC-FEED", status == 200 and feed_ok and no_store(headers) and origin_ok,
          status=status, count=len(items), fixture_projection=feed_ok, no_store=no_store(headers), cors=origin_ok)

    status, headers, body = gateway("PUBLIC-DETAIL", "GET", f"/api/v1/posts/{fixture}")
    allowed = {"postId", "type", "title", "description", "categoryId", "areaId", "occurredAt", "occurredUntil",
               "publicLocationLabel", "publishedAt", "status", "visibility", "author", "shareUrl", "custody", "photos"}
    shape_ok = (isinstance(body, dict) and body.get("postId") == fixture and set(body) <= allowed
                and isinstance(body.get("author"), dict) and set(body["author"]) == {"displayName"})
    check("PUBLIC-DETAIL", status == 200 and no_store(headers) and shape_ok,
          status=status, no_store=no_store(headers), public_allowlist=shape_ok)

    status, headers, body = gateway("PAGE-LIMIT", "GET", "/api/v1/posts?limit=1")
    page_ok = (isinstance(body, dict) and len(body.get("items", [])) == 1
               and isinstance(body.get("nextCursor"), str) and bool(body["nextCursor"]))
    if page_ok:
        KNOWN_SECRETS.add(body["nextCursor"])
    check("PAGE-LIMIT", status == 200 and page_ok, status=status, bounded_page=page_ok)


def profile(check_id, member, method="GET", data=None):
    token, account, email = member
    status, headers, body = gateway(check_id, method, "/api/v1/me/profile", token=token, data=data)
    scoped = (isinstance(body, dict) and set(body) == {"accountId", "email", "displayName", "avatarUrl"}
              and body["accountId"] == account and body["email"] == email)
    return status, headers, body, scoped


def member_journey():
    status, headers, body = gateway("AUTH-GUEST", "GET", "/api/v1/me/profile")
    problem = isinstance(body, dict) and body.get("code") == "SESSION_INVALID"
    challenge = headers.get("www-authenticate") == "Bearer"
    check("AUTH-GUEST", status == 401 and challenge and no_store(headers) and problem,
          status=status, challenge=challenge, no_store=no_store(headers), expected_problem=problem)

    first = create_member("A")
    second = create_member("B")
    status, headers, second_before, scoped = profile("PROFILE-BEFORE-B", second)
    check("PROFILE-BEFORE-B", status == 200 and scoped and no_store(headers),
          status=status, own_projection=scoped, no_store=no_store(headers))
    name = "Classroom fixture owner"
    status, headers, body, scoped = profile("PROFILE-WRITE-A", first, "PATCH", {"displayName": name})
    stored = scoped and body["displayName"] == name
    check("PROFILE-WRITE-A", status == 200 and stored and no_store(headers),
          status=status, own_projection=scoped, submitted_value=stored, no_store=no_store(headers))
    status, headers, body, scoped = profile("PROFILE-READ-A", first)
    stored = scoped and body["displayName"] == name
    check("PROFILE-READ-A", status == 200 and stored and no_store(headers),
          status=status, own_projection=scoped, persisted_value=stored, no_store=no_store(headers))
    status, headers, body, scoped = profile("PROFILE-AFTER-B", second)
    unchanged = scoped and body == second_before
    check("PROFILE-AFTER-B", status == 200 and unchanged and no_store(headers),
          status=status, own_projection=scoped, second_member_unchanged=unchanged, no_store=no_store(headers))

    status, headers, _ = gateway("LOGOUT", "DELETE", "/api/v1/auth/sessions/current", token=first[0])
    check("LOGOUT", status == 204 and no_store(headers), status=status, no_store=no_store(headers))
    status, headers, body = gateway("SESSION-ENDED", "GET", "/api/v1/auth/sessions/current", token=first[0])
    ended = isinstance(body, dict) and body.get("code") == "SESSION_INVALID"
    check("SESSION-ENDED", status == 401 and ended and no_store(headers),
          status=status, session_ended=ended, no_store=no_store(headers))


def history():
    records = zap("/JSON/core/view/messages/", baseurl=ORIGIN)["messages"]
    witnessed = {}
    count = Counter()
    unexpected = 0
    placeholders = 0
    header = re.compile(r"^X-Classroom-Check: ([A-Z0-9-]+)\s*$", re.MULTILINE | re.IGNORECASE)
    for record in records:
        # ZAP adds ancestor nodes to its site tree with an empty response or HTTP status 0.
        # Only actual HTTP responses count as witnesses for a marked transaction.
        raw_response = record["responseHeader"].splitlines()
        response_status = int(raw_response[0].split(" ")[1]) if raw_response else None
        if not response_status:
            placeholders += 1
            continue
        request = record["requestHeader"]
        match = header.search(request)
        if not match or match[1] not in TRANSACTIONS:
            unexpected += 1
            continue
        check_id = match[1]
        method, target, _ = request.splitlines()[0].split(" ", 2)
        parsed = urlsplit(target)
        path = parsed.path + ("?" + parsed.query if parsed.query else "")
        matches = ((method, path, response_status) == TRANSACTIONS[check_id]
                   and (not parsed.netloc or parsed.netloc in {"nginx", "nginx:443"}))
        count[check_id] += 1
        witnessed[check_id] = {"id": check_id, "method": method, "route": parsed.path,
                               "status": response_status, "message_id": record["id"], "matches": matches}
    complete = (unexpected == 0 and set(witnessed) == set(TRANSACTIONS)
                and all(count[key] == 1 and match["matches"] for key, match in witnessed.items()))
    write_json("zap-history.json", {"complete": complete, "unexpected": unexpected,
                                  "ignored_site_tree_placeholders": placeholders, "expected": list(TRANSACTIONS), "observed": list(witnessed.values())})


def drain():
    deadline = time.monotonic() + 45
    zero_count = 0
    samples = []
    active_samples = []
    while time.monotonic() < deadline:
        remaining = int(zap("/JSON/pscan/view/recordsToScan/")["recordsToScan"])
        active = len(zap("/JSON/pscan/view/currentTasks/")["currentTasks"])
        samples.append(remaining)
        active_samples.append(active)
        zero_count = zero_count + 1 if remaining == 0 and active == 0 else 0
        if zero_count == 3:
            return samples, active_samples
        time.sleep(1)
    raise RuntimeError("Passive queue did not drain before deadline")


def sanitize(value):
    if isinstance(value, dict):
        return {key: sanitize(item) for key, item in value.items()}
    if isinstance(value, list):
        return [sanitize(item) for item in value]
    if isinstance(value, str):
        for secret in sorted(KNOWN_SECRETS, key=lambda item: (-len(item), item)):
            if secret:
                value = value.replace(secret, "[redacted]")
        return value
    return value


if __name__ == "__main__":
    incident = None
    phase = "initialization"
    try:
        version = wait_ready()
        required(zap("/JSON/core/action/setMode/", mode="safe").get("Result") == "OK", "ZAP safe mode")
        scanners = zap("/JSON/pscan/view/scanners/")["scanners"]
        enabled = [rule for rule in scanners if str(rule.get("enabled")).lower() == "true"]
        required(enabled, "enabled passive rules")
        cert = zap("/OTHER/network/other/rootCaCert/", raw=True)
        proxy_ca = cert.decode("ascii") if b"-----BEGIN CERTIFICATE-----" in cert else cert
        proxy_tls = ssl.create_default_context(cadata=proxy_ca)
        phase = "gateway-tls"
        gateway_tls = ssl.create_default_context(cafile="/classroom/gateway-ca.crt")
        with socket.create_connection(("nginx", 443), timeout=5) as tcp:
            with gateway_tls.wrap_socket(tcp, server_hostname="127.0.0.1") as tls:
                protocol = tls.version()
        check("GATEWAY-TLS", protocol in {"TLSv1.2", "TLSv1.3"}, protocol=protocol, gateway_ca_verified=True)
        phase = "public-journey"
        public_journey()
        phase = "member-journey"
        member_journey()
        phase = "synthetic-control"
        fixture_state = "rejected" if MODE == "synthetic-fail" else "ready"
        check("VERDICT-CONTROL", fixture_state == "ready", observed_fixture_state=fixture_state)
    except Exception as error:
        incident = phase
        detail = str(error) if type(error) is RuntimeError else type(error).__name__
        print(f"{phase}: {detail}", flush=True)

    try:
        if not TRANSACTIONS:
            raise RuntimeError("No transactions reached the Gateway")
        history()
        samples, active_samples = drain()
        addons = zap("/JSON/autoupdate/view/installedAddons/")["installedAddons"]
        metadata = {
            "version": version, "safe_mode": True, "assignment_sha": ASSIGNMENT,
            "submission_sha": SUBMISSION, "passive_queue_samples": samples,
            "passive_active_samples": active_samples, "passive_rules": enabled, "addons": addons,
        }
        write_json("zap-metadata.json", metadata)
        if MODE != "synthetic-invalid":
            report = zap("/OTHER/core/other/jsonreport/")
            write_json("zap-report.json", sanitize(report))
            metadata["report_sha256"] = hashlib.sha256((OUT / "zap-report.json").read_bytes()).hexdigest()
            write_json("zap-metadata.json", metadata)
    except Exception as error:
        incident = incident or "passive-evidence"
        detail = str(error) if type(error) is RuntimeError else type(error).__name__
        print(f"passive-evidence: {detail}", flush=True)

    if incident:
        sys.exit(2)
