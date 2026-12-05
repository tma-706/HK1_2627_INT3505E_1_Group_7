"""Summarize runtime Gateway directory access logs without retaining raw fields."""

import json
import re
import sys
from collections import Counter


def directory_log_evidence(lines):
    route = "/api/v1/admin/accounts"
    counts = Counter()
    unexpected_format = 0
    for line in lines:
        fields = line.split()
        if not any(field.lstrip('"').startswith(route) for field in fields):
            continue
        if (len(fields) == 4 and fields[0:2] == ["GET", route]
                and fields[2] in {"200", "403"} and re.fullmatch(r"[0-9]+\.[0-9]{3}", fields[3])):
            counts[fields[2]] += 1
        else:
            # A query string or any additional field violates the path-only record.
            unexpected_format += 1
    return {"allowed_path_only": counts["200"], "denied_path_only": counts["403"],
            "unexpected_format": unexpected_format}


if __name__ == "__main__":
    json.dump(directory_log_evidence(sys.stdin), sys.stdout)
    print()
