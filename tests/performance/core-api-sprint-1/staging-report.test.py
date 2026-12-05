import csv
import json
import os
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory


SCRIPT = Path(__file__).with_name("staging-report.py")
FIELDS = ["phase", "caseId", "index", "metric", "ok", "ms", "startedAt", "finishedAt", "error"]


class StagingReportTest(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.step_summary = self.root / "step.md"

    def generate(self, **outcomes):
        subprocess.run(
            [sys.executable, str(SCRIPT), str(self.root)],
            check=True,
            env={**os.environ, "PERF_SUITE": "sprint", "GITHUB_STEP_SUMMARY": str(self.step_summary), **outcomes},
        )
        return (self.root / "index.html").read_text(encoding="utf-8")

    def fixture(self, verdict, phases, smoke, samples):
        directory = self.root / "raw" / "sprint-load"
        directory.mkdir(parents=True)
        (directory / "summary.json").write_text(json.dumps({
            "configuration": {"phases": [{"cycle": ["uc11-feed", "uc12-search", "uc11-feed"]}]},
            "verdict": verdict, "phases": phases, "smoke": smoke,
        }), encoding="utf-8")
        with (directory / "samples.csv").open("w", encoding="utf-8", newline="") as stream:
            writer = csv.writer(stream)
            writer.writerow(FIELDS)
            writer.writerows(samples)
        return self.root / "cases" / "sprint-load"

    def test_reports_keep_case_samples_separate_and_show_missing_evidence(self):
        directory = self.fixture(
            "insufficient",
            {"burst": {"verdict": "insufficient", "startedAtMs": 100, "elapsedMs": 200, "cases": {
                "uc11-feed": {"journey": {
                    "attempts": 1, "successes": 1, "failures": 0, "p50Ms": 25, "p95Ms": 25,
                }},
            }}},
            {"uc11-feed": "pass", "uc12-search": "pass"},
            [["burst", "uc11-feed", 0, "journey", "true", 25, 100, 125, ""]],
        )
        index = self.generate(PERF_MEASURE_OUTCOME="failure")
        self.assertEqual(index.count('href="cases/'), 2)
        self.assertIn("insufficient", self.step_summary.read_text(encoding="utf-8"))
        feed = (directory / "uc11-feed.html").read_text(encoding="utf-8")
        self.assertIn("<svg", feed)
        self.assertIn("p95 (ms)", feed)
        search = (directory / "uc12-search.html").read_text(encoding="utf-8")
        self.assertNotIn("<svg", search)
        self.assertNotIn("uc11-feed", (directory / "uc12-search.csv").read_text(encoding="utf-8"))
        self.assertEqual((directory / "uc12-search.csv").read_text(encoding="utf-8").strip(), ",".join(FIELDS))

    def test_smoke_failure_has_case_report_with_escaped_reason(self):
        directory = self.fixture("smoke_failure", {}, {"uc11-feed": "bad<response>"}, [
            ["smoke", "uc11-feed", 0, "journey", "false", 25, 100, 125, "bad<response>"],
        ])
        self.generate(PERF_MEASURE_OUTCOME="failure")
        report = (directory / "uc11-feed.html").read_text(encoding="utf-8")
        self.assertIn("smoke_failure", report)
        self.assertIn("bad&lt;response&gt;", report)
        self.assertNotIn("bad<response>", report)
        self.assertNotIn("<svg", report)

    def test_stack_failure_still_produces_index_and_step_summary(self):
        index = self.generate(PERF_STACK_OUTCOME="failure", PERF_MEASURE_OUTCOME="skipped")
        self.assertIn("Không có profile nào xuất kết quả", index)
        self.assertIn("Khởi động stack failure", self.step_summary.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
