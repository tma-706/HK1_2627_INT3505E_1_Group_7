"""Re-evaluate saved OCR without loading/changing the recognition models."""
import argparse
import json
from pathlib import Path

from redaction_service.common import load_image, write_json
from redaction_service.documents import group_documents
from redaction_service.masking import apply_policy
from redaction_service.faces import FaceDetector
from redaction_service.ocr import assess_ocr_quality
from redaction_service.paths import DEFAULT_POLICY
from redaction_service.policy import load_policy
from redaction_service.publication import save_outputs
from redaction_service.visual import apply_visual_redactions


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ocr-dir", required=True, type=Path)
    parser.add_argument("--images", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--policy", type=Path, default=DEFAULT_POLICY)
    args = parser.parse_args()
    if (args.out / "private/ocr").resolve() == args.ocr_dir.resolve():
        parser.error("Use a separate output directory to preserve the source OCR")
    policy = load_policy(args.policy)
    face_detector = FaceDetector(policy) if policy.get("redact_faces", False) else None
    reports = []
    for path in sorted(args.ocr_dir.glob("*.json")):
        payload = json.loads(path.read_text(encoding="utf-8"))
        space = payload["coordinate_space"]
        image = load_image(args.images / payload["source_file"], max(space["width"], space["height"]))
        if space["rotation_ccw"]:
            image = image.rotate(space["rotation_ccw"], expand=True)
        if image.size != (space["width"], space["height"]):
            raise ValueError(f"Coordinate mismatch for {path.name}")
        lines = payload["lines"]
        documents, rows, grouping = group_documents(image, lines, policy)
        result = {"rec_polys": [line["polygon"] for line in lines], "dt_polys": payload["dt_polys"]}
        masked, mask, actions, review = apply_policy(image, result, lines, rows, policy)
        masked, mask, visual_actions, visual_review, visual_stats = apply_visual_redactions(
            image, mask, policy, face_detector, rows)
        actions.extend(visual_actions)
        quality = assess_ocr_quality(lines, policy)
        payload.update(rows=rows, redactions=actions, quality_issues=quality, policy=policy,
                       documents=documents, document_grouping=grouping,
                       full_text="\n".join(row["vietnamese"] for row in rows),
                       visual_detection=visual_stats,
                       review_reasons=sorted(set(review) | set(visual_review) | {q["reason"] for q in quality} |
                                             set(grouping["review_reasons"])),
                       verification_source="saved_ocr_replay")
        save_outputs(args.out, path.stem, masked, mask, payload)
        report = {"image": payload["source_file"], "redacted_regions": len(actions),
                  "documents": len(documents), "document_grouping_status": grouping["status"],
                  "document_grouping_seconds": grouping["seconds"],
                  "publication_status": payload["publication_status"],
                  "review_reasons": payload["review_reasons"],
                  **visual_stats,
                  "unresolved_spans": [u for row in rows for u in row["decision"]["unresolved_spans"]]}
        reports.append(report)
        print(json.dumps(report, ensure_ascii=True), flush=True)
    write_json(args.out / "private/summary.json", {"verification_source": "saved_ocr_replay", "images": reports})


if __name__ == "__main__":
    main()
