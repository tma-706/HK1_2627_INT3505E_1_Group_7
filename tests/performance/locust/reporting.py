"""Export exact measured-window statistics and raw phase evidence."""

import csv
import json
from collections import Counter, defaultdict
from html import escape
from math import ceil

from pilot import ERROR_LIMIT, PILOTS

STAT_FIELDS = ["surface", "type", "name", "samples", "successful", "failed", "failure_rate",
               "samples_per_second", "p50_ms", "p95_ms", "p99_ms", "small_sample"]
STAGE_FIELDS = [
    "stage", "kind", "target_users", "configured_rate_vu_s", "observed_rate_vu_s",
    "planned_seconds", "actual_seconds", "ready_at_seconds", "ready_start", "ready_end",
    "ready_min", "ready_max", "target_sustained", "ready_by_role", "checkpoint",
    "api_samples", "api_error_rate",
]
FLOW_FIELDS = ["stage", "flow", "started", "completed", "failed", "cancelled", "crossed_stage", "p95_ms"]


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
        quantiles = {f"p{p}_ms": times[ceil(p * len(times) / 100) - 1] for p in (50, 95, 99)}
        yield {
            "surface": surface, "type": kind, "name": name, "samples": len(group),
            "successful": len(group) - failures, "failed": failures,
            "failure_rate": round(failures / len(group), 6),
            "samples_per_second": round(len(group) / seconds, 3) if seconds else None,
            **quantiles, "small_sample": len(group) < 50,
        }


def html_table(rows, fields):
    header = "".join(f"<th>{escape(key)}</th>" for key in fields)
    body = "".join("<tr>" + "".join(f"<td>{escape(str(row[key]))}</td>" for key in fields)
                   + "</tr>" for row in rows)
    return f"<table><thead><tr>{header}</tr></thead><tbody>{body}</tbody></table>"


def stage_evidence(destination, stages, samples):
    stage_samples = defaultdict(list)
    for row in samples:
        stage_samples[row["stage"]].append(row)
    scenario, statistics, flows = [], [], []
    for stage in stages:
        name = stage["stage"]
        rows = stage_samples[name]
        scenario.append({**{field: stage.get(field, "") for field in STAGE_FIELDS},
                         "ready_by_role": json.dumps(stage.get("ready_by_role", {}))})
        statistics.extend({"stage": name, **row} for row in summary_rows(
            (row for row in rows if row["type"] != "FLOW_CANCELLED"), stage["actual_seconds"],
        ))
        journey_samples = defaultdict(list)
        for row in rows:
            if row["type"] in {"FLOW", "FLOW_CANCELLED"}:
                journey_samples[row["name"]].append(row)
        for flow, journeys in sorted(journey_samples.items()):
            finished = [row for row in journeys if row["type"] == "FLOW"]
            failed = sum(bool(row["failure"]) for row in finished)
            times = sorted(row["duration_ms"] for row in finished)
            flows.append({
                "stage": name, "flow": flow, "started": len(journeys), "completed": len(finished) - failed,
                "failed": failed, "cancelled": len(journeys) - len(finished),
                "crossed_stage": sum(row["completed_stage"] != name for row in journeys),
                "p95_ms": times[ceil(0.95 * len(times)) - 1] if times else None,
            })
    stage_stats_fields = ["stage", *STAT_FIELDS]
    write_csv(destination / "scenario.csv", scenario, STAGE_FIELDS)
    write_csv(destination / "statistics-by-stage.csv", statistics, stage_stats_fields)
    write_csv(destination / "flows-by-stage.csv", flows, FLOW_FIELDS)
    return (
        "<h2>Scenario and observed concurrency</h2>" + html_table(scenario, STAGE_FIELDS)
        + "<h2>API and journey statistics by stage</h2>" + html_table(statistics, stage_stats_fields)
        + "<h2>Journey outcomes by start stage</h2>" + html_table(flows, FLOW_FIELDS)
    )


def spike_phases(window):
    """Group measured Core requests by start stage, including both ramps in the spike."""
    stages = PILOTS["spike"].windows
    groups = (
        ("before", stages[:1], ERROR_LIMIT),
        ("during", stages[1:-1], 0.02),
        ("after", stages[-1:], ERROR_LIMIT),
    )
    counts, errors = Counter(), Counter()
    for row in window:
        if row["surface"] == "api":
            counts[row["stage"]] += 1
            errors[row["stage"]] += bool(row["failure"])
    phases = {}
    for name, windows, limit in groups:
        names = [stage.name for stage in windows]
        total = sum(counts[key] for key in names)
        failed = sum(errors[key] for key in names)
        rate = failed / total if total else None
        phases[name] = {
            "stages": names, "requests": total, "errors": failed,
            "error_rate": rate, "limit_exclusive": limit,
            "passed": rate is not None and rate < limit,
        }
    return phases


def window_failed(metadata, window, failures):
    profile = metadata["profile"]
    if profile == "spike":
        phases = spike_phases(window)
        metadata["spike_phases"] = phases
        return not all(phase["passed"] for phase in phases.values())
    if profile in {"load", "soak", "stress"}:
        api = [row for row in window if row["surface"] == "api"]
        errors = sum(bool(row["failure"]) for row in api)
        rate = errors / len(api) if api else None
        metadata["api_error_rate"] = rate
        metadata["api_error_limit_exclusive"] = ERROR_LIMIT
        return rate is None or rate >= ERROR_LIMIT
    if profile == "breaking-point":
        # Peak and recovery are evaluated separately in evaluate_breakpoint.
        return not metadata.get("capacity")
    return any(
        row["phase"] == "measurement" or (metadata.get("stages") and row["stage"] not in {"", "warmup", "drain"})
        for row in failures
    )


def export(destination, metadata, samples, concurrency):
    window = [row for row in samples if row["phase"] == "measurement"]
    duration = metadata["phase_seconds"].get("measurement", 0)
    rates = Counter(row["surface"] for row in window if row["surface"])
    counts = [row for row in concurrency if row["phase"] == "measurement"]
    keys = ["total", *metadata["target_roles"]]
    statistics = list(summary_rows(window, duration))
    failures = [{"phase": phase, "stage": stage, "name": name, "failure": reason, "count": count}
                for (phase, stage, name, reason), count in sorted(Counter(
                    (row["phase"], row["stage"], row["name"], row["failure"]) for row in samples if row["failure"]
                ).items())]
    failed_window = window_failed(metadata, window, failures)
    report = {
        **metadata, "result": "failed" if not metadata["target_sustained"] or metadata["errors"] or failed_window else "passed",
        "measurement_samples": len(window), "http_samples": dict(rates),
        "http_rps": {key: round(count / duration, 3) for key, count in rates.items()},
        "ready_concurrency": {
            key: {"min": min(row[key] for row in counts), "max": max(row[key] for row in counts)}
            for key in keys
        } if counts else {},
        "statistics": statistics, "failures": failures,
    }
    failure_fields = ["phase", "stage", "name", "failure", "count"]
    write_csv(destination / "statistics.csv", statistics, STAT_FIELDS)
    write_csv(destination / "failures.csv", failures, failure_fields)
    write_csv(destination / "samples.csv", samples,
              ["phase", "stage", "completed_stage", "surface", "type", "name", "duration_ms", "failure"])
    write_csv(destination / "concurrency.csv", concurrency, ["phase", "stage", "seconds_from_ramp", *keys])
    scenario_html = stage_evidence(destination, metadata["stages"], samples) if "stages" in metadata else ""
    (destination / "summary.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    overview = {key: value for key, value in report.items() if key not in {"statistics", "failures"}}
    title = escape(report["profile"]) + " · " + escape(report["result"])
    (destination / "report.html").write_text(
        '<!doctype html><html lang="en"><meta charset="utf-8"><title>' + title + '</title>'
        '<style>body{font:16px system-ui;margin:2rem}table{border-collapse:collapse;margin:1rem 0}'
        'th,td{padding:.45rem .7rem;border:1px solid #bbc3cb;text-align:left}'
        'thead{background:#edf2f8}pre{background:#f3f5f7;padding:1rem;overflow:auto}</style>'
        f'<h1>Locust {title}</h1><h2>Measurement</h2>'
        + html_table(statistics, STAT_FIELDS) + scenario_html + '<h2>Failure reasons by phase</h2>'
        + html_table(failures, failure_fields) + '<h2>Run settings and outcomes</h2><pre>'
        + escape(json.dumps(overview, indent=2)) + '</pre></html>',
        encoding="utf-8",
    )
    return report
