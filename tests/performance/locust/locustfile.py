"""Locust tasks and the single-process, measured-window staging runner."""

import argparse
import hashlib
import json
import os
import platform
import subprocess
from collections import Counter
from dataclasses import asdict
from importlib.metadata import version
from pathlib import Path
from time import monotonic, time

from locust import HttpUser, tag, task
from locust.env import Environment
from locust.exception import StopUser
from gevent import sleep
from gevent.event import Event

from claim_return import FLOW_NAME, Pair
from baseline import CHECK_SECONDS, DISCOVERY_CHECKS, MIXED_CHECKS
from common import Actor, DEPLOYED, GATEWAY, MAILBOX, MEDIA, FlowError, failure_reason, measure, pace, require
from discovery import discovery, owner_pages
from identity_publication import account_lifecycle, google_account, publication, publisher_login
from pilot import PILOTS, Pilot, Window, mix, run_pilot
from reporting import export

SUITE = Path(__file__).resolve().parent
ROOT = SUITE.parents[2]


class State:
    def __init__(self, roles, fixture, smoke, update_profile, pilot=False):
        self.roles = roles
        self.fixture = fixture
        self.smoke = smoke
        self.update_profile = update_profile
        self.pilot = pilot
        self.release = Event()
        self.ready = Counter({role: 0 for role in roles})
        self.allocated = Counter()
        self.pairs = [Pair(pair, smoke=smoke) for pair in fixture.get("pairs", [])]
        self.started = monotonic()
        self.phase = "ramp"
        self.measurement_start = None
        self.stage = ""
        self.stage_starts = []
        self.samples = []
        self.concurrency = []

    def record(self, request_type, name, response_time, exception, start_time=None, context=None, **_):
        if not self.pilot and self.phase == "measurement" and start_time and start_time < self.measurement_start:
            return
        stage = next((name for when, name in reversed(self.stage_starts) if start_time and when <= start_time), "")
        default_surface = "api" if request_type in {"GET", "PUT", "POST", "PATCH", "DELETE", "HEAD"} else ""
        self.samples.append({
            "phase": self.phase, "stage": stage, "completed_stage": self.stage,
            "surface": (context or {}).get("surface", default_surface),
            "type": request_type, "name": name, "duration_ms": round(response_time, 3),
            "failure": str(exception) if isinstance(exception, FlowError) else (
                type(exception).__name__ if exception else ""),
        })

    def begin_stage(self, stage):
        self.stage = stage
        self.stage_starts.append((time(), stage))

    def snapshot(self):
        self.concurrency.append({
            "phase": self.phase, "stage": self.stage, "seconds_from_ramp": round(monotonic() - self.started, 3),
            "total": sum(self.ready.values()), **self.ready,
        })


class FlowUser(HttpUser):
    abstract = True
    host = GATEWAY

    def on_start(self):
        self.run = self.environment.flow_state
        self.actor = Actor(self.client, self.environment.events.request, track_cancellations=self.run.pilot)
        self.index = self.run.allocated[self.role]
        self.run.allocated[self.role] += 1
        self.iteration = 0
        self.ready = False
        try:
            with measure(self.actor, self.role + ".ready", "SETUP"):
                self.prepare()
        except Exception as exc:
            print(self.role + " readiness failed: " + failure_reason(exc), flush=True)
            raise StopUser() from exc
        self.run.ready[self.role] += 1
        self.ready = True
        self.run.snapshot()
        self.run.release.wait()
        if not self.run.smoke:
            pace(0, 8 if self.role == "uc08_owner" else 3)

    def on_stop(self):
        if self.ready:
            self.run.ready[self.role] -= 1
            self.run.snapshot()

    def execute(self, name, action):
        if self.run.smoke and self.iteration >= self.smoke_iterations:
            sleep(0.2)
            return
        try:
            with measure(self.actor, name):
                action()
        except FlowError:
            pass
        finally:
            self.iteration += 1
        if not self.run.smoke:
            pace(*self.between_journeys)

    def prepare(self):
        pass

    def authenticate_fixture(self, fixture):
        self.actor.token = fixture["token"]
        if not self.run.pilot:
            self.actor.request("getMyProfile.ready", "me/profile")

    smoke_iterations = 1
    between_journeys = (1.5, 4)


class DiscoveryUser(FlowUser):
    role = "discovery"

    @tag("discovery", "uc11", "uc12", "uc13")
    @task
    def browse(self):
        tokens = self.run.fixture["discovery"]["memberTokens"]
        self.actor.token = tokens[self.index] if (self.index + self.iteration) % 2 and not self.run.smoke else None
        self.execute("discovery", lambda: discovery(self.actor, self.run.fixture["discovery"], self.run.smoke))


class OwnerPagesUser(FlowUser):
    role = "uc08_owner"
    between_journeys = (3, 8)

    def prepare(self):
        self.owner = self.run.fixture["owners"][self.index]
        self.authenticate_fixture(self.owner)

    @tag("uc08", "owner-pagination")
    @task
    def page(self):
        self.execute("uc08.pagination", lambda: owner_pages(self.actor, self.owner, self.run.smoke))


class PublisherUser(FlowUser):
    role = "publisher"
    smoke_iterations = 2
    between_journeys = (5, 12)

    def prepare(self):
        self.publisher = self.run.fixture["publishers"][self.index]
        if self.run.pilot:
            self.authenticate_fixture(self.publisher)
        else:
            publisher_login(self.actor, self.publisher)

    @tag("publication", "uc02", "uc04", "uc05", "uc06", "uc07", "uc08")
    @task
    def publish(self):
        post_type = ("lost", "found")[(self.index + self.iteration) % 2]
        update = self.run.update_profile or (self.run.smoke and post_type == "found")
        document = self.run.document_smoke or (self.run.pilot and (self.index + self.iteration) % 5 == 0)
        self.execute(("document." if document else "publication.") + post_type, lambda: publication(
            self.actor, self.publisher, post_type, update_profile=update, smoke=self.run.smoke, document=document,
        ))


class AccountUser(FlowUser):
    role = "account"
    between_journeys = (8, 15)

    @tag("account", "uc01", "uc02", "uc03")
    @task
    def lifecycle(self):
        if self.run.google:
            self.execute("account.google", lambda: google_account(self.actor))
            return
        self.execute("account.lifecycle", lambda: account_lifecycle(self.actor, self.run.smoke))


class PairUser(FlowUser):
    abstract = True

    def prepare(self):
        self.pair = self.run.pairs[self.index]
        self.authenticate_fixture(self.run.fixture["pairs"][self.index][self.role])

    @tag("claim-return", "uc15", "uc16", "uc19", "uc10")
    @task
    def return_item(self):
        if self.run.smoke and self.iteration:
            sleep(0.2)
            return
        try:
            self.pair.iteration(self.actor, self.role)
        except FlowError:
            pass
        finally:
            self.iteration += 1


class ClaimantUser(PairUser):
    role = "claimant"


class ClaimOwnerUser(PairUser):
    role = "owner"


USERS = {cls.role: cls for cls in (
    DiscoveryUser, OwnerPagesUser, PublisherUser, AccountUser, ClaimantUser, ClaimOwnerUser,
)}
PAIRED = {"claimant": 1, "owner": 1}
PROFILES = {
    "smoke-discovery": ({"discovery": 1}, 1, 90, 1),
    "smoke-uc08": ({"uc08_owner": 1}, 1, 90, 1),
    "smoke-document": ({"publisher": 1}, 1, 120, 2),
    "smoke-publication": ({"publisher": 1}, 1, 120, 2),
    "smoke-claim-return": (PAIRED, 2, 90, 1),
    "smoke-google": ({"account": 1}, 1, 90, 1),
    "google": ({"account": 1}, 1, 60, 0),
    "smoke-account": ({"account": 1}, 1, 120, 1),
    "discovery": ({"discovery": 1}, 1, 60, 0),
    **{name: ({"discovery": count}, 1, CHECK_SECONDS, 0) for name, count in DISCOVERY_CHECKS.items()},
    "publication": ({"publisher": 1}, 1, 60, 0),
    "claim-return": (PAIRED, 2, 60, 0),
    "account": ({"account": 1}, 1, 60, 0),
    "uc08": ({"uc08_owner": 200}, 5, 600, 0),
    "mixed": ({"discovery": 30, "publisher": 10, "claimant": 5, "owner": 5}, 2, 600, 0),
}


def revision():
    files = [ROOT / "compose.performance.yaml"]
    for folder in ("apps/core/src", "packages/post-rules", "db", "infra/media", "infra/nginx", "tests/support", "tests/performance/locust"):
        files.extend(f for f in (ROOT/folder).rglob("*") if f.is_file() and "__pycache__" not in f.parts)
    files.extend(ROOT/"apps/core"/n for n in ("package.json", "package-lock.json", "tsconfig.json", "Dockerfile", "Dockerfile.dockerignore"))
    if DEPLOYED:
        files = [p for p in SUITE.glob("*") if p.is_file()]
    digest = hashlib.sha256()
    for path in sorted(files, key=lambda f:f.relative_to(ROOT).as_posix()):
        digest.update(path.relative_to(ROOT).as_posix().encode() + bytes(1) + hashlib.sha256(path.read_bytes()).digest())
    def git(*args):
        return subprocess.check_output(["git", *args], cwd=ROOT, text=True, timeout=30).strip()

    return {"head": git("rev-parse", "HEAD"),
            "branch": os.environ.get("GITHUB_REF_NAME") or git("branch", "--show-current"),
            "source_sha256": digest.hexdigest()}


def provision(roles, smoke, pilot):
    settings = {
        "owners": roles.get("uc08_owner", 0),
        "publishers": roles.get("publisher", 0),
        "pairs": roles.get("claimant", 0),
        "postsPerPair": 1 if smoke else (160 if pilot else 200),
        "preauthenticated": pilot,
        "discovery": roles.get("discovery", 0),
        "endpoints": {"gateway": GATEWAY, "media": MEDIA, "mailbox": MAILBOX},
    }
    script = "deployed-fixtures.mjs" if DEPLOYED else "fixtures.mjs"
    result = subprocess.run(
        ("node", str(SUITE / script), json.dumps(settings, separators=(",", ":"))),
        cwd=ROOT, timeout=480, capture_output=True, text=True, encoding="utf-8", check=False,
    )
    require(result.returncode == 0, "fixture setup failed: " + result.stderr.strip()[-1500:])
    return json.loads(result.stdout)


def steady(state, runner, metadata, roles, spawn_rate, hold, smoke_iterations):
    ramp_started = state.started
    state.snapshot()
    runner.start(sum(roles.values()), spawn_rate=spawn_rate)
    deadline = ramp_started + 90
    while state.ready != roles and monotonic() < deadline:
        sleep(0.1)
    metadata["phase_seconds"]["ramp"] = monotonic() - ramp_started
    require(state.ready == roles, "ready role target was not reached")
    print(f"{metadata['profile']}: ready roles {dict(state.ready)}; starting measurement", flush=True)
    state.phase = "measurement"
    measurement_started = monotonic()
    state.measurement_start = time()
    state.snapshot()
    state.release.set()
    deadline = measurement_started + hold
    while monotonic() < deadline:
        if smoke_iterations and sum(row["phase"] == "measurement" and row["type"] == "FLOW"
                                    for row in state.samples) >= smoke_iterations:
            break
        sleep(min(1, max(0, deadline - monotonic())))
        state.snapshot()
    measured = monotonic() - measurement_started
    metadata["phase_seconds"]["measurement"] = measured
    metadata["target_sustained"] = (state.smoke or measured >= hold) and all(
        all(row[role] == count for role, count in roles.items())
        for row in state.concurrency if row["phase"] == "measurement"
    )
    if not metadata["target_sustained"]:
        metadata["errors"].append("role target was not sustained for the full window")


def run(args):
    pilot = PILOTS.get(args.profile)
    if args.profile in MIXED_CHECKS:
        count = MIXED_CHECKS[args.profile]
        pilot = Pilot(count, (Window(f"hold-{count}", "hold", count, CHECK_SECONDS),))
    if pilot:
        roles, spawn_rate, hold, smoke_iterations = mix(pilot.peak), None, pilot.seconds, 0
    else:
        roles, spawn_rate, hold, smoke_iterations = PROFILES[args.profile]
    smoke = bool(smoke_iterations)
    destination = args.output.resolve()
    destination.mkdir(parents=True, exist_ok=False)
    metadata = {
        "profile": args.profile, "target_roles": roles, "spawn_rate": spawn_rate,
        "target_measurement_seconds": hold, "revision": revision(), "started_at_unix": time(),
        "environment": {"google": "local signed fixture", "redaction": "synthetic fixture", "matching": "excluded", "gateway": GATEWAY, "media": MEDIA, "mailbox": MAILBOX,
                        "compose_project": os.getenv("COMPOSE_PROJECT_NAME"), "platform": platform.platform(),
                        "python": platform.python_version(), "locust": version("locust")},
        "phase_seconds": {}, "target_sustained": False, "smoke": smoke, "errors": [],
    }
    if DEPLOYED:
        metadata["environment"].update(mode="deployed", google="test identity provider",
                                       redaction="deployed", matching="deployment configuration",
                                       deployment=os.getenv("LF_PERF_REVISION"))
    if os.getenv("LF_PERF_IMAGE_IDS"):
        metadata["environment"]["local_images"] = json.loads(os.environ["LF_PERF_IMAGE_IDS"])
    if pilot:
        metadata["stages"] = []
        metadata["scenario_plan"] = {
            "warmup_users": pilot.warm_users, "warmup_rate_vu_s": 2.5,
            "windows": [asdict(window) for window in pilot.windows],
        }
    setup_started = monotonic()
    state = None
    runner = None
    try:
        if DEPLOYED:
            import requests
            require(args.profile not in ("smoke-google", "smoke-account") or MAILBOX,
                    "Missing LF_PERF_MAILBOX for test identities")
            try:
                response = requests.get(GATEWAY + "/ready", timeout=100, allow_redirects=False)
            except requests.RequestException:
                raise FlowError("Render readiness request failed") from None
            require(response.status_code == 200, "Render not ready")
        # Keep the published inventory and account population constant across pilot jobs.
        full_inventory = bool(pilot) or args.profile in DISCOVERY_CHECKS
        fixture_roles = mix(2000) if full_inventory else roles
        fixture = provision(fixture_roles, smoke, full_inventory)
        if DEPLOYED and full_inventory:
            member = fixture["publishers"][0]
            try:
                check = requests.get(GATEWAY + "/api/v1/me/profile", timeout=15,
                                     headers={"Authorization": "Bearer " + member["token"]},
                                     allow_redirects=False)
                require(check.status_code == 200 and check.json().get("accountId") == member["id"],
                        "Render did not recognize the seeded test account")
            except (requests.RequestException, AttributeError, ValueError):
                raise FlowError("Could not verify the test database through Render") from None
        metadata["phase_seconds"]["provision"] = monotonic() - setup_started
        state = State(roles, fixture, smoke, args.update_profile, bool(pilot))
        state.google = args.profile in ("smoke-google", "google")
        state.document_smoke = args.profile == "smoke-document"
        for role, count in roles.items():
            USERS[role].fixed_count = 0 if pilot else count
        environment = Environment(user_classes=[USERS[role] for role in roles], stop_timeout=20)
        environment.flow_state = state
        environment.events.request.add_listener(state.record)
        runner = environment.create_local_runner()
        if pilot:
            run_pilot(args.profile, pilot, state, runner, USERS, metadata)
        else:
            steady(state, runner, metadata, roles, spawn_rate, hold, smoke_iterations)
        flows = Counter(row["name"] for row in state.samples if row["phase"] == "measurement"
                        and row["type"] == "FLOW" and not row["failure"])
        expected = {
            "discovery": {"discovery"}, "uc08_owner": {"uc08.pagination"},
            "publisher": {"publication.lost", "publication.found"}, "account": {"account.lifecycle"},
        }
        if state.google:
            expected["account"] = {"account.google"}
        if state.document_smoke:
            expected["publisher"] = {"document.lost", "document.found"}
        elif pilot:
            expected["publisher"].update({"document.lost", "document.found"})
        for role in roles.keys() & expected.keys():
            for name in sorted(expected[role] - flows.keys()):
                if smoke or args.profile != "publication":
                    metadata["errors"].append("missing successful flow: " + name)
        if "claimant" in roles and FLOW_NAME not in flows:
            metadata["errors"].append("missing successful claim-to-return flow")
    except (FlowError, OSError, subprocess.SubprocessError, ValueError) as exc:
        metadata["errors"].append(str(exc))
        print(metadata["errors"][-1], flush=True)
    finally:
        metadata["phase_seconds"].setdefault("provision", monotonic() - setup_started)
        if runner:
            state.phase = "drain"
            if pilot:
                state.begin_stage("drain")
            drain_started = monotonic()
            runner.quit()
            metadata["phase_seconds"]["drain"] = monotonic() - drain_started
        report = export(destination, metadata, state.samples if state else [], state.concurrency if state else [])
    print(f"{args.profile}: {report['result']} ({destination})", flush=True)
    return 0 if report["result"] == "passed" else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profile", choices=(*PROFILES, *PILOTS, *MIXED_CHECKS))
    parser.add_argument("output", type=Path, help="new artifact directory")
    parser.add_argument("--update-profile", action="store_true", help="exercise UC04 update during publication")
    return run(parser.parse_args())


if __name__ == "__main__":
    raise SystemExit(main())
