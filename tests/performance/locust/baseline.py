"""Short diagnostic profiles, separate from the five graded pilots."""

DISCOVERY_CHECKS = {"discovery-1": 1, "discovery-3": 3}
MIXED_CHECKS = {"check-5": 5, "check-10": 10, "check-25": 25}
BASELINE = (*DISCOVERY_CHECKS, *MIXED_CHECKS)
CHECK_SECONDS = 120
