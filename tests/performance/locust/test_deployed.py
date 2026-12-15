"""Offline checks for the deployed dispatcher and regression configuration."""
import os
import subprocess
import unittest
from unittest.mock import patch

from common import FlowError, performance_origin
from deployed import cases, main
from pilot import PILOTS


class DeployedTest(unittest.TestCase):
    def test_schedule(self):
        names = cases("pilots")
        self.assertEqual(names, ("load", "stress", "spike", "soak", "breaking-point"))
        self.assertEqual([PILOTS[n].peak for n in names], [75, 250, 400, 50, 1000])
        self.assertEqual(sum(PILOTS[n].seconds for n in names), 1800)
        self.assertEqual(len(set(cases("all"))), 17)
        with self.assertRaises(ValueError):
            cases("trial-75")

    def test_dedicated_origin(self):
        origin = "https://core-perf-abc.onrender.com"
        self.assertEqual(performance_origin(origin), origin)
        for value in ("http://core-perf.onrender.com", origin + "/api", origin + ".invalid",
                      "https://campus-lost-found-staging-lelr.onrender.com"):
            with self.assertRaises(FlowError):
                performance_origin(value)

    @patch("sys.argv", ["deployed.py", "pilots"])
    @patch("deployed.subprocess.run")
    def test_serial_and_stop_on_failure(self, run):
        with patch.dict(os.environ, {"LF_PERF_MODE": "deployed"}, clear=True):
            with self.assertRaisesRegex(SystemExit, "LF_PERF_CORE"):
                main()
            run.assert_not_called()
            os.environ.update(dict.fromkeys(
                ("LF_PERF_CORE", "PGHOST", "PGUSER", "PGPASSWORD", "PGSSLROOTCERT"), "test"))
            run.side_effect = [subprocess.CompletedProcess([], code) for code in (0, 1)]
            self.assertEqual(main(), 1)
            self.assertEqual([call.args[0][-2] for call in run.call_args_list], ["load", "stress"])
