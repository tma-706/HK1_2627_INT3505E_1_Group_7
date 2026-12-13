import copy
import json
import tempfile
import unittest
from pathlib import Path

from PIL import Image

from redaction_service.ocr import assess_ocr_quality
from redaction_service.publication import save_outputs


class QualityTests(unittest.TestCase):
    def test_empty_ocr_is_reported_even_without_detections(self):
        self.assertEqual(assess_ocr_quality([], {}), [{"reason": "empty_ocr"}])

    def test_both_model_scores_and_digit_disagreement_reported_without_changing_text(self):
        lines = [{"index": 7, "latin": "MSSV: 12345678", "vietnamese": "MSSV: 12345679",
                  "latin_confidence": 0.65, "vi_confidence": 0.7}]
        original = copy.deepcopy(lines)
        issues = assess_ocr_quality(lines, {"min_ocr_confidence": 0.8})
        self.assertEqual([i["score_name"] for i in issues if i["reason"] == "low_ocr_confidence"],
                         ["latin_confidence", "vi_confidence"])
        self.assertIn("digit_models_disagree", [i["reason"] for i in issues])
        self.assertEqual(lines, original)


class PublicationTests(unittest.TestCase):
    def test_blocked_rerun_archives_previous_public_image_and_keeps_full_ocr(self):
        with tempfile.TemporaryDirectory() as directory:
            image, mask = Image.new("RGB", (10, 10), "white"), Image.new("L", (10, 10))
            out = Path(directory)
            initial = {"review_reasons": []}
            save_outputs(out, "card", image, mask, initial)
            self.assertTrue((out / initial["public_image"]).exists())
            payload = {"review_reasons": ["unresolved_sensitive_span"], "full_text": "unchanged OCR"}
            save_outputs(out, "card", image, mask, payload)
            self.assertEqual(payload["publication_status"], "blocked")
            self.assertIsNone(payload["public_image"])
            self.assertFalse((out / "public/card.png").exists())
            self.assertTrue((out / payload["archived_previous_public"]).exists())
            self.assertTrue((out / payload["private_candidate"]).exists())
            saved = json.loads((out / "private/ocr/card.json").read_text(encoding="utf-8"))
            self.assertEqual(saved["full_text"], "unchanged OCR")

    def test_empty_ocr_blocks_but_low_confidence_requires_review(self):
        with tempfile.TemporaryDirectory() as directory:
            image, mask = Image.new("RGB", (10, 10)), Image.new("L", (10, 10))
            for reason, status in (("empty_ocr", "blocked"), ("identifier_value_missing", "blocked"),
                                   ("low_ocr_confidence", "needs_review")):
                with self.subTest(reason=reason):
                    payload = {"review_reasons": [reason]}
                    save_outputs(directory, reason, image, mask, payload)
                    self.assertEqual(payload["publication_status"], status)
                    self.assertTrue(payload["review_required"])


if __name__ == "__main__":
    unittest.main()
