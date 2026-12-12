"""Benchmark Paddle + VieSVTR v7 ONNX trên CPU, chỉ dùng thẻ giả.

VieSVTR: MLCV Lab, UIT (VNU-HCM), CC BY-NC 4.0.
Mã nguồn đã kiểm tra và trọng số nằm trong models/viesvtr tại REVISION.
Không sửa baseline; không dùng đáp án để nhận dạng.
"""
import argparse
import csv
from datetime import datetime
from difflib import SequenceMatcher
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import re
import statistics
import sys
import time
import unicodedata

import cv2
import numpy as np
from PIL import Image, ImageDraw

from .benchmark_ocr import (
    IMAGE_EXT, RamWatcher, SAFE_LINES, STUDENT_ID, load_image, make_fake_cards,
)

ROOT = Path(__file__).resolve().parent.parent
MODEL_DIR = ROOT / "models" / "viesvtr"
REVISION = "61bcfb92a1010a01b8d7ed59961419667abe655f"
NAME_LABELS = ("HOTEN", "HOVATEN", "FULLNAME")
DATE = re.compile(r"(?<!\d)(\d{2}/\d{2}/\d{4})(?!\d)")


def unaccent(text):
    text = text.translate(str.maketrans({"đ": "d", "Đ": "D", "Ð": "D", "ð": "d"}))
    return "".join(c for c in unicodedata.normalize("NFD", text)
                   if not unicodedata.combining(c)).upper()


def normalize(text):
    return re.sub(r"[^A-Z0-9]", "", unaccent(text))


def normalized_name(text):
    return " ".join(re.sub(r"[^A-Z0-9\s]", " ", unaccent(text)).split())


def similar(text, choices, threshold):
    return any(SequenceMatcher(None, normalize(text), normalize(s)).ratio() >= threshold
               for s in choices)


def has_digit(text):
    return any(c.isdigit() for c in text)


def name_value(text):
    label, colon, value = text.partition(":")
    if colon and similar(label, NAME_LABELS, 0.8):
        return value.strip() or None
    return None


def can_keep(latin, vietnamese):
    # Cả hai lượt phải có kết quả, không chữ số. Không giữ theo chuỗi con.
    return bool(latin.strip() and vietnamese and vietnamese.strip()
                and not has_digit(latin) and not has_digit(vietnamese)
                and (similar(vietnamese, SAFE_LINES, 0.85)
                     or name_value(vietnamese) is not None))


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


def polygon_key(poly):
    # Chỉ miễn che khi tọa độ khớp chính xác, không ghép gần đúng vùng nhạy cảm.
    points = np.asarray(poly, dtype=np.float32)
    return (points.shape, points.tobytes())


def read_lines(image, result, recognizer):
    texts, polys = result["rec_texts"], result["rec_polys"]
    if len(texts) != len(polys):
        raise ValueError("rec_texts và rec_polys không cùng số phần tử")
    rgb = np.asarray(image)
    lines = []
    for index, (latin, poly) in enumerate(zip(texts, polys)):
        vietnamese, confidence, error = None, None, None
        if not has_digit(latin):
            try:
                vietnamese, confidence = recognizer(crop_line(rgb, poly))
                vietnamese = unicodedata.normalize("NFC", vietnamese).strip()
            except (ValueError, cv2.error) as exc:
                error = str(exc)  # Crop không hợp lệ: vẫn che.
        lines.append({"index": index, "polygon": np.asarray(poly).tolist(),
                      "latin": latin, "vietnamese": vietnamese,
                      "vi_confidence": confidence, "crop_error": error,
                      "keep": can_keep(latin, vietnamese)})
    return lines


def unique_or_none(values):
    values = set(values)
    return next(iter(values)) if len(values) == 1 else None


def extract_fields(lines):
    ids, dates, names, schools = [], [], [], []
    school_lines = [s for s in SAFE_LINES if normalize(s) not in
                    {normalize("THẺ SINH VIÊN"), normalize("STUDENT CARD")}]
    for line in lines:
        latin, vi = line["latin"], line["vietnamese"]
        # Chữ số lấy từ lượt Paddle, đúng phân công model.
        ids.extend(STUDENT_ID.findall(latin))
        for value in DATE.findall(latin):
            try:
                dates.append(datetime.strptime(value, "%d/%m/%Y").date().isoformat())
            except ValueError:
                pass
        if vi and not has_digit(latin) and not has_digit(vi):
            value = name_value(vi)
            if value:
                names.append(value)
            if similar(vi, school_lines, 0.85):
                schools.append(vi)  # Giữ nguyên chữ OCR, không thay bằng đáp án.
    full_name = unique_or_none(names)
    return {"student_id": unique_or_none(ids), "full_name": full_name,
            "full_name_normalized": normalized_name(full_name) if full_name else None,
            "date_of_birth": unique_or_none(dates), "school": unique_or_none(schools)}


def mask_text(image, dt_polys, lines):
    decisions = {}
    for line in lines:
        decisions.setdefault(polygon_key(line["polygon"]), []).append(line["keep"])
    keep, redact = [], []
    for poly in dt_polys:
        flags = decisions.get(polygon_key(poly), [])
        (keep if flags and all(flags) else redact).append(np.asarray(poly).astype(int))

    # Core luôn che; chỉ cắt phần đệm thừa khi nó đè lên một dòng giữ lại.
    core = Image.new("L", image.size, 0)
    padded = Image.new("L", image.size, 0)
    protected = Image.new("L", image.size, 0)
    core_draw, padded_draw = ImageDraw.Draw(core), ImageDraw.Draw(padded)
    for points in redact:
        corners = [tuple(map(int, p)) for p in points]
        core_draw.polygon(corners, fill=255)
        padded_draw.polygon(corners, fill=255)
        pad = max(6, int(np.linalg.norm(points[0] - points[-1]) * 0.3))
        padded_draw.line(corners + corners[:2], fill=255, width=pad, joint="curve")
    draw = ImageDraw.Draw(protected)
    for points in keep:
        corners = [tuple(map(int, p)) for p in points]
        draw.polygon(corners, fill=255)
        draw.line(corners + corners[:2], fill=255, width=4, joint="curve")
    mask = (np.asarray(core) > 0) | ((np.asarray(padded) > 0) &
                                                  (np.asarray(protected) == 0))
    output = np.array(image)
    output[mask] = 0
    return Image.fromarray(output), mask, len(keep)


def load_recognizer(threads):
    if (MODEL_DIR / "revision.txt").read_text().strip() != REVISION:
        raise RuntimeError("VieSVTR revision khác revision đã kiểm tra")
    # Chỉ import bản mã nguồn đã đọc, không trust_remote_code hay auto-update.
    sys.path.insert(0, str(MODEL_DIR))
    from viesvtr.infer import decode, preprocess
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(MODEL_DIR / "weights/viesvtr_v7.onnx"),
                                  sess_options=options, providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name

    def recognize(rgb):
        return decode(session.run(None, {input_name: preprocess(rgb)})[0][0])
    return recognize


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--images", type=Path)
    parser.add_argument("--out", type=Path, default=ROOT / "outputs" / "benchmarks" / "vietnamese")
    parser.add_argument("--threads", type=int, default=8)
    parser.add_argument("--max-side", type=int, default=1600)
    parser.add_argument("--ram-limit", type=float, default=6.0, help="GB")
    args = parser.parse_args()
    if min(args.threads, args.max_side, args.ram_limit) <= 0:
        parser.error("threads, max-side, ram-limit phải lớn hơn 0")

    expected = {}
    if args.images is None:
        folder = args.out / "anh_goc"
        expected = make_fake_cards(folder)
        paths = [folder / name for name in expected]
    else:
        folder = args.images
        if not folder.is_dir():
            parser.error(f"Không thấy thư mục {folder}")
        paths = sorted(p for p in folder.iterdir() if p.suffix.lower() in IMAGE_EXT)
        for path in paths:
            first = path.stem.split("_")[0]
            if STUDENT_ID.fullmatch(first):
                expected[path.name] = first
    if not paths:
        parser.error(f"Không có ảnh JPG/PNG trong {folder}")
    if len({p.stem for p in paths}) != len(paths):
        parser.error("Tên ảnh trùng stem sẽ ghi đè đầu ra; cần đổi tên trước khi chạy")
    for name in ("da_che", "fields", "audit", "masks"):
        (args.out / name).mkdir(parents=True, exist_ok=True)
    watcher = RamWatcher(args.ram_limit)
    watcher.start()
    start = time.perf_counter()
    from paddleocr import PaddleOCR
    ocr = PaddleOCR(
        text_detection_model_name="PP-OCRv5_mobile_det",
        text_recognition_model_name="latin_PP-OCRv5_mobile_rec",
        text_detection_model_dir=str(ROOT / "models/official_models/PP-OCRv5_mobile_det"),
        text_recognition_model_dir=str(ROOT / "models/official_models/latin_PP-OCRv5_mobile_rec"),
        use_doc_orientation_classify=False, use_doc_unwarping=False,
        use_textline_orientation=False, device="cpu", cpu_threads=args.threads,
    )
    recognizer = load_recognizer(args.threads)
    load_seconds = time.perf_counter() - start
    print(f"Load xong: {load_seconds:.1f}s; VieSVTR {REVISION}", flush=True)
    # Warm-up cả hai model, không tính vào thời gian từng ảnh như baseline.
    warm = load_image(paths[0], args.max_side)
    warm_result = ocr.predict(np.asarray(warm)[:, :, ::-1].copy())[0]
    read_lines(warm, warm_result, recognizer)

    times, rows, groups = [], [], {}
    for path in paths:
        start = time.perf_counter()
        image = load_image(path, args.max_side)
        result = ocr.predict(np.asarray(image)[:, :, ::-1].copy())[0]
        lines = read_lines(image, result, recognizer)
        fields = extract_fields(lines)  # Luôn đọc từ ảnh gốc trước khi che.
        masked, mask, kept = mask_text(image, result["dt_polys"], lines)
        write_json(args.out / "fields" / f"{path.stem}.json", fields)
        masked.save(args.out / "da_che" / f"{path.stem}.png")
        elapsed = time.perf_counter() - start
        times.append(elapsed)
        # Audit và mask phục vụ soát, nằm ngoài thời gian so sánh baseline.
        Image.fromarray(mask.astype(np.uint8) * 255).save(args.out / "masks" / f"{path.stem}.png")
        write_json(args.out / "audit" / f"{path.stem}.json",
                   {"lines": lines, "dt_polys": np.asarray(result["dt_polys"]).tolist(),
                    "kept_detection_count": kept, "seconds": elapsed})
        found = STUDENT_ID.findall(" | ".join(line["latin"] for line in lines))
        note, group = "", ""
        if path.name in expected:
            ok = expected[path.name] in found
            parts = path.stem.split("_")
            group = parts[1] if args.images and len(parts) > 1 else "the_gia"
            groups.setdefault(group, []).append(ok)
            note = "ĐÚNG" if ok else "SAI"
        print(f"{path.name}: {elapsed:.2f}s MSSV={found} {note}; "
              f"giữ {kept}/{len(result['dt_polys'])}; họ tên={fields['full_name']}", flush=True)
        rows.append([path.name, group, expected.get(path.name, ""), " ".join(found),
                     note, f"{elapsed:.2f}", ""])

    packages = {name: importlib.metadata.version(name) for name in
                ("onnxruntime", "huggingface_hub", "flatbuffers", "paddleocr",
                 "paddlepaddle", "opencv-contrib-python", "numpy")}
    summary = {"images": len(paths), "median_seconds": statistics.median(times),
               "max_seconds": max(times), "peak_ram_gb": watcher.peak_gb,
               "load_seconds": load_seconds, "groups": {name: {"correct": sum(g), "total": len(g)}
                                                        for name, g in groups.items()},
               "viesvtr_revision": REVISION, "packages": packages,
               "threads": args.threads, "max_side": args.max_side,
               "baseline_sha256": hashlib.sha256((ROOT / "benchmarks" / "benchmark_ocr.py").read_bytes()).hexdigest()}
    write_json(args.out / "summary.json", summary)
    with (args.out / "ket_qua.csv").open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        writer.writerow(["anh", "nhom", "mssv_goc", "mssv_doc_duoc", "ket_qua", "giay", "con_lo_chu"])
        writer.writerows(rows)
    print("\n===== KẾT QUẢ =====")
    print(f"Trung vị : {statistics.median(times):.2f}s/ảnh")
    print(f"Chậm nhất: {max(times):.2f}s")
    print(f"RAM đỉnh : {watcher.peak_gb:.2f} GB")
    for name, group in groups.items():
        print(f"MSSV đúng - {name}: {sum(group)}/{len(group)}")
    print(f"Đầu ra: {args.out.resolve()}")


if __name__ == "__main__":
    main()
