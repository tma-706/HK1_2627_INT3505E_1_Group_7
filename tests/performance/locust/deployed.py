"""Dispatch the same regression cases sequentially on one isolated deployment."""
import os
from pathlib import Path
import subprocess
import sys

from baseline import BASELINE
from pilot import PILOTS
from run import SMOKES

SUITE = Path(__file__).resolve().parent
SMOKE = tuple("smoke-" + case for case in SMOKES)
GROUPS = {"pilots": tuple(PILOTS), "baseline": BASELINE, "smoke": SMOKE,
          "all": SMOKE + tuple(PILOTS) + BASELINE}


def cases(profile):
    if profile in GROUPS:
        return GROUPS[profile]
    if profile in GROUPS["all"]:
        return (profile,)
    raise ValueError("Unsupported performance profile")


def main():
    selected = cases(sys.argv[1])
    if os.environ.get("LF_PERF_MODE") != "deployed":
        raise SystemExit("Requires deployed mode")
    required = ["LF_PERF_CORE", "PGHOST", "PGUSER", "PGPASSWORD", "PGSSLROOTCERT"]
    if {"smoke-account", "smoke-google"}.intersection(selected):
        required.append("LF_PERF_MAILBOX")
    missing = [key for key in required if not os.getenv(key)]
    if missing:
        raise SystemExit("Missing environment settings: " + ", ".join(missing))
    for name in selected:
        command = [sys.executable, str(SUITE / "locustfile.py"), name, "evidence/locust-deployed/" + name]
        status = subprocess.run(command).returncode
        if status:
            return status
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
