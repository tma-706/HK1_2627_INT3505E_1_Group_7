"""Local CPU model loading and recognition of every detected text line."""
import os
import sys
import math

import numpy as np

from .common import crop_line
from .paths import MODEL_DIR, REVISION, ROOT


def assess_ocr_quality(lines, policy):
    """Review signals only: keep both models' original text and scores intact."""
    issues = []
    if not any((line.get("latin", "") or line.get("vietnamese", "")).strip() for line in lines):
        issues.append({"reason": "empty_ocr"})
    for index, line in enumerate(lines):
        reference = line.get("index", index)
        if not (line.get("latin", "") or line.get("vietnamese", "")).strip():
            issues.append({"reason": "empty_ocr_line", "line": reference})
        for key in ("latin_confidence", "vi_confidence"):
            value = line.get(key)
            if value is not None and (not math.isfinite(value) or value < policy.get("min_ocr_confidence", 0.8)):
                issues.append({"reason": "low_ocr_confidence", "line": reference,
                               "score_name": key, "score": value})
        digits = ["".join(c for c in line.get(key, "") if c.isdigit())
                  for key in ("latin", "vietnamese")]
        if digits[0] != digits[1]:
            issues.append({"reason": "digit_models_disagree", "line": reference})
    return issues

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


def read_all_lines(image, result, recognizer):
    texts, polys = result["rec_texts"], result["rec_polys"]
    if len(texts) != len(polys):
        raise ValueError("rec_texts/rec_polys lệch nhau")
    rgb, lines = np.asarray(image), []
    for index, (latin, poly) in enumerate(zip(texts, polys)):
        crop = crop_line(rgb, poly)
        if crop.shape[0] >= 1.5 * crop.shape[1]:
            crop = np.rot90(crop).copy()
        vi, confidence = recognizer(crop)  # Đọc cả dòng có số, không bỏ qua.
        words, regions = result.get("text_word", []), result.get("text_word_region", [])
        word_entries = []
        if index < len(words) and index < len(regions) and len(words[index]) == len(regions[index]):
            word_entries = [{"text": text, "polygon": np.asarray(region).tolist()}
                            for text, region in zip(words[index], regions[index])]
        lines.append({"index": index, "polygon": np.asarray(poly).tolist(),
                      "latin": latin, "latin_confidence": float(result["rec_scores"][index]),
                      "vietnamese": vi, "vi_confidence": float(confidence), "words": word_entries})
    return lines


def make_ocr(threads):
    # Trước đây benchmark_ocr thiết lập biến này khi import. Luồng mới tự
    # quản lý cache để không phụ thuộc side effect của benchmark hoặc ghi ra home.
    os.environ.setdefault("PADDLE_PDX_CACHE_HOME", str(ROOT / "models"))
    os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    from paddleocr import PaddleOCR
    return PaddleOCR(
        text_detection_model_name="PP-OCRv5_mobile_det",
        text_recognition_model_name="latin_PP-OCRv5_mobile_rec",
        text_detection_model_dir=str(ROOT / "models/official_models/PP-OCRv5_mobile_det"),
        text_recognition_model_dir=str(ROOT / "models/official_models/latin_PP-OCRv5_mobile_rec"),
        use_doc_orientation_classify=False, use_doc_unwarping=False,
        use_textline_orientation=False, device="cpu", cpu_threads=threads,
        return_word_box=True)
