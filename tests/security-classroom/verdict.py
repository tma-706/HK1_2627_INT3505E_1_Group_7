"""Validate evidence before applying the classroom release gate."""

import hashlib
import json
import re
import sys
from pathlib import Path

path, mode, assignment, submission, driver_exit = sys.argv[1:]
root = Path(path)

HTTP_IDS = {
    "PUBLIC-FEED", "PUBLIC-DETAIL", "PAGE-LIMIT", "AUTH-GUEST", "REGISTER-A", "REGISTER-B",
    "VERIFY-A", "VERIFY-B", "LOGIN-A", "LOGIN-B", "PROFILE-BEFORE-B", "PROFILE-WRITE-A",
    "PROFILE-READ-A", "PROFILE-AFTER-B", "LOGOUT", "SESSION-ENDED",
    "PUBLIC-HIDDEN-DETAIL", "PUBLIC-CORS-DIFFERENT-ORIGIN",
    "LOGIN-AUTHOR", "LOGIN-ADMIN-VIEW", "DIRECTORY-MEMBER", "DIRECTORY-ADMIN-NO-GRANT", "DIRECTORY-ALLOWED",
    "QUESTION-EDIT", "CLAIM-QUESTIONS", "CLAIM-SUBMIT", "CLAIM-READ-SENDER", "CLAIM-READ-AUTHOR",
    "CLAIM-RETRY", "QUESTION-LOCK", "DRAFT-CREATE", "DRAFT-EDIT", "PUBLISH-INCOMPLETE", "PUBLISH-LOST",
    "PUBLISH-RETRY", "LOST-OWNER-LOCATION", "LOST-PUBLIC-VISIBILITY",
    "LOGIN-SPARE", "PASSWORD-SAME", "PASSWORD-CHANGE", "PASSWORD-OTHER-ENDED",
    "PASSWORD-CURRENT-KEPT", "PASSWORD-NEW-LOGIN", "PASSWORD-NEW-CURRENT",
    "RESET-REQUEST", "RESET-CONSUME", "RESET-LINK-ENDED", "RESET-SESSION-ENDED", "RESET-NEW-LOGIN",
    "LOGIN-MEMBER-GRANTED", "DIRECTORY-MEMBER-WITH-GRANT",
    "QUESTION-NONAUTHOR", "QUESTION-AFTER-DENIAL", "CLAIM-READ-UNRELATED",
    "DRAFT-NONOWNER-READ", "DRAFT-NONOWNER-EDIT", "DRAFT-OWNER-AFTER-DENIAL",
    "FOUND-DRAFT-CREATE", "MEDIA-GRANT", "MEDIA-NONOWNER-CONFIRM", "MEDIA-NONOWNER-STATUS",
    "MEDIA-OWNER-PENDING", "MEDIA-CONFIRM", "MEDIA-READY", "FOUND-ATTACH", "FOUND-QUESTION",
    "FOUND-TEXT-REVIEW", "FOUND-PUBLISH-NONOWNER", "FOUND-PUBLISH", "FOUND-PUBLIC-DETAIL",
    "CLAIM-QUOTA-CONTROL", "CLAIM-QUOTA-EXHAUSTED",
    "SESSION-UNKNOWN", "SESSION-BLOCKED", "LOGIN-UNVERIFIED", "LOGIN-BLOCKED",
    "LOGIN-PASSWORD-WRONG", "PASSWORD-WRONG", "PASSWORD-WRONG-SESSION-KEPT",
    "LOGIN-PASSWORD-SAME", "PASSWORD-SAME-SESSION-KEPT", "PASSWORD-REVOKED-SESSION", "PASSWORD-OLD-LOGIN",
}
HTTP_CHECKS = HTTP_IDS | {
    "GATEWAY-TLS", "VERDICT-CONTROL", "MEDIA-EDGE-UPLOAD", "MEDIA-EDGE-PREVIEW", "FOUND-PUBLIC-RENDITION",
    "SHARE-HTML-POLICY", "SHARE-SCRIPT-POLICY", "PRIVATE-READINESS",
}
COMPONENT_IDS = set(row[0] for row in json.loads(Path(__file__).with_name("components.json").read_text()))
STATE_EXPECTED = {
    "STATE-DIRECTORY": {"member_grant_fixture": 1, "permitted_reads": 1, "all_reads": 1},
    "STATE-CREDENTIALS": {"superseded_credential_failures": 1, "password_audits": 1, "password_notifications": 1,
                          "self_change_revocations": 2, "reset_consumptions": 1, "reset_revocations": 1},
    "STATE-PUBLICATION": {"drafts": 1, "edited_drafts": 1,
                          "all_owner_publications": 1, "linked_publications": 1,
                          "all_owner_locations": 1, "linked_locations": 1,
                          "all_owner_outbox_events": 1, "linked_outbox_events": 1},
    "STATE-FOUND-MEDIA": {"found_drafts": 1, "found_posts": 1, "owner_link_with_private_note": 1,
                          "uploads": 1, "worker_ready_upload": 1,
                          "version_matches_edge": True, "source_matches_edge": True,
                          "protected_source_and_public_rendition": 1, "verification_questions": 1,
                          "outbox_events": 1},
    "STATE-CLAIM-QUOTA": {"fixture_attempts": 3, "all_claims": 3, "all_answers": 3, "all_submission_events": 3},
    "STATE-CLAIM": {"question_revision": 1, "private_note_seeded": 1, "questions": 1, "accepted_question": 1, "claims": 1,
                    "claimant_pending": 1, "answers": 1, "events": 1, "locked_post": 1},
}
STATE_BASELINE = {key: dict.fromkeys(values, 0) for key, values in STATE_EXPECTED.items()}
STATE_BASELINE["STATE-CLAIM-QUOTA"] = STATE_EXPECTED["STATE-CLAIM-QUOTA"].copy()
STATE_BASELINE["STATE-CLAIM"].update(questions=1, private_note_seeded=1)
STATE_BASELINE["STATE-DIRECTORY"]["member_grant_fixture"] = 1
STATE_BASELINE["STATE-FOUND-MEDIA"].update(version_matches_edge=False, source_matches_edge=False)


def read(name):
    try:
        return json.loads((root / name).read_text())
    except (OSError, ValueError):
        return None


def valid_checks(checks, expected):
    return (isinstance(checks, list) and len(checks) == len(expected)
            and all(check.get("result") in {"pass", "check failed"} for check in checks)
            and {check.get("id") for check in checks} == expected)


http = read("results.json")
component = read("components.json")
history = read("zap-history.json")
meta = read("zap-metadata.json")
before = read("state-before.json")
after = read("state-after.json")
regression = read("contract-regression.json")
report = read("zap-report.json")
failures = []
missing = []
alerts = []
if not valid_checks(http, HTTP_CHECKS) or driver_exit != "0":
    missing.append("Complete HTTP and fixture results")
if not valid_checks(component, COMPONENT_IDS):
    missing.append("Complete named component assertions")
if not (history and history.get("complete") and set(history.get("expected", [])) == HTTP_IDS
        and len(history.get("observed", [])) == len(HTTP_IDS)
        and {item["id"] for item in history["observed"] if item.get("matches")} == HTTP_IDS):
    missing.append("ZAP history for every intended transaction")
if not (meta and meta.get("assignment_sha") == assignment and meta.get("submission_sha") == submission
        and str(meta.get("mode")).lower() == "safe" and meta.get("only_in_scope") and meta.get("addons")
        and meta.get("context") == {"name": "classroom-gateway", "in_scope": True,
                                    "include_regexes": [r"^https://nginx(?::443)?/api/v1/.*$"]}
        and meta.get("passive_rules")
        and meta.get("passive_queue_samples", [])[-3:] == [0, 0, 0]
        and meta.get("passive_active_samples", [])[-3:] == [0, 0, 0]):
    missing.append("ZAP mode, context, passive rules, add-ons and drained passive queue")

def media_state(record, proof):
    if not isinstance(record, dict):
        return None
    result = dict(record)
    for field, match_key in [("version", "version_matches_edge"), ("source", "source_matches_edge")]:
        digest = result.pop(field + "_digest", None)
        result[match_key] = isinstance(digest, str) and digest == proof.get(field + "_sha256")
    return result


media = read("media-proof.json")
if not (isinstance(media, dict) and set(media) == {"source_sha256", "version_sha256"}
        and all(isinstance(value, str) and re.fullmatch("[0-9a-f]{64}", value) for value in media.values())):
    missing.append("Source and version witnesses from the isolated media edge")
    media = {}
state = []
for check_id, expected in STATE_EXPECTED.items():
    initial = before.get(check_id) if isinstance(before, dict) else None
    observed = after.get(check_id) if isinstance(after, dict) else None
    if check_id == "STATE-FOUND-MEDIA":
        initial, observed = media_state(initial, media), media_state(observed, media)
    if initial != STATE_BASELINE[check_id] or not isinstance(observed, dict) or observed.keys() != expected.keys():
        status = "invalid"
        missing.append(check_id + " requires a verified initial and final database witness")
    else:
        status = "pass" if observed == expected else "check failed"
    state.append({"id": check_id, "result": status, "before": initial, "after": observed, "expected": expected})
credential_defaults = {
    "fixture_password_preserved": True, "verified": True, "moderation_active": False,
    "sessions": 0, "revoked_sessions": 0, "login_failures": 0, "change_failures": 0,
    "change_locked": False, "change_audits": 0, "change_mail_jobs": 0,
}
credential_transitions = {
    "STATE-UNVERIFIED-LOGIN": ({"verified": False}, {}),
    "STATE-BLOCKED-SESSIONS": ({"moderation_active": True, "sessions": 1}, {}),
    "STATE-WRONG-PASSWORD": ({}, {"sessions": 1, "change_failures": 1}),
    "STATE-SAME-PASSWORD": ({}, {"sessions": 1}),
    "STATE-REVOKED-PASSWORD": ({"sessions": 1, "revoked_sessions": 1}, {}),
}
credential_before = read("credential-state-before.json")
credential_after = read("credential-state-after.json")
for check_id, (baseline, changes) in credential_transitions.items():
    initial = credential_before.get(check_id) if isinstance(credential_before, dict) else None
    observed = credential_after.get(check_id) if isinstance(credential_after, dict) else None
    expected_initial = {**credential_defaults, **baseline}
    expected = {**expected_initial, **changes}
    normalized = (isinstance(observed, dict) and observed.keys() == expected.keys()
                  and all(type(observed[key]) is type(value) for key, value in expected.items()))
    if initial != expected_initial or not normalized:
        status = "invalid"
        missing.append(check_id + " requires complete credential state and the expected starting fixture")
    else:
        status = "pass" if observed == expected else "check failed"
    state.append({"id": check_id, "result": status, "before": initial, "after": observed, "expected": expected})
gateway_log = read("gateway-log.json")
expected_log = {"allowed_path_only": 1, "denied_path_only": 3, "unexpected_format": 0}
if (not isinstance(gateway_log, dict) or gateway_log.keys() != expected_log.keys()
        or not all(type(count) is int and count >= 0 for count in gateway_log.values())
        or sum(gateway_log.values()) < 4):
    status = "invalid"
    missing.append("Gateway access log for the four directory lookup transactions")
else:
    status = "pass" if gateway_log == expected_log else "check failed"
state.append({"id": "DIRECTORY-LOG-PATH-ONLY", "result": status,
              "observed": gateway_log, "expected": expected_log})
# Concrete authorization expectations are declared in database-access.sql.
database_access_ids = {
    "READER-PUBLIC-POST-ID", "READER-NO-PRIVATE-NOTE", "READER-NO-POST-WRITES", "READER-NO-IDENTITY-ACCOUNTS",
    "IDENTITY-PROFILE-NAME-WRITE", "IDENTITY-NO-PROFILE-OWNER-WRITE",
    "IDENTITY-SESSION-REVOCATION", "IDENTITY-NO-SESSION-OWNER-WRITE",
    "WORKER-EMAIL-READ", "WORKER-NO-PASSWORD-HASH", "WORKER-RENDITION-WRITE", "WORKER-NO-UPLOAD-OWNER-WRITE",
    "AUDITOR-AUDIT-READ", "AUDITOR-NO-AUDIT-WRITE", "APPLICATION-ROLES-UNPRIVILEGED",
}
database_access = read("database-access.json")
if (not isinstance(database_access, list) or len(database_access) != len(database_access_ids)
        or not all(isinstance(item, dict) and set(item) == {"id", "observed", "expected"}
                   and isinstance(item["id"], str) and type(item["observed"]) is bool
                   and type(item["expected"]) is bool for item in database_access)
        or {item["id"] for item in database_access} != database_access_ids):
    missing.append("Complete effective PostgreSQL privilege evidence")
else:
    for item in database_access:
        status = "pass" if item["observed"] == item["expected"] else "check failed"
        state.append({**item, "result": status})
(root / "state-results.json").write_text(json.dumps(state, indent=2) + "\n")
if regression != {"directory_log_accepts_path_only_and_detects_query": True,
                  "directory_log_requires_millisecond_duration": True,
                  "valid_claim_accepted": True, "empty_claim_answers_rejected": True,
                  "extra_claim_answer_field_rejected": True, "valid_fixture": True, "missing_required_rejected": True,
                  "undeclared_property_rejected": True, "nested_property_rejected": True}:
    missing.append("Response contract and Gateway log regression evidence")
try:
    if not meta or report["@version"] != meta["version"] or not isinstance(report["site"], list):
        raise ValueError("Report schema or version")
    if hashlib.sha256((root / "zap-report.json").read_bytes()).hexdigest() != meta["report_sha256"]:
        raise ValueError("Report digest")
    for site in report["site"]:
        if site["@host"] != "nginx" or str(site["@ssl"]).lower() != "true":
            raise ValueError("Unexpected report target")
        for alert in site["alerts"]:
            risk = int(alert["riskcode"])
            if risk not in range(4) or int(alert["count"]) != len(alert["instances"]):
                raise ValueError("Malformed alert")
            alerts.append({"id": alert["pluginid"], "risk": risk, "instances": int(alert["count"])})
except (OSError, KeyError, TypeError, ValueError):
    missing.append("ZAP report missing, malformed or inconsistent with its captured digest")

for item in (http or []) + (component or []) + state:
    if item.get("result") == "check failed":
        failures.append(item["id"])
for alert in alerts:
    if alert["risk"] >= 3:
        failures.append(f"ZAP-{alert['id']}")

if missing:
    verdict, exit_code = "invalid", 2
    reason = "; ".join(missing)
elif failures:
    verdict, exit_code = "check failed", 1
    reason = "Blocking assertions or passive alerts: " + ", ".join(failures)
else:
    verdict, exit_code = "pass", 0
    reason = "Complete evidence and all blocking checks passed"

summary = {
    "assignment_sha": assignment, "submission_sha": submission, "mode": mode,
    "verdict": verdict, "reason": reason, "missing": missing, "failures": failures, "alerts": alerts,
}
(root / "verdict.json").write_text(json.dumps(summary, indent=2) + "\n")
sys.exit(exit_code)
