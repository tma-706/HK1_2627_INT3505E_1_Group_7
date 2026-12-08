"""Shared image, geometry, text, JSON, and memory utilities."""
import json
import os
import re
import threading
import time
import unicodedata

import cv2
import numpy as np
import psutil
from PIL import Image, ImageOps

IMAGE_EXT = {".jpg", ".jpeg", ".png"}

class RamWatcher(threading.Thread):
    """Ghi RAM cao nhất, tự tắt script nếu vượt giới hạn để máy không treo."""

    def __init__(self, limit_gb):
        super().__init__(daemon=True)
        self.limit_gb = limit_gb
        self.peak_gb = 0.0

    def run(self):
        process = psutil.Process()
        while True:
            used = process.memory_info().rss / 1024**3
            self.peak_gb = max(self.peak_gb, used)
            if used > self.limit_gb:
                print(f"\nDỪNG: RAM {used:.1f} GB vượt {self.limit_gb} GB", flush=True)
                os._exit(1)
            time.sleep(0.05)


def load_image(path, max_side):
    """Xoay đúng chiều theo EXIF, chuyển RGB, thu nhỏ."""
    with Image.open(path) as source:
        image = ImageOps.exif_transpose(source).convert("RGB")
    image.thumbnail((max_side, max_side))
    return image


def unaccent(text):
    text = text.translate(str.maketrans({"đ": "d", "Đ": "D", "Ð": "D", "ð": "d"}))
    return "".join(c for c in unicodedata.normalize("NFD", text)
                   if not unicodedata.combining(c)).upper()


def normalize(text):
    return re.sub(r"[^A-Z0-9]", "", unaccent(text))


def crop_line(rgb, polygon):
    """Paddle trả tứ giác TL, TR, BR, BL; nắn thẳng dòng, giữ RGB."""
    points = np.asarray(polygon, dtype=np.float32)
    if points.shape != (4, 2) or not np.isfinite(points).all():
        raise ValueError("Polygon dòng phải là tứ giác hữu hạn")
    tl, tr, br, bl = points
    width = max(2, round(max(np.linalg.norm(tr - tl), np.linalg.norm(br - bl))))
    height = max(2, round(max(np.linalg.norm(bl - tl), np.linalg.norm(br - tr))))
    target = np.array([[0, 0], [width - 1, 0], [width - 1, height - 1],
                       [0, height - 1]], dtype=np.float32)
    matrix = cv2.getPerspectiveTransform(points, target)
    return cv2.warpPerspective(rgb, matrix, (width, height),
                               flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
