"""Build a self-contained index from every completed GitHub Actions matrix job."""
import csv
import json
import os
import sys
from html import escape
from pathlib import Path

from recompute import metrics
from run import PILOTS, SMOKES
from baseline import BASELINE


def main(root, profile=None):
    sha = os.environ["GITHUB_SHA"]
    reports = {}
    missing = []
    for file in root.glob("locust-*/*/summary.json"):
        data = json.loads(file.read_bytes())
        name = data["profile"]
        if data["revision"]["head"] != sha or name in reports or name != file.parent.name:
            raise ValueError(f"Unexpected revision or profile in {file}")
        reports[name] = (file.parent, data)

    smoke = ["smoke-" + name for name in SMOKES]
    selected = (*PILOTS, *BASELINE, *smoke)
    title = "Test Performance Sprint 3"
    if profile:
        from deployed import cases
        selected = cases(profile)
        smoke = [name for name in selected if name.startswith("smoke-")]
        title = "Deployed Performance · " + profile
    passed = sum(reports[n][1]["result"] == "passed" for n in smoke if n in reports)
    rows = []
    lines = ["# " + title, "", f"Commit {sha}" + (f" · Smoke {passed}/{len(smoke)}" if smoke else ""), "",
             "|Profile|VU peak|s|Requests|Errors|Error %|Req/s|OK/s|p50 ms|p95 ms|Result|",
             "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|"]
    html_rows = []
    links = []
    for name in selected:
        if name not in reports:
            missing.append(name)
            continue
        folder, data = reports[name]
        url = folder.relative_to(root).as_posix()
        links.append(f'<a href="{url}/report.html">{escape(name)} ({data["result"]})</a>')
        if data["smoke"]:
            continue
        if not data["phase_seconds"].get("measurement") or not data["http_samples"].get("api"):
            missing.append(name)
            continue
        with (folder / "samples.csv").open(encoding="utf-8", newline="") as stream:
            row = metrics(data, csv.DictReader(stream))
        rows.append(row)
        values = [row[key] for key in ("profile", "vu_peak", "seconds", "requests", "errors",
                  "error_pct", "req_s", "ok_s", "p50_ok_ms", "p95_ok_ms", "result")]
        cells = [escape(str(v)) if v is not None else "–" for v in values]
        lines.append("|" + "|".join(cells) + "|")
        cells[0] = f'<a href="{url}/report.html">{cells[0]}</a>'
        html_rows.append("<tr><td>" + "</td><td>".join(cells) + "</td></tr>")
    if rows:
        with (root / "summary.csv").open("w", newline="", encoding="utf-8") as stream:
            writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)
    note = ("Latency uses successful Core API samples only. Req/s includes errors. "
            "See README.md for workload, per-stage rules and measurement scope.")
    coverage = "Missing measurements: " + (", ".join(missing) or "none")
    lines.extend(["", note, "", coverage])
    summary = "\n".join(lines) + "\n"
    (root / "summary.md").write_text(summary, encoding="utf-8")
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as output:
            output.write(summary)
    headers = "".join(f"<th>{title}</th>" for title in lines[4].strip("|").split("|"))
    csv_link = '<a href="summary.csv">CSV tổng hợp</a> · ' if rows else ''
    (root / "index.html").write_text(f"""<!doctype html><html lang="vi"><meta charset="utf-8">
<title>Core API Sprint 3</title><style>body{{font:16px system-ui;margin:3%;color:#17344b}}
table{{border-collapse:collapse}}th,td{{padding:9px;text-align:right}}th{{background:#17344b;color:white}}
tr:nth-child(even){{background:#edf5f5}}a{{color:#006966}}p{{line-height:1.7}}</style>
<h1>{escape(title)}</h1><p>{escape(lines[2])}</p>
<table><tr>{headers}</tr>{''.join(html_rows)}</table>
<p>p50 và p95 chỉ tính request Core đạt kỳ vọng. Req/s tính cả lỗi. OK/s chỉ tính lượt đạt.
Breaking Point đánh giá pha xác nhận riêng. Xem lịch tải và lỗi theo thao tác trong từng bài.</p>
<p>{escape(coverage)}</p>{csv_link}<a href="README.md">Phương pháp đo</a>
<h2>Minh chứng từng bài</h2><p>{' · '.join(links)}</p></html>""", encoding="utf-8")
    print(summary)
    return int(bool(missing))


if __name__ == "__main__":
    raise SystemExit(main(Path(sys.argv[1]), *sys.argv[2:]))
