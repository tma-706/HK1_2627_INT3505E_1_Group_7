"""Observe fixed product journeys with ZAP on an internal Compose network."""

import http.client
import json
import os
import re
import secrets
import socket
import ssl
import sys
import time
from urllib.parse import urlencode, urlsplit

PROXY = ("127.0.0.1", 8090)
SCOPE = r"^https://nginx(?::443)?/api/v1/.*$"
CONTEXT = "classroom-gateway"


def wire(conn, method, path, headers=None, body=None):
    try:
        conn.request(method, path, body=body, headers=headers or {})
        response = conn.getresponse()
        return response.status, dict(response.headers.items()), response.read()
    finally:
        conn.close()


def zap(path, raw=False, **query):
    url = path + ("?" + urlencode(query) if query else "")
    status, _, data = wire(http.client.HTTPConnection(*PROXY, timeout=8), "GET", url,
                           {"X-ZAP-API-Key": os.environ["ZAP_API_KEY"]})
    if status != 200:
        raise RuntimeError("ZAP API error")
    return data if raw else json.loads(data)


def configure():
    version = zap("/JSON/core/view/version/")["version"]
    zap("/JSON/core/action/setMode/", mode="safe")
    zap("/JSON/context/action/newContext/", contextName=CONTEXT)
    zap("/JSON/context/action/includeInContext/", contextName=CONTEXT, regex=SCOPE)
    zap("/JSON/context/action/setContextInScope/", contextName=CONTEXT, booleanInScope="true")
    zap("/JSON/pscan/action/setScanOnlyInScope/", onlyInScope="true")
    mode = zap("/JSON/core/view/mode/")["mode"].lower()
    context = zap("/JSON/context/view/context/", contextName=CONTEXT)["context"]
    in_scope = str(zap("/JSON/pscan/view/scanOnlyInScope/")["scanOnlyInScope"]).lower()
    rules = [rule["id"] for rule in zap("/JSON/pscan/view/scanners/")["scanners"]
             if str(rule["enabled"]).lower() == "true"]
    if (mode != "safe" or in_scope != "true" or str(context["inScope"]).lower() != "true"
            or json.loads(context["includeRegexs"]) != [SCOPE] or not rules):
        raise RuntimeError("Invalid ZAP configuration")
    ca = zap("/OTHER/network/other/rootCaCert/", raw=True)
    return ssl.create_default_context(cadata=ca.decode("ascii") if b"-----BEGIN" in ca else ca), version, rules


def mail(path):
    status, _, data = wire(http.client.HTTPConnection("mailbox", 8025, timeout=5), "GET", path)
    if status != 200:
        raise RuntimeError("Resend fixture API error")
    return json.loads(data)


def verification_token(email):
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        for message in mail("/api/v1/messages?limit=20")["messages"]:
            if (message["Subject"] == "Xác thực email Campus Lost & Found"
                    and any(recipient["Address"] == email for recipient in message["To"])):
                content = mail("/api/v1/message/" + message["ID"])["Text"]
                token = re.search(r"#token=([A-Za-z0-9_-]{43})(?:\s|$)", content)
                if token:
                    return token[1]
        time.sleep(0.5)
    return None


def drain():
    samples = []
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        samples.append([int(zap("/JSON/pscan/view/recordsToScan/")["recordsToScan"]),
                        len(zap("/JSON/pscan/view/currentTasks/")["currentTasks"])])
        if samples[-3:] == [[0, 0]] * 3:
            return samples
        time.sleep(1)
    raise RuntimeError("Passive queue did not drain")


def history_matches(transactions):
    observed = {}
    for record in zap("/JSON/core/view/messages/", baseurl="https://nginx", count=100)["messages"]:
        response = record["responseHeader"].splitlines()
        if not response or int(response[0].split()[1]) == 0:
            continue
        request = record["requestHeader"]
        marker = re.search(r"^X-Classroom-Check: ([a-z-]+)\s*$", request, re.M | re.I)
        if not marker or marker[1] in observed:
            return False
        method, target, _ = request.splitlines()[0].split(" ", 2)
        parsed = urlsplit(target)
        if parsed.netloc not in ("", "nginx", "nginx:443"):
            return False
        path = parsed.path + ("?" + parsed.query if parsed.query else "")
        observed[marker[1]] = (method, path, int(response[0].split()[1]))
    return bool(observed) and observed == transactions


def passive_alerts(version, transactions):
    report = zap("/OTHER/core/other/jsonreport/")
    if report["@version"] != version or not report["site"]:
        raise RuntimeError("Missing ZAP report for the Gateway")
    routes = {(method, urlsplit(path).path): name for name, (method, path, _) in transactions.items()}
    alerts = []
    for site in report["site"]:
        if site["@host"] != "nginx" or str(site["@ssl"]).lower() != "true":
            raise RuntimeError("Unexpected report target")
        for alert in site["alerts"]:
            rule, risk, count = int(alert["pluginid"]), int(alert["riskcode"]), int(alert["count"])
            if risk not in range(4) or count <= 0 or count != len(alert["instances"]):
                raise RuntimeError("Invalid passive alert")
            checks = {routes.get((instance.get("method"), urlsplit(instance.get("uri", "")).path))
                      for instance in alert["instances"]}
            alerts.append({"rule": rule, "risk": risk, "instances": count,
                           "checks": sorted(checks - {None})})
    return alerts


def observe(revision):
    tls, version, rules = configure()
    gateway_ca = ssl.create_default_context(cafile="/classroom/gateway-ca.crt")
    with socket.create_connection(("nginx", 443), timeout=5) as tcp:
        with gateway_ca.wrap_socket(tcp, server_hostname="127.0.0.1") as gateway:
            protocol = gateway.version()
    checks, statuses, transactions = {}, {}, {}

    def request(name, method, path, expected, *, payload=None, token=None, private=False, predicate=bool):
        conn = http.client.HTTPSConnection(*PROXY, timeout=10, context=tls)
        conn.set_tunnel("nginx", 443)
        headers = {"X-Classroom-Check": name, "Accept": "application/json"}
        if payload is not None:
            headers["Content-Type"] = "application/json"
        if token:
            headers["Authorization"] = "Bearer " + token
        status, response_headers, data = wire(
            conn, method, path, headers, json.dumps(payload) if payload is not None else None)
        transactions[name] = (method, path, status)
        statuses[name] = status
        try:
            body = json.loads(data) if data else None
        except ValueError:
            body = None
        no_store = any(key.lower() == "cache-control" and "no-store" in {part.strip() for part in value.lower().split(",")}
                       for key, value in response_headers.items())
        checks[name] = status == expected and predicate(body) and (not private or no_store)
        return body if checks[name] else None

    request("public-feed", "GET", "/api/v1/posts?limit=1", 200,
            predicate=lambda body: isinstance(body, dict) and len(body.get("items", [])) == 1)
    request("public-detail", "GET", "/api/v1/posts/fixture-found-keys", 200,
            predicate=lambda body: isinstance(body, dict) and body.get("postId") == "fixture-found-keys")
    email = "staging-zap-" + secrets.token_hex(6) + "@example.test"
    credentials = {"email": email, "password": secrets.token_urlsafe(24)}
    receipt = request("register", "POST", "/api/v1/accounts", 202, payload=credentials, private=True)
    verification = verification_token(email) if receipt else None
    if verification:
        request("verify", "POST", "/api/v1/email-verifications", 204,
                payload={"token": verification}, private=True, predicate=lambda body: body is None)
    else:
        checks["verify"] = False
    session = request("login", "POST", "/api/v1/auth/sessions", 200, payload=credentials, private=True,
                      predicate=lambda body: isinstance(body, dict) and isinstance(body.get("accessToken"), str))
    if session:
        token = session["accessToken"]
        request("profile", "GET", "/api/v1/me/profile", 200, token=token, private=True)
        request("logout", "DELETE", "/api/v1/auth/sessions/current", 204, token=token, private=True,
                predicate=lambda body: body is None)
    else:
        checks.update(profile=False, logout=False)

    samples = drain()
    return {"revision": revision, "scanner_version": version, "gateway_tls": protocol, "passive_rule_count": len(rules),
            "scope": SCOPE, "queue_samples": samples, "checks": checks, "http_statuses": statuses,
            "history_complete": history_matches(transactions), "alerts": passive_alerts(version, transactions)}


if __name__ == "__main__":
    try:
        print(json.dumps(observe(sys.argv[1])))
    except Exception as error:
        # Scanner payloads can contain passwords, bearer tokens, and mail links.
        print("Passive evidence collection failed: " + type(error).__name__, file=sys.stderr)
        sys.exit(2)
