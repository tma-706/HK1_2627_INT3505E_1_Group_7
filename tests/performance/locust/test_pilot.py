"""Guard the schedule, pair allocation, and breakpoint evidence."""

import unittest
from collections import Counter
from pathlib import Path
from unittest.mock import patch

from gevent import sleep
from locust import User, task
from locust.env import Environment

from pilot import MIN_API_SAMPLES, PILOTS, ROLES, Population, checkpoint, evaluate_breakpoint, mix
from reporting import stage_evidence, window_failed


class IdleUser(User):
    abstract = True

    @task
    def idle(self):
        sleep(1)


class PilotTest(unittest.TestCase):
    def test_all_five_profiles_use_the_approved_time_and_spawn_budget(self):
        self.assertEqual({name: plan.seconds for name, plan in PILOTS.items()},
                         {"load": 360, "stress": 360, "spike": 180, "soak": 420, "breaking-point": 480})
        self.assertEqual(sum(plan.seconds for plan in PILOTS.values()), 1800)
        for plan in PILOTS.values():
            previous = plan.warm_users
            for window in plan.windows:
                self.assertEqual(sum(mix(window.users).values()), window.users)
                self.assertEqual(abs(window.users - previous), window.rate * window.seconds, window)
                previous = window.users

    def test_locust_spawns_full_cohorts_and_keeps_pair_roles_together(self):
        users = {role: type(role.title(), (IdleUser,), {}) for role in ROLES}
        runner = Environment(user_classes=list(users.values())).create_local_runner()
        try:
            runner.start(0, spawn_rate=1)
            runner.spawning_greenlet.join()
            population = Population(runner, users)
            for target in range(21):
                population.resize(target)
                counts = Counter(type(user).__name__.lower() for group in population.groups for user in group)
                self.assertEqual(counts["claimant"], counts["owner"])
            self.assertEqual(runner.user_count, 20)
            self.assertEqual(counts, mix(20))
            sleep(0.01)
            for target in range(20, 9, -1):
                population.resize(target)
                counts = Counter(type(user).__name__.lower() for group in population.groups for user in group)
                self.assertEqual(counts["claimant"], counts["owner"])
            sleep(0.01)
            self.assertEqual(counts, mix(10))
            self.assertEqual(runner.user_count, 10)
        finally:
            runner.quit()

    def test_checkpoint_requires_ready_roles_and_enough_in_stage_requests(self):
        point = {"stage": "hold-250", "kind": "hold", "target_sustained": True}
        good = {"stage": "hold-250", "completed_stage": "hold-250", "surface": "api", "failure": ""}
        self.assertEqual(checkpoint(point, [good] * (MIN_API_SAMPLES - 1)), "insufficient_samples")
        self.assertEqual(checkpoint(point, [good] * MIN_API_SAMPLES), "passed")
        bad = {**good, "failure": "503 SERVICE_UNAVAILABLE"}
        self.assertEqual(checkpoint(point, [good] * MIN_API_SAMPLES + [bad, bad]), "passed")
        self.assertEqual(checkpoint(point, [good] * MIN_API_SAMPLES + [{**bad, "completed_stage": "drain"}]), "passed")
        self.assertEqual(checkpoint({**point, "target_sustained": False}, [good] * MIN_API_SAMPLES), "concurrency_missed")

    def test_strict_core_error_threshold(self):
        good = {"surface": "api", "failure": ""}
        bad = {"surface": "api", "failure": "503"}
        for profile in ("load", "stress", "soak", "spike"):
            for count, failed in ((99, True), (100, True), (101, False)):
                rows = [bad] + [good] * (count - 1) + [{"surface": "", "failure": "flow"}]
                self.assertEqual(window_failed({"profile": profile}, rows, []), failed)
            self.assertTrue(window_failed({"profile": profile}, [], []))
        self.assertTrue(window_failed({"profile": "check-5"}, [], [{"phase": "measurement"}]))

    def test_peak_must_serve_and_recovery_alone_has_strict_limit(self):
        peak, ramp_down, recovery = PILOTS["breaking-point"].windows[-3:]
        self.assertEqual((peak.users, ramp_down.users, recovery.kind), (1000, 50, "recovery"))

        def evaluate(peak_errors, recovery_errors, ready=True):
            stages = [{"stage": w.name, "kind": w.kind, "target_users": w.users,
                       "ready_max": w.users, "target_sustained": ready or w == recovery}
                      for w in (peak, recovery)]
            samples = [{"stage": w.name, "completed_stage": w.name, "surface": "api",
                        "failure": "503" if i < errors else ""}
                       for w, errors in ((peak, peak_errors), (recovery, recovery_errors))
                       for i in range(200)]
            metadata = {"stages": stages, "errors": []}
            evaluate_breakpoint(metadata, samples)
            return metadata["errors"]

        self.assertFalse(evaluate(10, 1))
        self.assertTrue(evaluate(0, 2))
        self.assertTrue(evaluate(200, 0))
        self.assertTrue(evaluate(0, 0, ready=False))

    def test_report_attributes_completed_and_cancelled_journeys_to_their_start_stage(self):
        stage = {"stage": "hold-150", "actual_seconds": 5}
        journey = {"stage": "hold-150", "surface": "", "name": "discovery", "failure": "", "duration_ms": 10}
        with patch("reporting.write_csv") as writer:
            stage_evidence(Path("."), [stage], [
                {**journey, "type": "FLOW", "completed_stage": "hold-150"},
                {**journey, "type": "FLOW_CANCELLED", "completed_stage": "drain"},
            ])
        files = {args[0].name: args[1] for args, _ in writer.call_args_list}
        row = files["flows-by-stage.csv"][0]
        self.assertEqual((row["started"], row["completed"], row["cancelled"], row["crossed_stage"]),
                         (2, 1, 1, 1))
