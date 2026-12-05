import csv
import json
import os
import sys
from collections import defaultdict
from html import escape
from pathlib import Path


STYLE = """
:root { color-scheme: light dark; font: 16px/1.5 system-ui, sans-serif }
body { max-width: 1050px; margin: 2rem auto; padding: 0 1rem }
h1 { line-height: 1.2 }
table { border-collapse: collapse; width: 100%; margin-bottom: 1.25rem }
th, td { border-bottom: 1px solid GrayText; padding: .35rem .6rem; text-align: left }
.num { text-align: right; font-variant-numeric: tabular-nums }
svg { width: 100%; max-width: 800px; height: auto }
svg text { fill: currentColor; font-size: 14px }
figure { margin: 1.5rem 0 }
code { overflow-wrap: anywhere }
"""


def page(title, body):
    return (f'<!doctype html><html lang="vi"><meta charset="utf-8">'
            f'<meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<title>{escape(title)}</title><style>{STYLE}</style>'
            f'<main><h1>{escape(title)}</h1>{body}</main></html>\n')


def table(headers, rows, numeric_from):
    headings = "".join(f"<th scope='col'>{escape(heading)}</th>" for heading in headers)
    body = []
    for row in rows:
        cells = "".join(
            f'<td class="{"" if index < numeric_from else "num"}">'
            f'{escape("—" if value is None else str(value))}</td>'
            for index, value in enumerate(row)
        )
        body.append(f"<tr>{cells}</tr>")
    return f"<table><thead><tr>{headings}</tr></thead><tbody>{''.join(body)}</tbody></table>"


def journey_chart(rows, phases):
    points = [row for row in rows if row["phase"] != "smoke" and row["metric"] == "journey"]
    if not points:
        return "<p>Chưa có mẫu hành trình trong pha tải.</p>"
    elapsed = max(1, *(float(row["finishedAt"]) for row in points),
                  *(phase.get("startedAtMs", 0) + phase.get("elapsedMs", 0) for phase in phases.values()))
    latency = max(1, *(float(row["ms"]) for row in points))
    marks = []
    for name, phase in phases.items():
        if "startedAtMs" in phase:
            x = 66 + 708 * phase["startedAtMs"] / elapsed
            marks.append(f'<path d="M{x:.2f} 16v200" stroke="currentColor" stroke-dasharray="3 5">'
                         f'<title>Bắt đầu pha {escape(name)}</title></path>')
    for row in points:
        x = 66 + 708 * float(row["startedAt"]) / elapsed
        y = 216 - 200 * float(row["ms"]) / latency
        result = "đạt" if row["ok"] == "true" else "lỗi"
        label = escape(f'{row["phase"]} · lượt {int(row["index"]) + 1} · {float(row["ms"]):.2f} ms · {result}')
        if result == "đạt":
            marks.append(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="3" fill="currentColor"><title>{label}</title></circle>')
        else:
            marks.append(f'<path d="M{x-4:.2f} {y-4:.2f}l8 8m-8 0l8 -8" stroke="currentColor" stroke-width="2">'
                         f'<title>{label}</title></path>')
    return (
        '<figure><svg viewBox="0 0 800 270" role="img" aria-label="Độ trễ từng hành trình trong pha tải">'
        '<path d="M66 16v200h708" fill="none" stroke="currentColor"/>'
        f'<text x="58" y="22" text-anchor="end">{latency:.1f}</text><text x="58" y="221" text-anchor="end">0</text>'
        '<text transform="translate(15 180) rotate(-90)">Độ trễ (ms)</text>'
        f'<text x="66" y="236">0</text><text x="774" y="236" text-anchor="end">{elapsed / 1000:.1f}</text>'
        '<text x="420" y="259" text-anchor="middle">Thời điểm bắt đầu kể từ đầu profile (s)</text>'
        f'{"".join(marks)}</svg><figcaption>Chấm tròn là lượt đạt, dấu × là lượt lỗi. '
        'Đường đứt đánh dấu đầu pha. Mỗi biểu đồ tự chọn thang đo.</figcaption></figure>'
    )


def render_case(root, profile, report, case_id, rows, fields):
    directory = root / "cases" / profile
    directory.mkdir(parents=True, exist_ok=True)
    with (directory / f"{case_id}.csv").open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)

    phases = report["phases"]
    phase_rows = [
        (name, phase["verdict"], phase.get("started"), phase.get("planned"), phase.get("dropped"),
         phase.get("notScheduledAfterStop"), phase.get("apiCallsPerElapsedSecond"))
        for name, phase in phases.items()
    ]
    metric_rows = [
        (name, metric, data["attempts"], data["successes"], data["failures"], data["p50Ms"], data["p95Ms"])
        for name, phase in phases.items()
        for metric, data in sorted(phase.get("cases", {}).get(case_id, {}).items(),
                                   key=lambda item: (item[0] != "journey", item[0]))
    ]
    assessments = [
        (name, finding)
        for name, phase in phases.items()
        for finding in phase.get("failures", []) + phase.get("insufficient", [])
        if finding.startswith(case_id + ":") or ":" not in finding
    ]
    errors = sorted({(row["phase"], row["metric"], row["error"]) for row in rows if row["error"]})
    smoke = report["smoke"].get(case_id, "chưa chạy")
    setup = report.get("error")
    setup_text = f'<p>Lỗi profile <code>{escape(setup["stage"])} · {escape(setup["reason"])}</code></p>' if setup else ""
    body = (
        f'<nav><a href="../../index.html">Mục lục</a> · <a href="{case_id}.csv">CSV của case</a> · '
        f'<a href="../../raw/{profile}/summary.json">JSON của profile</a></nav>'
        f'<p>SHA <code>{escape(report.get("revision") or "—")}</code> · '
        f'Profile <strong>{escape(report["verdict"])}</strong> · Smoke <strong>{escape(smoke)}</strong></p>'
        f'{setup_text}<h2>Độ trễ từng hành trình</h2>{journey_chart(rows, phases)}'
    )
    if metric_rows:
        body += (
            '<h2>Chỉ số của case theo pha</h2><p>Phân vị tính trên mẫu thành công của pha tải.</p>'
            + table(("Pha", "Chỉ số", "Mẫu", "Đạt", "Lỗi", "p50 (ms)", "p95 (ms)"), metric_rows, 2)
        )
    if phase_rows:
        body += '<h2>Tải của cả profile</h2>' + table(
            ("Pha", "Kết quả", "Đã bắt đầu", "Dự kiến", "Bỏ", "Chưa lập lịch sau dừng", "Request Core/s"),
            phase_rows, 2)
    if assessments:
        body += '<h2>Vấn đề khi đánh giá mẫu</h2>' + table(("Pha", "Lý do"), assessments, 2)
    if errors:
        body += '<h2>Mã lỗi quan sát được</h2>' + table(("Pha", "Chỉ số", "Mã"), errors, 3)
    (directory / f"{case_id}.html").write_text(page(f"{profile} / {case_id}", body), encoding="utf-8")


def render(root):
    root.mkdir(parents=True, exist_ok=True)
    suite = os.environ.get("PERF_SUITE", root.name)
    steps = {label: os.environ.get(key, "—") for label, key in (
        ("Kiểm tra cấu hình", "PERF_VALIDATE_OUTCOME"), ("Chuẩn bị", "PERF_PREPARE_OUTCOME"),
        ("Khởi động stack", "PERF_STACK_OUTCOME"), ("Đo kiểm", "PERF_MEASURE_OUTCOME"),
    )}
    step_text = " · ".join(f"{label} {value}" for label, value in steps.items())
    lines = [f"### Performance report / {suite}", "", step_text, ""]
    body = (
        f'<p>SHA <code>{escape(os.environ.get("GITHUB_SHA", "—"))}</code> · '
        f'Run <code>{escape(os.environ.get("GITHUB_RUN_ID", "—"))}</code> · '
        f'Lần chạy <code>{escape(os.environ.get("GITHUB_RUN_ATTEMPT", "—"))}</code></p>'
        f'<p>{escape(step_text)}</p>'
    )
    reports = sorted((root / "raw").glob("*/summary.json"))
    if not reports:
        message = "Không có profile nào xuất kết quả. Xem trạng thái từng bước và log của job."
        body += f"<p>{message}</p>"
        lines.append(message)

    for path in reports:
        profile = path.parent.name
        report = json.loads(path.read_text(encoding="utf-8"))
        case_ids = sorted({case for phase in report["configuration"]["phases"] for case in phase["cycle"]})
        samples = defaultdict(list)
        with path.with_name("samples.csv").open(encoding="utf-8", newline="") as stream:
            reader = csv.DictReader(stream)
            for row in reader:
                samples[row["caseId"]].append(row)
            fields = reader.fieldnames
        for case_id in case_ids:
            render_case(root, profile, report, case_id, samples[case_id], fields)
        links = "".join(f'<li><a href="cases/{profile}/{case_id}.html">{escape(case_id)}</a></li>' for case_id in case_ids)
        verdict = report["verdict"]
        body += (f'<h2>{escape(profile)} · {escape(verdict)}</h2>'
                 f'<p><a href="raw/{profile}/summary.json">JSON</a> · '
                 f'<a href="raw/{profile}/samples.csv">CSV của profile</a></p><ul>{links}</ul>')
        lines.append(f"- `{profile}` · **{verdict}** · {len(case_ids)} báo cáo case")
    (root / "index.html").write_text(page(f"Performance report / {suite}", body), encoding="utf-8")
    if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
        with Path(summary).open("a", encoding="utf-8") as stream:
            stream.write("\n".join(lines) + "\n")


if __name__ == "__main__":
    render(Path(sys.argv[1]))
