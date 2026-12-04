"""Compare each stable assertion and passive alert across two clean product runs."""

import json
import sys
from pathlib import Path


def read(root, name):
    return json.loads((root / name).read_text())


def stable_checks(root):
    checks = read(root, "results.json") + read(root, "components.json") + read(root, "state-results.json")
    return {item["id"]: item for item in checks}


def compare(left, right):
    a, b = (read(root, "verdict.json") for root in (left, right))
    if a["verdict"] == "invalid" or b["verdict"] == "invalid":
        raise SystemExit("Two valid clean runs are required for comparison")
    for key in ("assignment_sha", "submission_sha", "mode", "verdict", "failures"):
        if a[key] != b[key]:
            raise SystemExit("Clean runs disagree on " + key)
    x, y = (stable_checks(root) for root in (left, right))
    changed = {key for key in x.keys() | y.keys() if x.get(key) != y.get(key)}
    if changed:
        raise SystemExit("Clean runs differ on " + ", ".join(sorted(changed)))
    if read(left, "contract-regression.json") != read(right, "contract-regression.json"):
        raise SystemExit("Clean runs disagree on public contract regression outcomes")
    alert_runs = []
    for run in (a, b):
        counts = {}
        for alert in run["alerts"]:
            key = (alert["id"], alert["risk"])
            counts[key] = counts.get(key, 0) + alert["instances"]
        alert_runs.append(counts)
    first_alerts, second_alerts = alert_runs
    if first_alerts.keys() != second_alerts.keys():
        raise SystemExit("Clean runs disagree on passive rule IDs or risk")
    result = {
        "submission_sha": a["submission_sha"], "verdict": a["verdict"],
        "matching_checks": sorted(x),
        "alert_types": [
            {"id": rule_id, "risk": risk, "product_a_instances": first_alerts[rule_id, risk],
             "product_b_instances": second_alerts[rule_id, risk]}
            for rule_id, risk in sorted(first_alerts)
        ],
    }
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    compare(*(Path(arg) for arg in sys.argv[1:]))
