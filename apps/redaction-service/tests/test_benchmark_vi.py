"""Kiểm tra quyết định che kín và trích xuất độc lập với đáp án benchmark."""
import unittest

import numpy as np
from PIL import Image

from benchmarks.benchmark_vi import (can_keep, crop_line, extract_fields, mask_text,
                          normalize, read_lines)


class RedactionTests(unittest.TestCase):
    def test_digit_either_model_is_always_masked(self):
        self.assertFalse(can_keep("HO TEN 3", "Họ tên: A"))
        self.assertFalse(can_keep("HO TEN: A", "Họ tên: A3"))
        self.assertFalse(can_keep("", "THẺ SINH VIÊN"))
        self.assertFalse(can_keep("TH SINH VIN", None))

    def test_whole_line_not_contains_and_fixed_thresholds(self):
        self.assertTrue(can_keep("TH SINH VIN", "THẺ SINH VIÊN"))
        self.assertTrue(can_keep("H TEN: ABC", "Họ tên: ABC"))
        self.assertFalse(can_keep("ABC", "Liên hệ bí mật THẺ SINH VIÊN người nhặt được"))
        self.assertFalse(can_keep("ABC", "ABC Họ tên: ABC"))
        self.assertEqual(normalize("ÐẠI HỌC"), normalize("ĐẠI HỌC"))

    def test_unmatched_detection_masked_and_sensitive_core_wins(self):
        safe = [[10, 10], [70, 10], [70, 30], [10, 30]]
        secret = [[60, 20], [90, 20], [90, 40], [60, 40]]
        missing = [[10, 60], [90, 60], [90, 80], [10, 80]]
        lines = [{"polygon": safe, "keep": True}]
        image = Image.new("RGB", (100, 100), "white")
        masked, mask, kept = mask_text(image, [missing, secret, safe], lines)
        pixels = np.asarray(masked)
        self.assertEqual(kept, 1)
        self.assertTrue((pixels[60:81, 10:91] == 0).all())
        self.assertTrue((pixels[20:41, 60:91] == 0).all())
        self.assertFalse(mask[15, 15])
        # Padding of secret stops at safe polygon, core overlapping safe stays black.
        self.assertFalse(mask[19, 60])
        self.assertTrue(mask[20, 60])

    def test_rec_polys_pairing_and_digit_routing(self):
        polys = [[[0, 0], [50, 0], [50, 20], [0, 20]],
                 [[0, 30], [50, 30], [50, 50], [0, 50]]]
        result = {"rec_texts": ["TH SINH VIN", "123"], "rec_polys": polys,
                  "dt_polys": [polys[1]]}  # Intentionally different detection length/order.
        calls = []
        def rec(crop):
            calls.append(crop.shape)
            return "THẺ SINH VIÊN", 0.99
        lines = read_lines(Image.new("RGB", (100, 100)), result, rec)
        self.assertEqual(len(calls), 1)
        self.assertEqual(lines[0]["polygon"], polys[0])
        self.assertTrue(lines[0]["keep"])
        self.assertFalse(lines[1]["keep"])
        self.assertEqual(crop_line(np.zeros((100, 100, 3), dtype=np.uint8), polys[0]).shape,
                         (20, 50, 3))

    def test_fields_no_guesses_invalid_and_ambiguous_dates(self):
        lines = [{"latin": "MSSV: 1234567890", "vietnamese": None},
                 {"latin": "DOB: 31/02/2004", "vietnamese": None},
                 {"latin": "HO TEN: abc", "vietnamese": "Họ tên: Đỗ Ánh"}]
        fields = extract_fields(lines)
        self.assertEqual(fields["student_id"], "1234567890")
        self.assertEqual(fields["full_name"], "Đỗ Ánh")
        self.assertEqual(fields["full_name_normalized"], "DO ANH")
        self.assertIsNone(fields["date_of_birth"])
        self.assertIsNone(fields["school"])
        lines.append({"latin": "DOB: 29/02/2004", "vietnamese": None})
        self.assertEqual(extract_fields(lines)["date_of_birth"], "2004-02-29")
        lines.append({"latin": "DOB: 01/03/2004", "vietnamese": None})
        self.assertIsNone(extract_fields(lines)["date_of_birth"])


if __name__ == "__main__":
    unittest.main()
