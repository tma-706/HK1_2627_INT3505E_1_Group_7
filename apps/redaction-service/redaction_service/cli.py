"""OCR all text for the backend; redact identifiers, addresses, codes and faces."""
import argparse
import statistics
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

from .common import IMAGE_EXT, RamWatcher, load_image, write_json
from .documents import group_documents
from .masking import apply_policy
from .faces import FaceDetector
from .ocr import assess_ocr_quality, load_recognizer, make_ocr, read_all_lines
from .paths import DEFAULT_POLICY, OUTPUT_DIR, REVISION
from .policy import load_policy
from .publication import save_outputs
from .visual import apply_visual_redactions

def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--images", type=Path, required=True, help="File ảnh hoặc thư mục ảnh đầu vào")
    parser.add_argument("--out", type=Path, default=OUTPUT_DIR / "redaction" / "latest")
    parser.add_argument("--policy", type=Path, default=DEFAULT_POLICY)
    parser.add_argument("--threads", type=int, default=8)
    parser.add_argument("--max-side", type=int, default=1600)
    parser.add_argument("--ram-limit", type=float, default=6)
    args = parser.parse_args()
    if min(args.threads, args.max_side, args.ram_limit) <= 0:
        parser.error("Tham số giới hạn phải dương")
    if args.images.is_file():
        if args.images.suffix.lower() not in IMAGE_EXT:
            parser.error("File đầu vào phải là JPG, JPEG hoặc PNG")
        paths = [args.images]
    elif args.images.is_dir():
        paths = sorted(p for p in args.images.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXT)
    else:
        parser.error("Không tìm thấy file hoặc thư mục ảnh")
    if not paths or len({p.stem for p in paths}) != len(paths):
        parser.error("Không có ảnh hoặc trùng tên stem")
    policy = load_policy(args.policy)
    face_detector = FaceDetector(policy) if policy.get("redact_faces", False) else None
    for name in ("public", "private/ocr", "private/masks"):
        (args.out / name).mkdir(parents=True, exist_ok=True)
    watcher = RamWatcher(args.ram_limit)
    watcher.start()
    ocr, recognizer = make_ocr(args.threads), load_recognizer(args.threads)
    stats = []
    for path in paths:
        start = time.perf_counter()
        image = load_image(path, args.max_side)
        result = ocr.predict(np.asarray(image)[:, :, ::-1].copy())[0]
        # Sửa hướng trang 90 độ khi phần lớn tứ giác chữ dựng dọc.
        tall = [np.linalg.norm(p[3] - p[0]) > 1.5 * np.linalg.norm(p[1] - p[0])
                for p in np.asarray(result["dt_polys"])]
        rotation = 90 if len(tall) >= 3 and sum(tall) / len(tall) > 0.6 else 0
        if rotation:
            image = image.transpose(Image.Transpose.ROTATE_90)
            result = ocr.predict(np.asarray(image)[:, :, ::-1].copy())[0]
        lines = read_all_lines(image, result, recognizer)
        documents, rows, grouping = group_documents(image, lines, policy)
        masked, mask, actions, review = apply_policy(image, result, lines, rows, policy)
        quality = assess_ocr_quality(lines, policy)
        review = sorted(set(review) | {issue["reason"] for issue in quality} | set(grouping["review_reasons"]))
        masked, mask, visual_actions, visual_review, visual_stats = apply_visual_redactions(
            image, mask, policy, face_detector, rows)
        actions.extend(visual_actions)
        review = sorted(set(review) | set(visual_review))
        payload = {"schema_version": 2, "source_file": path.name,
                   "coordinate_space": {"width": image.width, "height": image.height,
                                        "rotation_ccw": rotation},
                   "full_text": "\n".join(row["vietnamese"] for row in rows),
                   "lines": lines, "rows": rows,
                   "documents": documents, "document_grouping": grouping,
                   "dt_polys": np.asarray(result["dt_polys"]).tolist(),
                   "redactions": actions, "review_reasons": review,
                   "quality_issues": quality, "visual_detection": visual_stats, "policy": policy,
                   "viesvtr_revision": REVISION}
        save_outputs(args.out, path.stem, masked, mask, payload)
        seconds = time.perf_counter() - start
        stats.append({"image": path.name, "seconds": seconds,
                      "ocr_regions": len(lines), "redacted_regions": len(actions),
                      "documents": len(documents), "document_grouping_status": grouping["status"],
                      "document_grouping_seconds": grouping["seconds"],
                      **visual_stats, "rotation_ccw": rotation,
                      "review_reasons": review, "publication_status": payload["publication_status"],
                      "public_image": payload["public_image"], "private_candidate": payload["private_candidate"]})
        print(f"{path.name}: {seconds:.2f}s; OCR {len(lines)} vùng; "
              f"che {len(actions)} vùng; nhóm tài liệu {len(documents)}; xoay {rotation}°; review={review}", flush=True)
    write_json(args.out / "private/summary.json", {"images": stats,
               "median_seconds": statistics.median(s["seconds"] for s in stats),
               "peak_ram_gb": watcher.peak_gb, "policy": policy})
    print(f"Ảnh đã che: {(args.out / 'public').resolve()}")
    print(f"OCR cho backend: {(args.out / 'private/ocr').resolve()}")
