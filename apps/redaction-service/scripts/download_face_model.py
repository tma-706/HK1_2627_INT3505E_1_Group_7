"""Download a pinned OpenCV YuNet ONNX model; no application data is sent."""
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen


REVISION = "d4938dfc9d4ec5d098bfa33e98b3f3345a236586"
SHA256 = "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"
BASE = f"https://huggingface.co/opencv/opencv_zoo/resolve/{REVISION}/models/face_detection_yunet"
NAME = "face_detection_yunet_2023mar.onnx"


def download(url, limit):
    with urlopen(url, timeout=30) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError("Unexpected download size")
    return data


def main():
    destination = Path(__file__).resolve().parents[1] / "models/yunet"
    weight = download(f"{BASE}/{NAME}", 1_000_000)
    if hashlib.sha256(weight).hexdigest() != SHA256:
        raise ValueError("YuNet checksum mismatch; no model written")
    license_text = download(f"{BASE}/LICENSE", 100_000).decode("utf-8")
    if "MIT License" not in license_text:
        raise ValueError("Unexpected model license")
    destination.mkdir(parents=True, exist_ok=True)
    (destination / NAME).write_bytes(weight)
    (destination / "LICENSE").write_text(license_text, encoding="utf-8")
    provenance = {"model": NAME, "source": f"{BASE}/{NAME}", "revision": REVISION,
                  "sha256": SHA256, "bytes": len(weight), "license": "MIT",
                  "upstream": "https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet"}
    (destination / "provenance.json").write_text(json.dumps(provenance, indent=2), encoding="utf-8")
    print(f"YuNet verified: {len(weight)} bytes -> {destination}")


if __name__ == "__main__":
    main()
