"""Recompute Core metrics from a Locust results directory or a ZIP without extracting it."""

import argparse
import csv
import json
import sys
from math import ceil
from pathlib import Path
from zipfile import ZipFile


def metrics(summary, samples):
    rows = [r for r in samples if r["phase"] == "measurement"]
    api = [r for r in rows if r["surface"] == "api"]
    flows = [r for r in rows if r["type"] == "FLOW"]
    ok = sorted(float(r["duration_ms"]) for r in api if not r["failure"])
    n = len(api)
    seconds = summary["phase_seconds"].get("measurement", 0)
    if not n or not seconds:
        raise ValueError(f'{summary["profile"]}: no Core measurement')
    if (len(rows) != summary["measurement_samples"] or n != summary["http_samples"]["api"]
            or round(n / seconds, 3) != summary["http_rps"]["api"]):
        raise ValueError(f'{summary["profile"]}: samples and summary disagree')

    def percentile(p):
        return ok[ceil(len(ok) * p / 100) - 1] if ok else None

    return {
        "profile": summary["profile"],
        "vu_peak": summary["ready_concurrency"]["total"]["max"],
        "seconds": round(seconds, 3),
        "requests": n,
        "errors": n - len(ok),
        "http_503": sum("HTTP 503 " in r["failure"] for r in api),
        "error_pct": round(100 * (n - len(ok)) / n, 2),
        "req_s": round(n / seconds, 3),
        "ok_s": round(len(ok) / seconds, 3),
        "p50_ok_ms": percentile(50),
        "p95_ok_ms": percentile(95),
        "flows_ok": sum(not r["failure"] for r in flows),
        "flows": len(flows),
        "result": summary["result"],
    }


def read_results(source):
    if source.is_dir():
        for path in sorted(source.rglob("summary.json")):
            yield path.relative_to(source).as_posix(), path.read_bytes(), path.with_name("samples.csv").read_bytes()
    else:
        with ZipFile(source) as archive:
            for path in sorted(archive.namelist()):
                if Path(path).name == "summary.json":
                    yield path, archive.read(path), archive.read(path[:-len("summary.json")] + "samples.csv")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    writer = None
    for path, raw, data in read_results(args.source):
        summary = json.loads(raw)
        if summary["smoke"]:
            continue
        row = {"source": path, **metrics(summary, csv.DictReader(data.decode("utf-8-sig").splitlines()))}
        if writer is None:
            writer = csv.DictWriter(sys.stdout, fieldnames=row, lineterminator="\n")
            writer.writeheader()
        writer.writerow(row)
    if writer is None:
        parser.error("no non-smoke run found")


if __name__ == "__main__":
    main()
