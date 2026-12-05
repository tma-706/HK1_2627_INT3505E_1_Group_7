"""Evaluate the same evidence format for the product and classroom controls."""

import json
import sys
from pathlib import Path

EXPECTED = {"public-feed", "public-detail", "register", "verify", "login", "profile", "logout"}
RISKS = {"info": 0, "low": 1, "medium": 2, "high": 3}


def evaluate(evidence, revision, policy):
    if not isinstance(evidence, dict) or evidence.get("revision") != revision:
        return "missing_evidence"
    checks = evidence.get("checks")
    alerts = evidence.get("alerts")
    if (not isinstance(checks, dict) or checks.keys() != EXPECTED
            or not all(type(value) is bool for value in checks.values())
            or evidence.get("history_complete") is not True
            or not isinstance(alerts, list)
            or not all(isinstance(alert, dict) and type(alert.get("risk")) is int
                       and alert["risk"] in RISKS.values() for alert in alerts)):
        return "missing_evidence"
    if not all(checks.values()):
        return "test_failure"
    if policy not in (*RISKS, "report-only"):
        return "policy_pending"
    if policy in RISKS and any(alert["risk"] >= RISKS[policy] for alert in alerts):
        return "policy_failure"
    return "pass"


def main(mode, revision, report, policy):
    if mode == "product":
        try:
            evidence = json.loads(Path(report).read_text())
        except (OSError, ValueError):
            evidence = None
    else:
        # Exercise the verdict path with fictional input and no application traffic.
        evidence = {"revision": revision, "history_complete": True,
                    "checks": dict.fromkeys(EXPECTED, True), "alerts": []}
        if mode == "synthetic-fail":
            evidence["checks"]["public-feed"] = False
        elif mode == "synthetic-invalid":
            del evidence["alerts"]
        else:
            raise SystemExit("Unknown classroom mode")
    result = evaluate(evidence, revision, policy)
    print(json.dumps({"revision": revision, "mode": mode, "result": result}))
    return {"pass": 0, "test_failure": 1, "missing_evidence": 2,
            "policy_pending": 3, "policy_failure": 4}[result]


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:]))
