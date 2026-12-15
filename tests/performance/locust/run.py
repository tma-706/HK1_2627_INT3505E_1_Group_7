"""Run independent local Compose profiles from the repository root."""
import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import tempfile
import subprocess
import sys

from baseline import BASELINE

SUITE = Path(__file__).resolve().parent
ROOT = SUITE.parents[2]
PILOTS = ("load", "stress", "spike", "soak", "breaking-point")
SMOKES = ("uc08", "discovery", "publication", "document", "claim-return", "account", "google")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profile", choices=("all", "smoke", "baseline", *BASELINE, *PILOTS, "mixed", "uc08", "account", "google"))
    parser.add_argument("results", type=Path)
    parser.add_argument("--local-images", nargs=2, metavar=("CORE", "STORE"),
                        help="use existing local Core and SeaweedFS images without building")
    args = parser.parse_args()
    dest = args.results.resolve()
    dest.mkdir(parents=True, exist_ok=False)
    env = {k: v for k, v in os.environ.items() if not k.startswith(("LF_", "COMPOSE_"))}
    env.update(COMPOSE_DISABLE_ENV_FILE="1", COMPOSE_FILE="compose.performance.yaml", PYTHONUTF8="1")
    if not (ROOT / ".local/tls/localhost.crt").exists():
        subprocess.run(["bash", "infra/nginx/generate-local-tls.sh"], cwd=ROOT,
                       env={**env, "MSYS_NO_PATHCONV": "1"}, check=True)
    failed = []

    def compose(*args):
        subprocess.run(["docker", "compose", *args], env=env, cwd=ROOT, check=True)

    def run(profile):
        return subprocess.run([sys.executable, str(SUITE / "locustfile.py"), profile, str(folder / profile)],
                              env=env, cwd=ROOT).returncode == 0

    # Avoid sending unrelated mobile releases and local data to Docker Desktop.
    with tempfile.TemporaryDirectory() as build:
        if args.local_images:
            ids = subprocess.check_output(["docker", "image", "inspect", "--format", "{{.Id}}",
                                           *args.local_images], text=True).splitlines()
            core, store = ids
            services = {name: {"image": core} for name in ("core", "worker", "object-store-init")}
            services["object-store"] = {"image": store}
            override = Path(build) / "images.json"
            override.write_text(json.dumps({"services": services}), encoding="utf-8")
            env["COMPOSE_FILE"] += os.pathsep + str(override)
            env["LF_PERF_IMAGE_IDS"] = json.dumps(dict(zip(args.local_images, ids)))
        for folder in ("apps/core/src", "packages/post-rules"):
            shutil.copytree(ROOT / folder, Path(build) / folder)
        for name in ("package.json", "package-lock.json", "tsconfig.json", "Dockerfile", "Dockerfile.dockerignore"):
            shutil.copy2(ROOT / "apps/core" / name, Path(build) / "apps/core" / name)
        env["LF_PERF_BUILD_CONTEXT"] = Path(build).as_posix()
        project = "lf-perf-" + secrets.token_hex(6)
        profiles = {"all": PILOTS, "baseline": BASELINE}.get(args.profile, [args.profile])
        for index, profile in enumerate(profiles):
            folder = dest / profile
            env.update(COMPOSE_PROJECT_NAME=project,
                       LF_IDENTITY_OUTBOX_KEY=secrets.token_hex(32))
            try:
                flags = ["--no-build", "--pull", "never"] if args.local_images else [
                    "--no-build" if index else "--build"]
                compose("up", "-d", *flags, "--wait",
                        "--wait-timeout", "240", "nginx", "media-edge", "worker")
                smokes = () if args.profile == "baseline" and index else SMOKES
                errors = [name for name in smokes if not run("smoke-" + name)]
                if errors:
                    print("Smoke failures:", errors, flush=True)
                    return 1
                if profile != "smoke" and not run(profile):
                    failed.append(profile)
            finally:
                compose("down", "--volumes")
    if failed:
        print("Failed profiles:", failed)
    return int(bool(failed))


if __name__ == "__main__":
    raise SystemExit(main())
