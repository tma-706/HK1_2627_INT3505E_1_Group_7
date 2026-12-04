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
from urllib.parse import quote, quote_plus, urlencode, urlsplit

from public_contract import PublicContract

MODE, ASSIGNMENT, SUBMISSION = sys.argv[1:]
OUT = Path("/tmp/classroom")
OUT.mkdir(mode=0o700)
PROXY = ("127.0.0.1", 8090)
ORIGIN = "https://nginx"
API_KEY = os.environ["ZAP_API_KEY"]
PASSWORD = secrets.token_urlsafe(24)
ADMIN_PASSWORD = os.environ["CLASSROOM_ADMIN_PASSWORD"]
PRIVATE_NOTE = "classroom-private-note-sentinel"
SCOPE_NAME = "classroom-gateway"
SCOPE_REGEX = r"^https://nginx(?::443)?/api/v1/.*$"
CONTRACT = PublicContract("/tmp/classroom-contract")
KNOWN_SECRETS = {API_KEY, PASSWORD, ADMIN_PASSWORD, PRIVATE_NOTE,
                 "classroom-author@example.test", "classroom-admin-view@example.test"}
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


def verification_token(email, subject="Xác thực email Campus Lost & Found"):
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        for message in mailbox("/api/v1/messages?limit=20")["messages"]:
            if message["Subject"] == subject and any(recipient["Address"] == email for recipient in message["To"]):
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
    contract_issues = CONTRACT.problems(body, "PublicPostPage")
    feed_ok = visible_ids == expected and len(items) == len(expected)
    note_absent = PRIVATE_NOTE not in json.dumps(body)
    origin_ok = headers.get("access-control-allow-origin") == "http://127.0.0.1:5173"
    check("PUBLIC-FEED", status == 200 and feed_ok and no_store(headers) and origin_ok
          and not contract_issues and note_absent, status=status, count=len(items),
          fixture_projection=feed_ok, no_store=no_store(headers), cors=origin_ok,
          contract_issues=contract_issues, private_note_absent=note_absent)

    status, headers, body = gateway("PUBLIC-DETAIL", "GET", f"/api/v1/posts/{fixture}")
    contract_issues = CONTRACT.problems(body, "PublicPost")
    shape_ok = isinstance(body, dict) and body.get("postId") == fixture and not contract_issues
    note_absent = PRIVATE_NOTE not in json.dumps(body)
    check("PUBLIC-DETAIL", status == 200 and no_store(headers) and shape_ok and note_absent,
          status=status, no_store=no_store(headers), public_contract=shape_ok,
          contract_issues=contract_issues, private_note_absent=note_absent)

    status, headers, body = gateway("PUBLIC-HIDDEN-DETAIL", "GET", "/api/v1/posts/fixture-hidden-keys")
    hidden = missing_public_post(body)
    outcome("PUBLIC-HIDDEN-DETAIL", status, headers, 404, hidden, hidden_post_excluded=hidden)

    status, headers, _ = gateway("PUBLIC-CORS-DIFFERENT-ORIGIN", "GET", "/api/v1/posts?limit=50",
                                 headers={"Origin": "https://other-classroom.example.test"})
    closed = "access-control-allow-origin" not in headers and "origin" in headers.get("vary", "").lower()
    outcome("PUBLIC-CORS-DIFFERENT-ORIGIN", status, headers, 200, closed, cors_not_granted=closed)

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

    author = directory_journey(first)
    claim_journey(author, second)
    publication_journey(first)
    credential_journey(first, second)

    status, headers, _ = gateway("LOGOUT", "DELETE", "/api/v1/auth/sessions/current", token=first[0])
    check("LOGOUT", status == 204 and no_store(headers), status=status, no_store=no_store(headers))
    status, headers, body = gateway("SESSION-ENDED", "GET", "/api/v1/auth/sessions/current", token=first[0])
    ended = isinstance(body, dict) and body.get("code") == "SESSION_INVALID"
    check("SESSION-ENDED", status == 401 and ended and no_store(headers),
          status=status, session_ended=ended, no_store=no_store(headers))


def outcome(check_id, status, headers, expected, accepted, **signals):
    check(check_id, status == expected and no_store(headers) and accepted,
          status=status, no_store=no_store(headers), **signals)


def problem_code(body, code):
    return isinstance(body, dict) and body.get("code") == code


def missing_public_post(body):
    return (problem_code(body, "RESOURCE_NOT_FOUND")
            and set(body) == {"type", "title", "status", "code"} and body["status"] == 404)


def login(check_id, email, password, expected_role, expected_account=None):
    status, headers, body = gateway(check_id, "POST", "/api/v1/auth/sessions",
                                    data={"email": email, "password": password})
    token = body.get("accessToken") if isinstance(body, dict) else None
    account = body.get("accountId") if isinstance(body, dict) else None
    usable = isinstance(token, str) and bool(re.fullmatch(r"[A-Za-z0-9_-]{43}", token))
    scoped = (usable and isinstance(account, str) and body.get("role") == expected_role
              and body.get("tokenType") == "Bearer"
              and (expected_account is None or account == expected_account))
    outcome(check_id, status, headers, 200, scoped, scoped_session=scoped)
    if usable and isinstance(account, str):
        KNOWN_SECRETS.update([token, account])
        return token, account, email
    return None


def directory_journey(first):
    author = login("LOGIN-AUTHOR", "classroom-author@example.test", ADMIN_PASSWORD, "admin")
    viewer = login("LOGIN-ADMIN-VIEW", "classroom-admin-view@example.test", ADMIN_PASSWORD, "admin")
    path = "/api/v1/admin/accounts?" + urlencode({"q": first[2], "limit": 1})
    for label, actor in [("MEMBER", first), ("ADMIN-NO-GRANT", viewer), ("ALLOWED", author)]:
        if actor is None:
            continue
        check_id = "DIRECTORY-" + label
        status, headers, body = gateway(check_id, "GET", path, token=actor[0])
        if label != "ALLOWED":
            denied = problem_code(body, "FORBIDDEN") and "items" not in body
            outcome(check_id, status, headers, 403, denied, directory_data_absent=denied)
            continue
        expected = {"accountId": first[1], "email": first[2], "role": "member",
                    "displayName": "Classroom fixture owner", "status": "active"}
        scoped = body == {"items": [expected], "nextCursor": None}
        outcome(check_id, status, headers, 200, scoped, scoped_directory_result=scoped)
    return author


def claim_journey(author, claimant):
    path = "/api/v1/posts/fixture-found-keys"
    question = "What color is the label on the key ring?"
    edit = {"questions": [question]}
    if author is not None:
        status, headers, body = gateway("QUESTION-EDIT", "PUT", path + "/verification-questions",
                                        token=author[0], data=edit)
        updated = question_snapshot(body)
        outcome("QUESTION-EDIT", status, headers, 200, updated is not None and updated["text"] == question,
                question_replaced=updated is not None and updated["text"] == question)
    status, headers, body = gateway("CLAIM-QUESTIONS", "GET", path + "/claim-questions", token=claimant[0])
    current = question_snapshot(body)
    accessible = current is not None and current["text"] == question
    outcome("CLAIM-QUESTIONS", status, headers, 200, accessible, current_question_visible=accessible)
    if current is None:
        return
    answer = "The label is green."
    answers = [{"questionId": current["questionId"], "answer": answer}]
    KNOWN_SECRETS.update([current["questionId"], answer])
    data = {"answers": answers}
    status, headers, body = gateway("CLAIM-SUBMIT", "POST", path + "/claims", token=claimant[0], data=data)
    claim = body.get("claimId") if isinstance(body, dict) else None
    claim_ready = (is_uuid(claim) and body.get("status") == "pending" and body.get("answers") == answers
                   and headers.get("location") == f"{path}/claims/{claim}")
    outcome("CLAIM-SUBMIT", status, headers, 201, claim_ready, pending_claim=claim_ready)
    if is_uuid(claim):
        KNOWN_SECRETS.add(claim)
        for label, actor in [("SENDER", claimant), ("AUTHOR", author)]:
            if actor is None:
                continue
            check_id = "CLAIM-READ-" + label
            status, headers, view = gateway(check_id, "GET", f"{path}/claims/{claim}", token=actor[0])
            matches = (isinstance(view, dict) and view.get("claimId") == claim
                       and view.get("status") == "pending" and view.get("answers") == answers)
            outcome(check_id, status, headers, 200, matches, participant_view=matches)

    status, headers, body = gateway("CLAIM-RETRY", "POST", path + "/claims", token=claimant[0], data=data)
    denied = problem_code(body, "ACTIVE_CLAIM_OR_POST_UNAVAILABLE")
    outcome("CLAIM-RETRY", status, headers, 409, denied, existing_claim_blocks_retry=denied)
    if author is not None:
        status, headers, body = gateway("QUESTION-LOCK", "PUT", path + "/verification-questions",
                                        token=author[0], data={"questions": ["What is the shape of the key ring?"]})
        locked = problem_code(body, "VERIFICATION_QUESTIONS_LOCKED")
        outcome("QUESTION-LOCK", status, headers, 409, locked, claim_locks_questions=locked)


def question_snapshot(data):
    items = data.get("questions") if isinstance(data, dict) else None
    if isinstance(items, list) and len(items) == 1:
        item = items[0]
        if isinstance(item, dict) and is_uuid(item.get("questionId")) and isinstance(item.get("text"), str):
            return item
    return None


def is_uuid(value):
    return isinstance(value, str) and bool(re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", value))


def publication_journey(member):
    post = {"type": "lost", "title": "Classroom lost draft",
            "description": "A synthetic notebook was last seen near the library.",
            "occurredAt": "2026-11-24T05:00:00Z"}
    status, headers, body = gateway("DRAFT-CREATE", "POST", "/api/v1/post-drafts", token=member[0], data=post)
    draft = body.get("draftId") if isinstance(body, dict) else None
    valid = is_uuid(draft) and body.get("title") == post["title"] and body.get("location") is None
    outcome("DRAFT-CREATE", status, headers, 201, valid, private_draft_created=valid)
    if not is_uuid(draft):
        return
    KNOWN_SECRETS.add(draft)
    path = f"/api/v1/post-drafts/{draft}"
    status, headers, body = gateway("PUBLISH-INCOMPLETE", "POST", path + "/publications", token=member[0], data={})
    missing = (problem_code(body, "BUSINESS_RULE_VIOLATION")
               and any(error.get("code") == "LOCATION_REQUIRED" for error in body.get("errors", [])))
    outcome("PUBLISH-INCOMPLETE", status, headers, 422, missing, missing_location_rejected=missing)

    circle = {"kind": "circle", "center": {"latitude": 21.037, "longitude": 105.782}, "radiusM": 60}
    title = "Classroom lost notebook"
    status, headers, body = gateway("DRAFT-EDIT", "PATCH", path, token=member[0],
                                    data={"title": title, "location": circle})
    edited = isinstance(body, dict) and body.get("title") == title and body.get("location") == circle
    outcome("DRAFT-EDIT", status, headers, 200, edited, owner_edit_visible=edited)
    status, headers, body = gateway("PUBLISH-LOST", "POST", path + "/publications", token=member[0], data={})
    post_id = body.get("postId") if isinstance(body, dict) else None
    published = (is_uuid(post_id) and body.get("type") == "lost" and body.get("title") == title
                 and headers.get("location") == f"/api/v1/me/posts/{post_id}")
    outcome("PUBLISH-LOST", status, headers, 201, published, owner_publication_created=published)
    status, headers, body = gateway("PUBLISH-RETRY", "POST", path + "/publications", token=member[0], data={})
    closed = problem_code(body, "STATE_CONFLICT")
    outcome("PUBLISH-RETRY", status, headers, 409, closed, draft_cannot_publish_twice=closed)
    if is_uuid(post_id):
        KNOWN_SECRETS.add(post_id)
        status, headers, body = gateway("LOST-OWNER-LOCATION", "GET", f"/api/v1/me/posts/{post_id}/location",
                                        token=member[0])
        view = body == {"location": circle}
        outcome("LOST-OWNER-LOCATION", status, headers, 200, view, owner_location_visible=view)
        status, headers, body = gateway("LOST-PUBLIC-VISIBILITY", "GET", f"/api/v1/posts/{post_id}")
        hidden = missing_public_post(body)
        outcome("LOST-PUBLIC-VISIBILITY", status, headers, 404, hidden, private_lost_post_excluded=hidden)


def credential_journey(owner, claimant):
    replacement = secrets.token_urlsafe(24)
    reset_password = secrets.token_urlsafe(24)
    KNOWN_SECRETS.update([replacement, reset_password])
    other_session = login("LOGIN-SPARE", owner[2], PASSWORD, "member", owner[1])
    endpoint = "/api/v1/me/password"
    status, headers, body = gateway("PASSWORD-SAME", "PUT", endpoint, token=owner[0],
                                    data={"currentPassword": PASSWORD, "newPassword": PASSWORD})
    refused = (problem_code(body, "BUSINESS_RULE_VIOLATION")
               and any(error.get("code") == "SAME_PASSWORD" for error in body.get("errors", [])))
    outcome("PASSWORD-SAME", status, headers, 422, refused, unchanged_password_rejected=refused)
    status, headers, body = gateway("PASSWORD-CHANGE", "PUT", endpoint, token=owner[0],
                                    data={"currentPassword": PASSWORD, "newPassword": replacement})
    outcome("PASSWORD-CHANGE", status, headers, 204, body is None, empty_response=body is None)
    if other_session is not None:
        verify_session("PASSWORD-OTHER-ENDED", other_session, False)
    verify_session("PASSWORD-CURRENT-KEPT", owner, True)
    current = login("PASSWORD-NEW-LOGIN", owner[2], replacement, "member", owner[1])
    if current is not None:
        verify_session("PASSWORD-NEW-CURRENT", current, True)

    status, headers, body = gateway("RESET-REQUEST", "POST", "/api/v1/password-reset-requests",
                                    data={"email": claimant[2]})
    receipt = isinstance(body, dict) and set(body) == {"receivedAt", "requestId", "status"}
    outcome("RESET-REQUEST", status, headers, 202, receipt, private_receipt=receipt)
    if status != 202 or not receipt:
        return
    KNOWN_SECRETS.add(body["requestId"])
    link = verification_token(claimant[2], subject="Đặt lại mật khẩu Campus Lost & Found")
    data = {"token": link, "newPassword": reset_password}
    status, headers, body = gateway("RESET-CONSUME", "POST", "/api/v1/password-resets", data=data)
    outcome("RESET-CONSUME", status, headers, 204, body is None, empty_response=body is None)
    status, headers, body = gateway("RESET-LINK-ENDED", "POST", "/api/v1/password-resets", data=data)
    ended = problem_code(body, "LINK_NO_LONGER_VALID")
    outcome("RESET-LINK-ENDED", status, headers, 410, ended, consumed_link_rejected=ended)
    verify_session("RESET-SESSION-ENDED", claimant, False)
    login("RESET-NEW-LOGIN", claimant[2], reset_password, "member", claimant[1])


def verify_session(check_id, actor, active):
    status, headers, body = gateway(check_id, "GET", "/api/v1/auth/sessions/current", token=actor[0])
    expected = 200 if active else 401
    matches = (isinstance(body, dict) and body.get("accountId") == actor[1]
               and body.get("role") == "member" and "accessToken" not in body
               if active else problem_code(body, "SESSION_INVALID"))
    outcome(check_id, status, headers, expected, matches, session_state_matches=matches)


def history():
    records = zap("/JSON/core/view/messages/", baseurl=ORIGIN, count=200)["messages"]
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
        response_headers = dict((name.lower(), value.strip()) for name, value in
                                (line.split(":", 1) for line in raw_response[1:] if ":" in line))
        witnessed[check_id] = {
            "id": check_id, "method": method, "route": sanitize(parsed.path),
            "status": response_status, "message_id": record["id"], "matches": matches,
            "response_policy": {
                "hsts_present": "strict-transport-security" in response_headers,
                "nosniff": response_headers.get("x-content-type-options", "").lower() == "nosniff",
                "server_version_disclosed": bool(re.search(r"\d", response_headers.get("server", ""))),
                "no_store": no_store(response_headers),
            },
        }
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
        variants = {form for secret in KNOWN_SECRETS if secret
                    for form in (secret, quote(secret, safe=""), quote_plus(secret, safe=""))}
        for form in sorted(variants, key=lambda item: (-len(item), item)):
            value = value.replace(form, "[redacted]")
        return value
    return value


if __name__ == "__main__":
    incident = None
    phase = "initialization"
    try:
        version = wait_ready()
        required(zap("/JSON/core/action/setMode/", mode="safe").get("Result") == "OK", "ZAP safe mode")
        required(zap("/JSON/context/action/newContext/", contextName=SCOPE_NAME).get("contextId"),
                 "ZAP context")
        for path, parameters in [
            ("/JSON/context/action/includeInContext/", {"contextName": SCOPE_NAME, "regex": SCOPE_REGEX}),
            ("/JSON/context/action/setContextInScope/", {"contextName": SCOPE_NAME, "booleanInScope": "true"}),
            ("/JSON/pscan/action/setScanOnlyInScope/", {"onlyInScope": "true"}),
        ]:
            required(zap(path, **parameters).get("Result") == "OK", "ZAP passive scope")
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
        actual_mode = zap("/JSON/core/view/mode/")["mode"]
        only_scope = zap("/JSON/pscan/view/scanOnlyInScope/")["scanOnlyInScope"]
        context = zap("/JSON/context/view/context/", contextName=SCOPE_NAME)["context"]
        metadata = {
            "version": version, "mode": actual_mode, "only_in_scope": str(only_scope).lower() == "true",
            "context": {"name": context["name"], "in_scope": str(context["inScope"]).lower() == "true",
                        "include_regexes": json.loads(context["includeRegexs"])},
            "assignment_sha": ASSIGNMENT,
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
