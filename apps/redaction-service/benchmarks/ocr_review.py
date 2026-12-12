"""Score manually annotated OCR fields; these annotations are not recognition rules."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import unicodedata

from redaction_service.common import write_json
from redaction_service.paths import ROOT


def comparable(text):
    return "".join(c for c in unicodedata.normalize("NFC", text).upper() if c.isalnum())


def field_text(payload, field, kind):
    values = []
    for index in field["lines"]:
        text = payload["lines"][index]["vietnamese"] or payload["lines"][index]["latin"]
        # Field spans are manually selected for scoring, not guessed by the recognizer.
        if ":" in text:
            text = text.split(":", 1)[1].strip()
        values.append(text)
    observed = " ".join(values)
    if kind == "birth_date":
        dates = re.findall(r"\d{1,2}/\d{1,2}/\d{4}", observed)
        if len(dates) == 1:
            observed = dates[0]
    return observed


def review(ground_truth, ocr_dir):
    result, counts = [], {}
    for image, annotation in ground_truth["images"].items():
        source = ocr_dir / (Path(image).stem + ".json")
        payload = json.loads(source.read_text(encoding="utf-8"))
        documents = []
        for document in annotation["documents"]:
            fields = {}
            for kind in ("identifier", "person", "birth_date", "address"):
                if kind not in document:
                    continue
                field = document[kind]
                observed = field_text(payload, field, kind)
                correct = comparable(observed) == comparable(field["expected"])
                fields[kind] = {"expected": field["expected"], "observed": observed, "correct": correct}
                count = counts.setdefault(kind, {"correct": 0, "total": 0})
                count["correct"] += int(correct)
                count["total"] += 1
            documents.append({"position": document.get("position"), "fields": fields})
        result.append({"image": image, "source_ocr_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
                       "documents": documents, "notes": annotation["notes"]})
    return {"method": "Visual review of all seven source images; accents preserved, punctuation/case ignored in field scoring",
            "scope": ground_truth["scope"], "counts": counts, "images": result}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ground-truth", type=Path, default=ROOT / "outputs/verification/ocr_review/private/ground_truth.json")
    parser.add_argument("--ocr", type=Path, default=ROOT / "outputs/redaction/manual/private/ocr")
    parser.add_argument("--out", type=Path, default=ROOT / "outputs/verification/ocr_review/private")
    args = parser.parse_args()
    truth = json.loads(args.ground_truth.read_text(encoding="utf-8"))
    report = review(truth, args.ocr)
    args.out.mkdir(parents=True, exist_ok=True)
    write_json(args.out / "review.json", report)
    lines = ["Rà soát OCR bằng mắt trên 7 ảnh / 8 lượt thẻ", "",
             "Chấm đủ dấu; bỏ qua khác biệt chữ hoa, khoảng trắng và dấu câu.",
             "Một thẻ giấy xuất hiện trong hai ảnh, không phải 8 mẫu độc lập.", ""]
    for kind, count in report["counts"].items():
        lines.append(f"{kind}: {count['correct']}/{count['total']}")
    for image in report["images"]:
        lines.extend(["", image["image"]])
        for document in image["documents"]:
            if document["position"]:
                lines.append("  Vị trí: " + document["position"])
            for kind, field in document["fields"].items():
                status = "ĐÚNG" if field["correct"] else "SAI"
                lines.append(f"  {kind}: {field['observed']} [{status}]")
                if not field["correct"]:
                    lines.append("    Đáp án từ ảnh: " + field["expected"])
        lines.extend("  Ghi chú: " + note for note in image["notes"])
    (args.out / "review.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(json.dumps(report["counts"], indent=2))


if __name__ == "__main__":
    main()
