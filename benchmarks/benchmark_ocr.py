"""Đo tốc độ + RAM của OCR và xuất thử ảnh đã che chữ.

  python benchmark_ocr.py                 # tự tạo 10 thẻ SV giả
  python benchmark_ocr.py --images anh/   # dùng ảnh trong thư mục của bạn
  python benchmark_ocr.py --threads 4     # thử số luồng khác

Đặt tên ảnh kiểu MSSV_nhom_so.jpg (vd 2099000017_xa_1.jpg) để script tự chấm điểm.
Kết quả từng ảnh được ghi vào ket_qua/ket_qua.csv.

Đây là bản thử: chỉ che CHỮ, chưa che mặt và QR.
"""
import argparse
import csv
import os
import random
import re
import statistics
import sys
import threading
import time
import unicodedata
from pathlib import Path

import numpy as np
import psutil
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

# Model tải về thư mục models/ cạnh file này. Phải đặt trước khi import paddleocr.
os.environ.setdefault("PADDLE_PDX_CACHE_HOME", str(Path(__file__).resolve().parent / "models"))

# Chỉ các dòng khớp NGUYÊN DÒNG mới được giữ lại, còn lại che hết.
SAFE_LINES = ["THẺ SINH VIÊN", "STUDENT CARD", "TRƯỜNG ĐẠI HỌC MẪU"]
STUDENT_ID = re.compile(r"(?<!\d)\d{10}(?!\d)")  # sửa theo format MSSV trường bạn
IMAGE_EXT = {".jpg", ".jpeg", ".png"}


def normalize(text):
    """Bỏ dấu, viết hoa, chỉ giữ chữ và số."""
    text = text.replace("đ", "d").replace("Đ", "D")
    text = unicodedata.normalize("NFD", text)
    return re.sub(r"[^A-Z0-9]", "", text.upper())


SAFE = {normalize(s) for s in SAFE_LINES}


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


def load_font(size):
    for name in ("arial.ttf", "DejaVuSans.ttf", "/System/Library/Fonts/Supplemental/Arial.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    sys.exit("Không tìm thấy font Arial/DejaVu. Hãy dùng --images với ảnh có sẵn.")


def make_fake_cards(folder, count=10):
    """Tạo thẻ giả cỡ ảnh điện thoại, hơi nghiêng và mờ. Trả về {tên file: MSSV}."""
    folder.mkdir(parents=True, exist_ok=True)
    rng = random.Random(42)
    expected = {}
    for i in range(count):
        student_id = f"2099{rng.randint(0, 999999):06d}"
        card = Image.new("RGB", (2400, 1500), "white")
        draw = ImageDraw.Draw(card)
        draw.text((700, 90), "TRƯỜNG ĐẠI HỌC MẪU", font=load_font(100), fill="navy")
        draw.text((850, 260), "THẺ SINH VIÊN", font=load_font(120), fill="darkred")
        lines = ["Họ tên: Nguyễn Văn Mẫu", f"MSSV: {student_id}", "Ngày sinh: 01/01/2005"]
        for row, line in enumerate(lines):
            draw.text((800, 550 + row * 200), line, font=load_font(90), fill="black")
        photo = Image.new("RGB", (3200, 2400), (120, 105, 90))
        photo.paste(card, (400, 450))
        photo = photo.rotate(rng.uniform(-5, 5), fillcolor=(120, 105, 90))
        photo = photo.filter(ImageFilter.GaussianBlur(rng.uniform(0, 3)))
        name = f"the_gia_{i + 1:02d}.jpg"
        photo.save(folder / name, quality=85)
        expected[name] = student_id
    return expected


def load_image(path, max_side):
    """Xoay đúng chiều theo EXIF, chuyển RGB, thu nhỏ."""
    with Image.open(path) as source:
        image = ImageOps.exif_transpose(source).convert("RGB")
    image.thumbnail((max_side, max_side))
    return image


def mask_text(image, result):
    """Che mọi vùng chữ, trừ các dòng an toàn."""
    keep = {
        np.asarray(poly).astype(int).tobytes()
        for text, poly in zip(result["rec_texts"], result["rec_polys"])
        if normalize(text) in SAFE
    }
    masked = image.copy()
    draw = ImageDraw.Draw(masked)
    for poly in result["dt_polys"]:
        points = np.asarray(poly).astype(int)
        if points.tobytes() in keep:
            continue
        corners = [tuple(map(int, p)) for p in points]
        draw.polygon(corners, fill="black")
        # Viền dày làm phần đệm quanh chữ
        pad = max(6, int(np.linalg.norm(points[0] - points[-1]) * 0.3))
        draw.line(corners + corners[:2], fill="black", width=pad, joint="curve")
    return masked


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    parser.add_argument("--images", type=Path)
    parser.add_argument("--out", type=Path, default=Path("ket_qua"))
    parser.add_argument("--threads", type=int, default=8)
    parser.add_argument("--max-side", type=int, default=1600)
    parser.add_argument("--ram-limit", type=float, default=6.0, help="GB")
    args = parser.parse_args()

    expected = {}
    folder = args.images
    if folder is None:
        folder = args.out / "anh_goc"
        expected = make_fake_cards(folder)
        paths = [folder / name for name in expected]
    else:
        if not folder.is_dir():
            sys.exit(f"Không thấy thư mục {folder}")
        paths = sorted(p for p in folder.iterdir() if p.suffix.lower() in IMAGE_EXT)
        # Đáp án lấy từ tên file: MSSV_nhom_so.jpg
        for p in paths:
            first = p.stem.split("_")[0]
            if STUDENT_ID.fullmatch(first):
                expected[p.name] = first
    if not paths:
        sys.exit(f"Không có ảnh JPG/PNG trong {folder}")
    masked_dir = args.out / "da_che"
    masked_dir.mkdir(parents=True, exist_ok=True)

    watcher = RamWatcher(args.ram_limit)
    watcher.start()

    print("Đang load model (lần đầu sẽ tải về)...", flush=True)
    start = time.perf_counter()
    from paddleocr import PaddleOCR

    ocr = PaddleOCR(
        text_detection_model_name="PP-OCRv5_mobile_det",
        text_recognition_model_name="latin_PP-OCRv5_mobile_rec",
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        device="cpu",
        cpu_threads=args.threads,
    )
    print(f"Load xong: {time.perf_counter() - start:.1f}s")

    # Chạy nháp một lần, không tính giờ
    ocr.predict(np.asarray(load_image(paths[0], args.max_side))[:, :, ::-1].copy())

    times, rows, groups = [], [], {}
    for path in paths:
        start = time.perf_counter()
        image = load_image(path, args.max_side)
        result = ocr.predict(np.asarray(image)[:, :, ::-1].copy())[0]  # RGB -> BGR
        masked = mask_text(image, result)
        masked.save(masked_dir / f"{path.stem}.png")
        times.append(time.perf_counter() - start)

        found = STUDENT_ID.findall(" | ".join(result["rec_texts"]))
        note = ""
        group = ""
        if path.name in expected:
            ok = expected[path.name] in found
            parts = path.stem.split("_")
            group = parts[1] if args.images and len(parts) > 1 else "the_gia"
            groups.setdefault(group, []).append(ok)
            note = "ĐÚNG" if ok else f"SAI (gốc {expected[path.name]})"
        print(f"{path.name}: {times[-1]:.2f}s  MSSV={found or 'không thấy'} {note}")
        rows.append([path.name, group, expected.get(path.name, ""), " ".join(found),
                     note.split(" ")[0], f"{times[-1]:.2f}", ""])

    print("\n===== KẾT QUẢ =====")
    print(f"Trung vị : {statistics.median(times):.2f}s/ảnh")
    print(f"Chậm nhất: {max(times):.2f}s")
    print(f"RAM đỉnh : {watcher.peak_gb:.2f} GB")
    if expected:
        results = [ok for group in groups.values() for ok in group]
        print(f"MSSV đúng: {sum(results)}/{len(results)}")
        for name, group in groups.items():
            print(f"  - {name}: {sum(group)}/{len(group)}")
    # utf-8-sig để Excel đọc đúng tiếng Việt
    with open(args.out / "ket_qua.csv", "w", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        writer.writerow(["anh", "nhom", "mssv_goc", "mssv_doc_duoc", "ket_qua", "giay", "con_lo_chu"])
        writer.writerows(rows)
    print(f"Bảng kết quả: {(args.out / 'ket_qua.csv').resolve()}")
    print(f"Ảnh đã che: {masked_dir.resolve()}")


if __name__ == "__main__":
    main()
