"""Export exact measured-window statistics and raw phase evidence."""

import csv
import json
from collections import Counter, defaultdict
from html import escape
from math import ceil


def write_csv(path, rows, fields):
    with path.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def summary_rows(samples, seconds):
    groups = defaultdict(list)
    for row in samples:
        groups[row["surface"], row["type"], row["name"]].append(row)
    for (surface, kind, name), group in sorted(groups.items()):
        times = sorted(row["duration_ms"] for row in group)
        failures = sum(bool(row["failure"]) for row in group)
        yield {
            "surface": surface, "type": kind, "name": name, "samples": len(group),
            "successful": len(group) - failures, "failed": failures,
            "samples_per_second": round(len(group) / seconds, 3) if seconds else None,
            "p95_ms": times[ceil(0.95 * len(times)) - 1],
        }


def html_table(rows, fields):
    header = "".join(f"<th>{escape(key)}</th>" for key in fields)
    body = "".join("<tr>" + "".join(f"<td>{escape(str(row[key]))}</td>" for key in fields)
                   + "</tr>" for row in rows)
    return f"<table><thead><tr>{header}</tr></thead><tbody>{body}</tbody></table>"


def export(destination, metadata, samples, concurrency):
    window = [row for row in samples if row["phase"] == "measurement"]
    duration = metadata["phase_seconds"].get("measurement", 0)
    rates = Counter(row["surface"] for row in window if row["surface"])
    counts = [row for row in concurrency if row["phase"] == "measurement"]
    keys = ["total", *metadata["target_roles"]]
    statistics = list(summary_rows(window, duration))
    failures = [{"phase": phase, "name": name, "failure": reason, "count": count}
                for (phase, name, reason), count in sorted(Counter(
                    (row["phase"], row["name"], row["failure"]) for row in samples if row["failure"]
                ).items())]
    failed_window = any(row["phase"] == "measurement" for row in failures)
    report = {
        **metadata, "result": "failed" if metadata["errors"] or failed_window else "passed",
        "measurement_samples": len(window), "http_samples": dict(rates),
        "http_rps": {key: round(count / duration, 3) for key, count in rates.items()},
        "ready_concurrency": {
            key: {"min": min(row[key] for row in counts), "max": max(row[key] for row in counts)}
            for key in keys
        } if counts else {},
        "statistics": statistics, "failures": failures,
    }
    stat_fields = ["surface", "type", "name", "samples", "successful", "failed", "samples_per_second", "p95_ms"]
    failure_fields = ["phase", "name", "failure", "count"]
    write_csv(destination / "statistics.csv", statistics, stat_fields)
    write_csv(destination / "failures.csv", failures, failure_fields)
    write_csv(destination / "samples.csv", samples,
              ["phase", "surface", "type", "name", "duration_ms", "failure"])
    write_csv(destination / "concurrency.csv", concurrency, ["phase", "seconds_from_ramp", *keys])
    (destination / "summary.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    overview = {key: value for key, value in report.items() if key not in {"statistics", "failures"}}
    title = escape(report["profile"]) + " · " + escape(report["result"])
    (destination / "report.html").write_text(
        '<!doctype html><html lang="en"><meta charset="utf-8"><title>' + title + '</title>'
        '<style>body{font:16px system-ui;margin:2rem}table{border-collapse:collapse;margin:1rem 0}'
        'th,td{padding:.45rem .7rem;border:1px solid #bbc3cb;text-align:left}'
        'thead{background:#edf2f8}pre{background:#f3f5f7;padding:1rem;overflow:auto}</style>'
        f'<h1>Locust {title}</h1><h2>Measurement</h2>'
        + html_table(statistics, stat_fields) + '<h2>Failure reasons by phase</h2>'
        + html_table(failures, failure_fields) + '<h2>Run settings and outcomes</h2><pre>'
        + escape(json.dumps(overview, indent=2)) + '</pre></html>',
        encoding="utf-8",
    )
    return report
