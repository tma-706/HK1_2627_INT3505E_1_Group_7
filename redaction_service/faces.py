"""CPU face detection only: no identity recognition, embeddings or remote calls."""
import hashlib
import math
from pathlib import Path

import cv2
import numpy as np

from .paths import ROOT


MODEL_PATH = ROOT / "models/yunet/face_detection_yunet_2023mar.onnx"
MODEL_SHA256 = "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"


def face_region(face, image_size, scale, margin):
    """Convert a measured detector box to a padded, image-clipped mask polygon."""
    values = np.asarray(face, dtype=float)
    if values.size < 5 or not np.isfinite(values).all():
        raise ValueError("Invalid face detection")
    x, y, width, height = values[:4]
    if width <= 0 or height <= 0:
        raise ValueError("Invalid face dimensions")
    sx, sy = scale
    x, width, y, height = x / sx, width / sx, y / sy, height / sy
    image_width, image_height = image_size
    left = max(0, math.floor(x - margin * width))
    top = max(0, math.floor(y - margin * height))
    right = min(image_width - 1, math.ceil(x + (1 + margin) * width))
    bottom = min(image_height - 1, math.ceil(y + (1 + margin) * height))
    if left >= right or top >= bottom:
        raise ValueError("Face outside image")
    return {"reason": "face", "model": "yunet_2023mar", "confidence": float(values[-1]),
            "detected_box": [x, y, width, height],
            "polygon": [[left, top], [right, top], [right, bottom], [left, bottom]]}


class FaceDetector:
    def __init__(self, policy, model_path=MODEL_PATH):
        model_path = Path(model_path)
        if not model_path.is_file():
            raise RuntimeError("Missing YuNet model. Run: .\\venv\\Scripts\\python scripts/download_face_model.py")
        if hashlib.sha256(model_path.read_bytes()).hexdigest() != MODEL_SHA256:
            raise RuntimeError("YuNet model checksum mismatch")
        self.max_side = int(policy.get("face_max_side", 640))
        self.margin = float(policy.get("face_margin_ratio", 0.2))
        self.threshold = float(policy.get("face_score_threshold", 0.7))
        if self.max_side < 32 or not 0 <= self.margin <= 0.5 or not 0 < self.threshold < 1:
            raise ValueError("Invalid face detection policy")
        self.detector = cv2.FaceDetectorYN.create(
            str(model_path), "", (320, 320), self.threshold, 0.3, 5000,
            cv2.dnn.DNN_BACKEND_OPENCV, cv2.dnn.DNN_TARGET_CPU)

    def detect(self, image):
        factor = min(1.0, self.max_side / max(image.size))
        width, height = max(1, round(image.width * factor)), max(1, round(image.height * factor))
        bgr = np.asarray(image.convert("RGB"))[:, :, ::-1].copy()
        if (width, height) != image.size:
            bgr = cv2.resize(bgr, (width, height), interpolation=cv2.INTER_AREA)
        self.detector.setInputSize((width, height))
        _, faces = self.detector.detect(bgr)
        if faces is None:
            return []
        return [face_region(face, image.size, (width / image.width, height / image.height), self.margin)
                for face in faces if float(face[-1]) >= self.threshold]
