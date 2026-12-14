#!/usr/bin/env python3
"""Run the isolated Run 2 demo on a Mac."""
import argparse
import fcntl
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import urlopen
import zipfile

ROOT = Path(__file__).resolve().parents[2]
STATE = ROOT / ".local/run2-demo"
BASE = STATE / "base"
ADAPTER = STATE / "adapter"
PYTHON = STATE / "venv/bin/python"
ARCHIVE = ROOT / "notebooks/run2_lost_found_contextual_negatives_best_checkpoint.zip"
APK = ROOT / "output/android/Lost-and-Found-Run2-Emulator.apk"
BASE_URL = ("https://huggingface.co/google/siglip2-base-patch16-224/resolve/"
            "75de2d55ec2d0b4efc50b3e9ad70dba96a7b2fa2")
BASE_SHA = "612923381c76ec5a9bed335d1c48827e3f2e506ac31b044b63b2031fadee6a0b"
ARCHIVE_SHA = "5f382df060f305ddc573da8c3176c05dbdc4ec74f0728eef10cfa9f511399437"
BASE_FILES = ("config.json", "preprocessor_config.json", "special_tokens_map.json",
              "tokenizer.json", "tokenizer.model", "tokenizer_config.json")
ADAPTER_FILES = ("adapter_config.json", "adapter_model.safetensors", "lora_manifest.json", "train_config.json")
SDK = Path(os.environ.get("ANDROID_HOME") or Path.home() / "Library/Android/sdk")
ADB = SDK / "platform-tools/adb"
EMULATOR = SDK / "emulator/emulator"
TARGET = (str(ADB), "-s", "emulator-5566")
ACTIVITY = "vn.campus.lostfound.staging/vn.campus.lostfound.staging.MainActivity"
DB = "lf-run2-demo"
DB_LABEL = "org.lost-found.run2-demo"
OWNER = hashlib.sha256(str(ROOT).encode()).hexdigest()[:16]
STOP = STATE / "stop.request"
STATUS = STATE / "status.json"


def run(*args, **kwargs):
    return subprocess.run(args, cwd=ROOT, check=True, **kwargs)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def ready(url):
    try:
        with urlopen(url, timeout=1) as response:
            return response.status == 200
    except (URLError, TimeoutError):
        return False


def wait_until(check, seconds, task, children=()):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if STOP.exists():
            raise InterruptedError("Yêu cầu tắt demo.")
        for name, process in children:
            if process.poll() is not None:
                raise RuntimeError(f"{name} đã thoát với mã {process.returncode}. Xem {STATE / (name + '.log')}.")
        if check():
            return
        time.sleep(1)
    raise RuntimeError(f"Hết thời gian chờ {task}.")


def ensure_tls(phone_ip=None):
    cert = STATE / "localhost.crt"
    ca = ROOT / ".local/tls/gateway-ca.crt"
    ca_key = ROOT / ".local/gateway-ca.key"
    key = STATE / "localhost.key"
    valid_ip = phone_ip or "10.0.2.2"
    if cert.is_file() and key.is_file() and subprocess.run(
        ("openssl", "verify", "-x509_strict", "-verify_ip", valid_ip, "-CAfile", ca, cert),
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    ).returncode == 0 and subprocess.run(
        ("openssl", "x509", "-checkend", "604800", "-noout", "-in", cert),
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    ).returncode == 0:
        return
    if not ca.is_file() or not ca_key.is_file():
        raise RuntimeError("Thiếu CA cục bộ của APK QA trong .local.")
    request = STATE / "localhost.csr"
    extensions = STATE / "localhost.cnf"
    extensions.write_text(f"subjectAltName=DNS:localhost,IP:127.0.0.1,IP:10.0.2.2,IP:{valid_ip}\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid:always\nextendedKeyUsage=serverAuth\n")
    run("openssl", "req", "-new", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=Lost and Found Run 2 Demo",
        "-keyout", key, "-out", request, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    run("openssl", "x509", "-req", "-in", request, "-CA", ca, "-CAkey", ca_key,
        "-set_serial", "0x" + secrets.token_hex(16), "-days", "90", "-sha256",
        "-extfile", extensions, "-out", cert)
    run("openssl", "verify", "-CAfile", ca, cert)
    request.unlink()
    extensions.unlink()


def download_base():
    BASE.mkdir(exist_ok=True)
    model_name = "model.safetensors"
    for name in (*BASE_FILES, model_name):
        path = BASE / name
        if path.is_file():
            continue
        partial = BASE / (name + ".part")
        for _ in range(4):
            result = subprocess.run(("curl", "-fsSL", "--connect-timeout", "12", "--max-time", "900",
                                     "-C", "-", "-o", partial, BASE_URL + "/" + name))
            if result.returncode == 0:
                break
        else:
            raise RuntimeError(f"Tải không xong {name}. Chạy lại setup để tiếp tục.")
        if name == model_name and digest(partial) != BASE_SHA:
            partial.unlink()
            raise RuntimeError("SHA-256 model nền không khớp. Chạy lại setup để tải lại.")
        partial.replace(path)
    if digest(BASE / model_name) != BASE_SHA:
        raise RuntimeError("SHA-256 model nền không khớp. Xóa bản lỗi trước khi chạy lại setup.")


def setup():
    if digest(ARCHIVE) != ARCHIVE_SHA:
        raise RuntimeError("SHA-256 của ZIP Run 2 không khớp.")
    if not PYTHON.is_file():
        run(sys.executable, "-m", "venv", STATE / "venv")
    run(PYTHON, "-m", "pip", "--disable-pip-version-check", "install", "--no-cache-dir",
        "torch==2.12.1", "torchvision==0.27.1", "transformers==4.57.6", "peft==0.18.1",
        "pandas==3.0.6", "accelerate==1.12.0", "numpy==2.4.4", "Pillow==12.2.0",
        "safetensors==0.7.0", "sentencepiece==0.2.3")
    ADAPTER.mkdir(exist_ok=True)
    with zipfile.ZipFile(ARCHIVE) as archive:
        for name in ADAPTER_FILES:
            (ADAPTER / name).write_bytes(archive.read("best_checkpoint/" + name))
    download_base()
    ensure_tls()
    print("Đã cài Run 2 và xác minh SHA-256 của checkpoint và model nền.")


def save_status(phase, **details):
    temporary = STATUS.with_suffix(".tmp")
    temporary.write_text(json.dumps({"phase": phase, **details}, ensure_ascii=False))
    temporary.replace(STATUS)


def owned_db():
    inspected = subprocess.run(("docker", "inspect", "--format", '{{index .Config.Labels "' + DB_LABEL + '"}}', DB),
                               capture_output=True, text=True, timeout=12)
    return inspected.returncode == 0 and inspected.stdout.strip() == OWNER


def serve(minutes, headless, phone):
    children = []
    db_id = None

    def launch(name, args, env=None):
        with (STATE / (name + ".log")).open("w") as log:
            child = subprocess.Popen(args, cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT)
        children.append((name, child))
        return child

    try:
        save_status("starting")
        auth = json.loads(run("node", "infra/demo/run2-auth-config.mjs", stdout=subprocess.PIPE, text=True).stdout)
        phone_ip = str(ipaddress.IPv4Address(run("ipconfig", "getifaddr", "en0",
                                              capture_output=True, text=True).stdout.strip())) if phone else None
        ensure_tls(phone_ip)
        for port in ((14080, 15478, 18776, 45933) if phone else (5566, 5567, 14080, 15478, 18776, 45933)):
            with socket.socket() as probe:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                try:
                    probe.bind((phone_ip if phone_ip and port == 45933 else "127.0.0.1", port))
                except OSError as error:
                    raise RuntimeError(f"Cổng {port} đang được sử dụng.") from error
        admin, reader, identity, worker = (secrets.token_urlsafe(24) for _ in range(4))
        print("Build Core cho bản demo local.", flush=True)
        run("npm", "run", "build", "--prefix", "apps/core", timeout=180)

        # Start the model while PostgreSQL applies migrations.
        token = secrets.token_urlsafe(32)
        model_env = {**os.environ, "LF_MATCHING_TOKEN": token, "OMP_NUM_THREADS": "4",
                     "VECLIB_MAXIMUM_THREADS": "4", "PYTHONDONTWRITEBYTECODE": "1", "HF_HUB_OFFLINE": "1"}
        launch("siglip", (PYTHON, "notebooks/siglip2_matching_service.py", "--model-path", BASE,
                          "--adapter-path", ADAPTER, "--port", "18776", "--device", "cpu"), model_env)
        db_id = run("docker", "run", "-d", "--rm", "--name", DB, "--label", f"{DB_LABEL}={OWNER}",
                    "-p", "127.0.0.1:15478:5432", "-v", f"{ROOT / 'db'}:/fixture-db:ro",
                    "-e", "POSTGRES_USER=campus_admin", "-e", "POSTGRES_DB=campus", "-e", "POSTGRES_PASSWORD",
                    "postgres:17-alpine", env={**os.environ, "POSTGRES_PASSWORD": admin},
                    stdout=subprocess.PIPE, text=True, timeout=90).stdout.strip()
        wait_until(lambda: subprocess.run(
            ("docker", "exec", db_id, "pg_isready", "-h", "127.0.0.1", "-U", "campus_admin", "-d", "campus"),
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=6,
        ).returncode == 0, 35, "PostgreSQL", children)
        with (STATE / "postgres.log").open("w") as log:
            run("docker", "exec", "-e", "CORE_DB_PASSWORD", "-e", "IDENTITY_DB_PASSWORD",
                "-e", "IDENTITY_WORKER_DB_PASSWORD",
                db_id, "psql", "-U", "campus_admin", "-d", "campus", "-f", "/fixture-db/init-local.sql",
                env={**os.environ, "CORE_DB_PASSWORD": reader, "IDENTITY_DB_PASSWORD": identity,
                     "IDENTITY_WORKER_DB_PASSWORD": worker},
                stdout=log, stderr=subprocess.STDOUT, timeout=90)

        db_env = {key: os.environ[key] for key in ("PATH", "LANG", "TMPDIR") if key in os.environ}
        db_env.update(PGHOST="127.0.0.1", PGPORT="15478", PGDATABASE="campus",
                      LF_IDENTITY_OUTBOX_KEY=secrets.token_hex(32))
        core_env = dict(db_env, PORT="14080", LF_HTTP_HOST="127.0.0.1", PGUSER="core_reader", PGPASSWORD=reader,
                        LF_IDENTITY_DB_USER="core_identity", LF_IDENTITY_DB_PASSWORD=identity,
                        LF_CURSOR_SECRET=secrets.token_hex(32),
                        LF_GOOGLE_WEB_CLIENT_ID=auth["LF_GOOGLE_WEB_CLIENT_ID"],
                        LF_MATCHING_ORIGIN="http://127.0.0.1:18776", LF_MATCHING_TOKEN=token,
                        LF_MATCHING_MIN_SCORE="0.88", LF_PUBLIC_GATEWAY_ORIGIN=f"https://{phone_ip or '10.0.2.2'}:45933")
        launch("core", ("node", "apps/core/dist/api.js"), core_env)
        launch("https", ("node", "infra/demo/run2-fixtures.mjs", "https", STATE, phone_ip or "127.0.0.1"))
        if not phone:
            emulator_args = [EMULATOR, "-avd", os.environ.get("LF_RUN2_AVD", "LostFound_Acceptance_API36"),
                             "-port", "5566", "-no-audio", "-no-snapshot-save", "-read-only"]
            if headless:
                emulator_args.append("-no-window")
            launch("emulator", emulator_args)
        wait_until(lambda: ready("http://127.0.0.1:14080/ready"), 45, "Core", children)
        wait_until(lambda: ready("http://127.0.0.1:18776/ready"), 300, "SigLIP 2", children)
        run("node", "infra/demo/run2-fixtures.mjs", "seed", STATE,
            env={**os.environ, "LF_DEMO_ADMIN_PASSWORD": admin}, timeout=150)
        if auth["LF_RESEND_API_KEY"]:
            worker_env = dict(db_env, PGUSER="identity_worker", PGPASSWORD=worker,
                              LF_RESEND_API_KEY=auth["LF_RESEND_API_KEY"],
                              LF_RESEND_FROM_EMAIL=auth["LF_RESEND_FROM_EMAIL"])
            launch("worker", ("node", "apps/core/dist/worker.js"), worker_env)

        def booted():
            result = subprocess.run((*TARGET, "shell", "getprop", "sys.boot_completed"),
                                    capture_output=True, text=True, timeout=6)
            return result.returncode == 0 and result.stdout.strip() == "1"

        if not phone:
            wait_until(booted, 420, "Android", children)
            run(*TARGET, "install", "-r", APK, timeout=90)
            run(*TARGET, "shell", "wm", "dismiss-keyguard", timeout=10)
            run(*TARGET, "shell", "am", "start", "-n", ACTIVITY, timeout=20)
        deadline = time.monotonic() + minutes * 60
        save_status("ready", expires=time.time() + minutes * 60, phone_ip=phone_ip,
                    google=bool(auth["LF_GOOGLE_WEB_CLIENT_ID"]), mail=bool(auth["LF_RESEND_API_KEY"]))
        print("Demo sẵn sàng. Ngưỡng cosine 0,88.", flush=True)
        while not STOP.exists() and time.monotonic() < deadline:
            for name, process in children:
                if process.poll() is not None:
                    raise RuntimeError(f"{name} đã thoát. Xem log trong {STATE}.")
            time.sleep(1)
        save_status("stopping")
    except InterruptedError:
        save_status("stopping")
    except Exception as error:
        print(error, file=sys.stderr, flush=True)
        save_status("failed", error=str(error))
        raise
    finally:
        if any(name == "emulator" for name, _ in children):
            try:
                subprocess.run((*TARGET, "emu", "kill"), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8)
            except (OSError, subprocess.TimeoutExpired) as error:
                print(f"ADB chưa tắt được emulator: {error}", file=sys.stderr)
        for _, process in reversed(children):
            if process.poll() is None:
                process.terminate()
        for _, process in reversed(children):
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        if db_id is not None and owned_db():
            subprocess.run(("docker", "stop", "-t", "3", db_id), timeout=15, check=False)


def status_data():
    return json.loads(STATUS.read_text()) if STATUS.is_file() else {"phase": "starting"}


def active(lock):
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        return True
    fcntl.flock(lock, fcntl.LOCK_UN)
    return False


def start(args, lock):
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print("Demo đang chạy hoặc đang khởi động. Dùng status để kiểm tra.")
        return
    if not args.phone and not APK.is_file():
        run("infra/demo/build-phone-apk.sh", "--emulator")
    for item in (PYTHON, BASE / "model.safetensors", ADAPTER / "adapter_model.safetensors",
                 *((APK, ADB, EMULATOR) if not args.phone else ())):
        if not item.is_file():
            raise RuntimeError(f"Thiếu {item}. Kiểm tra APK QA hoặc chạy setup để cài model.")
    STOP.unlink(missing_ok=True)
    (STATE / "checks.json").unlink(missing_ok=True)
    if owned_db():
        run("docker", "stop", "-t", "3", DB, timeout=15)
    save_status("starting")
    command = [sys.executable, str(Path(__file__).resolve()), "_serve", "--minutes", str(args.minutes)]
    if args.headless:
        command.append("--headless")
    if args.phone:
        command.append("--phone")
    with (STATE / "demo.log").open("w") as log:
        child = subprocess.Popen(command, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT,
                                 start_new_session=True, pass_fds=(lock.fileno(),))
    # The supervisor keeps the lock while detached. Close this process's copy.
    lock.close()
    print(f"Đang bật Run 2. Log: {STATE / 'demo.log'}", flush=True)
    while child.poll() is None:
        status = status_data()
        if status["phase"] == "ready":
            print(f"Demo sẵn sàng trong {args.minutes} phút. Ngưỡng cosine 0,88.")
            if args.phone:
                print(f"Điện thoại cùng Wi-Fi: https://{status['phone_ip']}:45933")
            print(f"Google: {'đã cấu hình' if status['google'] else 'chưa cấu hình'}. "
                  f"Email OTP: {'đã cấu hình' if status['mail'] else 'chưa cấu hình'}.")
            print("Đăng nhập run2demo@example.test / Run2Demo2026 → Hồ sơ → Bài mất.")
            return
        time.sleep(1)
    raise RuntimeError(f"Khởi động chưa hoàn tất. Xem {STATE / 'demo.log'}.")


def main():
    os.umask(0o077)
    STATE.mkdir(parents=True, exist_ok=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("setup", "start", "stop", "status", "_serve"))
    parser.add_argument("--minutes", type=int, default=15)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--headless", action="store_true")
    mode.add_argument("--phone", action="store_true")
    args = parser.parse_args()
    if args.minutes < 1:
        parser.error("--minutes phải từ 1 trở lên.")
    if args.command == "_serve":
        serve(args.minutes, args.headless, args.phone)
        return
    with (STATE / "run.lock").open("ab") as lock:
        if args.command == "setup":
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            setup()
        elif args.command == "start":
            start(args, lock)
        elif args.command == "status":
            if active(lock):
                status = status_data()
                if status["phase"] == "ready":
                    remaining = max(0, int(status["expires"] - time.time() + 59) // 60)
                    print(f"Đang chạy, ngưỡng 0,88, còn khoảng {remaining} phút.")
                else:
                    print(f"Trạng thái: {status['phase']}. Log: {STATE / 'demo.log'}")
            else:
                print("Demo đang tắt.")
        elif active(lock):
            STOP.touch()
            for _ in range(45):
                if not active(lock):
                    print("Đã tắt demo.")
                    return
                time.sleep(1)
            raise RuntimeError(f"Demo vẫn đang dừng. Xem {STATE / 'demo.log'}.")
        else:
            print("Demo đang tắt.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, subprocess.SubprocessError) as error:
        raise SystemExit(str(error))
