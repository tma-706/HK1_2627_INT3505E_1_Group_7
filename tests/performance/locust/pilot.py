"""Independent mixed-workload pilots and their concurrency schedule."""

from dataclasses import dataclass
from itertools import cycle
from time import monotonic, time

from gevent import sleep

from common import require


# One cohort has six guests, two publishers, and one claimant–owner pair.
COHORT = (
    ("discovery",), ("publisher",), ("discovery",), ("claimant", "owner"),
    ("discovery",), ("publisher",), ("discovery",), ("discovery",), ("discovery",),
)
ROLES = {"discovery": 6, "publisher": 2, "claimant": 1, "owner": 1}
ERROR_LIMIT = 0.01
MIN_API_SAMPLES = 50


def mix(users):
    require(users % 5 == 0, "targets use multiples of five")
    extra = dict(discovery=2, publisher=1, claimant=1, owner=1)
    return {role: count * (users // 10) + (extra[role] if users % 10 else 0) for role, count in ROLES.items()}


@dataclass(frozen=True)
class Window:
    name: str
    kind: str
    users: int
    seconds: int
    rate: float = 0


@dataclass(frozen=True)
class Pilot:
    warm_users: int
    windows: tuple[Window, ...]

    @property
    def peak(self):
        return max(window.users for window in self.windows)

    @property
    def seconds(self):
        return sum(window.seconds for window in self.windows)


def ramp(users, seconds, rate):
    return Window(f"ramp-{users}", "ramp", users, seconds, rate)


def hold(users, seconds, kind="hold"):
    return Window(f"{kind}-{users}", kind, users, seconds)


PILOTS = {
    "load": Pilot(0, (ramp(75, 30, 2.5), hold(75, 330))),
    "stress": Pilot(75, (
        ramp(125, 20, 2.5), hold(125, 70),
        ramp(175, 20, 2.5), hold(175, 70),
        ramp(250, 30, 2.5), hold(250, 150),
    )),
    "spike": Pilot(75, (
        hold(75, 30, "reference"), ramp(400, 10, 32.5), hold(400, 45),
        ramp(75, 10, 32.5), hold(75, 85, "recovery"),
    )),
    "soak": Pilot(50, (hold(50, 420),)),
    "breaking-point": Pilot(50, tuple(
        window for users in range(125, 1001, 125)
        for window in (ramp(users, 6 if users == 125 else 10, 12.5),
                       hold(users, 39 if users == 125 else 35))
    ) + (Window("confirmation", "confirmation", 1000, 120),)),
}


class Population:
    """Start in cohorts and remove complete pairs in reverse order."""

    def __init__(self, runner, user_classes):
        self.runner = runner
        self.user_classes = user_classes
        self.groups = []
        self.cohort = cycle(COHORT)
        self.next_roles = next(self.cohort)
        self.count = 0

    def resize(self, target):
        while self.count + len(self.next_roles) <= target:
            group = [self.user_classes[role](self.runner.environment) for role in self.next_roles]
            for user in group:
                user.start(self.runner.user_greenlets)
            self.groups.append(group)
            self.count += len(group)
            self.next_roles = next(self.cohort)
        while self.count > target and self.count - len(self.groups[-1]) >= target:
            group = self.groups.pop()
            for user in group:
                user.stop(force=True)
            self.count -= len(group)


def run_window(state, population, window):
    initial = population.count
    first_snapshot = len(state.concurrency)
    state.begin_stage(window.name)
    state.snapshot()
    started = monotonic()
    deadline = started + window.seconds
    ready_at = 0 if state.ready == mix(window.users) else None
    target = mix(window.users)
    direction = 1 if window.users >= initial else -1
    next_snapshot = started + 1
    while (now := monotonic()) < deadline:
        if window.rate:
            moved = min(abs(window.users - initial), int((now - started) * window.rate) + 1)
            population.resize(initial + direction * moved)
        if ready_at is None and state.ready == target:
            ready_at = now - started
        if now >= next_snapshot:
            state.snapshot()
            next_snapshot = now + 1
        sleep(min(0.02 if window.rate else 0.1, max(0, deadline - monotonic())))
    if window.rate:
        population.resize(window.users)
        sleep(0)
    state.snapshot()
    elapsed = monotonic() - started
    if ready_at is None and state.ready == target:
        ready_at = elapsed
    points = state.concurrency[first_snapshot:]
    return {
        "stage": window.name, "kind": window.kind, "target_users": window.users,
        "configured_rate_vu_s": direction * window.rate,
        "planned_seconds": window.seconds, "actual_seconds": round(elapsed, 4),
        "observed_rate_vu_s": round((points[-1]["total"] - points[0]["total"]) / elapsed, 3),
        "ready_at_seconds": round(ready_at, 4) if ready_at is not None else None,
        "ready_start": points[0]["total"], "ready_end": points[-1]["total"],
        "ready_min": min(row["total"] for row in points), "ready_max": max(row["total"] for row in points),
        "target_sustained": all(all(row[role] == count for role, count in target.items()) for row in points),
        "ready_by_role": {role: {
            "target": count, "min": min(row[role] for row in points), "max": max(row[role] for row in points),
        } for role, count in target.items()},
    }


def checkpoint(stage, samples):
    results = [row for row in samples if row["stage"] == stage["stage"]
               and row["completed_stage"] == stage["stage"] and row["surface"] == "api"]
    count = len(results)
    error_rate = sum(bool(row["failure"]) for row in results) / count if count else None
    if not stage["target_sustained"]:
        verdict = "concurrency_missed"
    elif count < MIN_API_SAMPLES:
        verdict = "insufficient_samples"
    elif error_rate > ERROR_LIMIT:
        verdict = "error_rate_exceeded"
    else:
        verdict = "passed"
    stage.update(api_samples=count, api_error_rate=error_rate, checkpoint=verdict)
    return verdict


def run_pilot(profile, pilot, state, runner, user_classes, metadata):
    population = Population(runner, user_classes)
    runner.start(0, spawn_rate=1)
    runner.spawning_greenlet.join()
    state.release.set()
    if pilot.warm_users:
        warmup = run_window(state, population, Window("warmup", "ramp", pilot.warm_users, int(pilot.warm_users / 2.5), 2.5))
        metadata["warmup"] = warmup
        deadline = monotonic() + 15
        while state.ready != mix(pilot.warm_users) and monotonic() < deadline:
            sleep(0.1)
        require(state.ready == mix(pilot.warm_users), "pilot warm-up role target was not reached")
    metadata["phase_seconds"]["ramp"] = monotonic() - state.started
    state.phase = "measurement"
    state.measurement_start = time()
    started = monotonic()
    stages = metadata["stages"]
    for window in pilot.windows:
        if window.kind == "confirmation":
            break
        print(f"{profile}: {window.name}, {window.seconds}s at or towards {window.users} VUs", flush=True)
        stage = run_window(state, population, window)
        stages.append(stage)
        if profile == "breaking-point" and window.kind == "hold" and checkpoint(stage, state.samples) != "passed":
            break

    if profile == "breaking-point":
        holds = [stage for stage in stages if "checkpoint" in stage]
        passed = [stage["target_users"] for stage in holds if stage["checkpoint"] == "passed"]
        first_failure = next((stage for stage in holds if stage["checkpoint"] != "passed"), None)
        candidate = max(passed, default=pilot.warm_users)
        start = population.count
        if start != candidate:
            # Use time left from a skipped step, or from the confirmation budget at the ceiling.
            stages.append(run_window(state, population, Window(
                "confirmation-ramp", "ramp", candidate, int((start - candidate) / 12.5), 12.5,
            )))
        remaining = max(1, min(120, int(pilot.seconds - (monotonic() - started) + 0.5)))
        confirmation = run_window(state, population, hold(candidate, remaining, "confirmation"))
        stages.append(confirmation)
        confirmed = checkpoint(confirmation, state.samples) == "passed"
        metadata["capacity"] = {
            "last_passing_step": max(passed, default=None),
            "first_failed_step": first_failure["target_users"] if first_failure else None,
            "failure_reason": first_failure["checkpoint"] if first_failure else None,
            "confirmed_users": candidate if confirmed else None,
            "breakpoint_observed": first_failure is not None and first_failure["checkpoint"] == "error_rate_exceeded",
            "api_error_limit": ERROR_LIMIT, "minimum_api_samples": MIN_API_SAMPLES,
        }
        metadata["target_sustained"] = confirmed
        if not confirmed or (first_failure and first_failure["checkpoint"] != "error_rate_exceeded"):
            metadata["errors"].append("capacity could not be confirmed within the pilot")
    else:
        metadata["target_sustained"] = all(stage["target_sustained"] for stage in stages if stage["kind"] != "ramp")
        if not metadata["target_sustained"]:
            metadata["errors"].append("ready role target was not sustained in every hold")
    metadata["phase_seconds"]["measurement"] = monotonic() - started
    if runner.cpu_warning_emitted:
        metadata["errors"].append("Locust reported load generator CPU saturation")
