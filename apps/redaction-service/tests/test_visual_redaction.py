"""Visual privacy regions must work independently of OCR text."""
import unittest
import tempfile
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

from redaction_service.masking import machine_codes
from redaction_service.faces import FaceDetector, face_region
from redaction_service.visual import apply_visual_redactions


class StubFaces:
    def detect(self, image):
        self.input_pixel = image.getpixel((50, 50))
        return [face_region([40, 40, 20, 20, 0.9], image.size, (1, 1), 0.2)]


class FacePrivacyTests(unittest.TestCase):
    def test_scaled_face_margin_is_clipped_to_image(self):
        region = face_region([0, 0, 10, 20, 0.9], (100, 100), (0.5, 0.5), 0.2)
        self.assertEqual(region["polygon"], [[0, 0], [24, 0], [24, 48], [0, 48]])
        self.assertEqual(region["detected_box"], [0, 0, 20, 40])

    def test_face_is_black_and_ocr_mask_preserved_with_original_image_unchanged(self):
        source = Image.new("RGB", (100, 100), (120, 150, 180))
        mask = Image.new("L", source.size)
        ImageDraw.Draw(mask).rectangle((2, 2, 10, 10), fill=255)
        original_mask = np.array(mask)
        detector = StubFaces()
        output, combined, actions, _, stats = apply_visual_redactions(
            source, mask, {"redact_faces": True}, detector)
        pixels = np.asarray(output)
        self.assertTrue((pixels[36:65, 36:65] == 0).all())
        self.assertTrue((pixels[2:11, 2:11] == 0).all())
        self.assertEqual(output.getpixel((80, 80)), source.getpixel((80, 80)))
        self.assertEqual(detector.input_pixel, (120, 150, 180))
        self.assertEqual(source.getpixel((50, 50)), (120, 150, 180))
        self.assertTrue(np.array_equal(mask, original_mask))
        self.assertTrue(np.all(np.asarray(combined)[original_mask > 0] == 255))
        self.assertEqual(actions[0]["reason"], "face")
        self.assertEqual(stats["faces"], 1)

    def test_enabled_faces_without_detector_fail_instead_of_publishing_unmasked(self):
        image = Image.new("RGB", (100, 100))
        with self.assertRaises(RuntimeError):
            apply_visual_redactions(image, Image.new("L", image.size), {"redact_faces": True})

    def test_face_switch_can_be_disabled_without_loading_model(self):
        image = Image.new("RGB", (100, 100), "white")
        output, _, actions, review, stats = apply_visual_redactions(
            image, Image.new("L", image.size), {"redact_faces": False})
        self.assertTrue(np.array_equal(image, output))
        self.assertEqual(actions, [])
        self.assertEqual(review, [])
        self.assertEqual(stats["faces"], 0)

    def test_named_document_with_no_face_detection_is_reviewed(self):
        class EmptyDetector:
            def detect(self, image):
                return []
        image = Image.new("RGB", (100, 100), "white")
        rows = [{"decision": {"analyses": [{"fields": [{"kind": "person"}]}]}}]
        _, _, _, review, _ = apply_visual_redactions(
            image, Image.new("L", image.size), {"redact_faces": True}, EmptyDetector(), rows)
        self.assertIn("face_not_detected_on_document", review)

    def test_missing_or_modified_model_is_rejected_before_inference(self):
        with tempfile.TemporaryDirectory() as directory:
            model = Path(directory) / "model.onnx"
            with self.assertRaisesRegex(RuntimeError, "Missing YuNet"):
                FaceDetector({}, model)
            model.write_bytes(b"not the approved model")
            with self.assertRaisesRegex(RuntimeError, "checksum mismatch"):
                FaceDetector({}, model)

    def test_invalid_face_geometry_is_rejected(self):
        for box in ([0, 0, -2, 20, 0.9], [0, 0, float("nan"), 20, 0.9]):
            with self.subTest(box=box), self.assertRaises(ValueError):
                face_region(box, (100, 100), (1, 1), 0.2)


class MachineCodeTests(unittest.TestCase):
    def test_multiple_qrs_are_all_detected_without_decoding(self):
        encoder = cv2.QRCodeEncoder_create()
        code = encoder.encode("synthetic-test-id-12345678")
        code = cv2.copyMakeBorder(code, 4, 4, 4, 4, cv2.BORDER_CONSTANT, value=255)
        canvas = np.full((600, 900, 3), 255, np.uint8)
        centers = []
        for x, y, size in ((60, 70, 100), (550, 300, 150)):
            scaled = cv2.resize(code, (size, size), interpolation=cv2.INTER_NEAREST)
            canvas[y:y + size, x:x + size] = cv2.cvtColor(scaled, cv2.COLOR_GRAY2RGB)
            centers.append((x + size / 2, y + size / 2))
        polygons = machine_codes(Image.fromarray(canvas))
        for center in centers:
            self.assertTrue(any(cv2.pointPolygonTest(np.asarray(p, dtype=np.float32), center, False) >= 0
                                for p in polygons))
        self.assertEqual(len(polygons), 2)

    def test_blank_image_has_no_machine_code(self):
        self.assertEqual(machine_codes(Image.new("RGB", (600, 400), "white")), [])


if __name__ == "__main__":
    unittest.main()
