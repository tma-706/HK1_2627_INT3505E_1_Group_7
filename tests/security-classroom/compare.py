"""Compare each stable assertion and passive alert across two clean product runs."""

import json
import sys
from pathlib import Path


def read(root, name):
    return json.loads((root / name).read_text())


def stable_checks(root):
    checks = read(root, "results.json") + read(root, "components.json")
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
    sort_alerts = lambda result: sorted(result["alerts"], key=lambda alert: alert["id"])
    if sort_alerts(a) != sort_alerts(b):
        raise SystemExit("Clean runs disagree on passive rule IDs, risk or instance counts")
    result = {"submission_sha": a["submission_sha"], "verdict": a["verdict"],
              "matching_checks": sorted(x), "matching_alerts": sort_alerts(a)}
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    compare(*(Path(arg) for arg in sys.argv[1:]))
