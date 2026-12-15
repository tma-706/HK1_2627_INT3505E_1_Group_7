"""Reusable CPU pipeline. No HTTP, database, file output or business permissions."""
import time
import threading
import numpy as np
from PIL import Image
from .documents import group_documents
from .ocr import assess_ocr_quality, load_recognizer, make_ocr, read_all_lines
from .policy import load_policy
from .paths import DEFAULT_POLICY, REVISION
from .faces import FaceDetector
from .masking import apply_policy
from .visual import apply_visual_redactions
from .publication import BLOCKING_REASONS

POLICY_VERSION = "document-redaction-v2"


class DocumentPipeline:
    def __init__(self, threads=4, policy_path=DEFAULT_POLICY):
        self.policy = load_policy(policy_path)
        self.faces = FaceDetector(self.policy) if self.policy.get("redact_faces") else None
        self.ocr = make_ocr(threads)
        self.recognizer = load_recognizer(threads)
        self.lock = threading.Lock()

    def process(self, image):
        # Paddle/ONNX sessions are shared; keep one bounded inference lane.
        with self.lock:
            return self._process(image)

    def _process(self, image):
        started = time.perf_counter()
        result = self.ocr.predict(np.asarray(image)[:, :, ::-1].copy())[0]
        tall = [np.linalg.norm(p[3] - p[0]) > 1.5 * np.linalg.norm(p[1] - p[0])
                for p in np.asarray(result["dt_polys"])]
        rotation = 90 if len(tall) >= 3 and sum(tall) / len(tall) > .6 else 0
        if rotation:
            image = image.transpose(Image.Transpose.ROTATE_90)
            result = self.ocr.predict(np.asarray(image)[:, :, ::-1].copy())[0]
        lines = read_all_lines(image, result, self.recognizer)
        documents, rows, grouping = group_documents(image, lines, self.policy)
        _, mask, actions, review = apply_policy(image, result, lines, rows, self.policy)
        quality = assess_ocr_quality(lines, self.policy)
        uncertain_lines = {issue.get('line') for issue in quality if 'line' in issue}
        for document in documents:
            document['uncertain'] = bool(uncertain_lines.intersection(document.get('line_indices', [])))
            # Preserve row context so the matcher can identify affected fields.
            # Mask geometry warnings stay separate from OCR reading quality.
            document['uncertain_texts'] = list(dict.fromkeys(
                row[key] for index in document.get('row_indices', [])
                if uncertain_lines.intersection((row := rows[index]).get('line_indices', []))
                for key in ('vietnamese', 'latin') if row.get(key)))
        masked, mask, visual, visual_review, timings = apply_visual_redactions(
            image, mask, self.policy, self.faces, rows)
        reasons = sorted(set(review) | set(visual_review) | set(grouping["review_reasons"])
                         | {issue["reason"] for issue in quality})
        if len(documents) > 30:
            reasons = sorted(set(reasons) | {"too_many_documents"})
        blocked = sorted(set(reasons) & (BLOCKING_REASONS | {"document_grouping_unresolved", "unassigned_document_text"}))
        if "too_many_documents" in reasons:
            blocked.append("too_many_documents")
        payload = {"schema_version": 2, "policyVersion": POLICY_VERSION,
                   "coordinate_space": {"width": image.width, "height": image.height, "rotation_ccw": rotation},
                   "full_text": "\n".join(row["vietnamese"] for row in rows),
                   "lines": lines, "rows": rows, "documents": documents, "document_grouping": grouping,
                   "redactions": actions + visual, "quality_issues": quality,
                   "review_reasons": reasons, "blocking_reasons": blocked,
                   "publication_status": "blocked" if blocked else "needs_review",
                   "viesvtr_revision": REVISION, "visual_detection": timings,
                   "seconds": time.perf_counter() - started}
        return masked, payload
