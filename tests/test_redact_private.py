import unittest
from pathlib import Path
import os
import sys
from types import SimpleNamespace
from unittest.mock import Mock, patch

import numpy as np
from PIL import Image

from redaction_service.layout import assemble_rows
from redaction_service.masking import apply_policy, machine_codes
from redaction_service.ocr import make_ocr, read_all_lines
from redaction_service.paths import DEFAULT_POLICY, ROOT
from redaction_service.policy import classify_row, load_policy


POLICY = load_policy(DEFAULT_POLICY)


class PolicyTests(unittest.TestCase):
    def test_runtime_configures_workspace_cache_without_benchmark_import(self):
        constructor = Mock(return_value=object())
        with patch.dict(os.environ), patch.dict(sys.modules, {"paddleocr": SimpleNamespace(PaddleOCR=constructor)}):
            os.environ.pop("PADDLE_PDX_CACHE_HOME", None)
            make_ocr(2)
            self.assertEqual(os.environ["PADDLE_PDX_CACHE_HOME"], str(ROOT / "models"))
            self.assertEqual(constructor.call_args.kwargs["device"], "cpu")

    def test_names_and_unseen_school_are_kept(self):
        for text in ("Họ tên: Lý Thị Bình", "MINH ANH", "Trường Đại học Hoàn Toàn Mới"):
            decision = classify_row([text], POLICY)
            self.assertFalse(any(decision[key] for key in ("address", "identifiers", "dates")))

    def test_unlabelled_codes_not_limited_to_ten_digits(self):
        for text in ("12345678", "123456789012", "AB20XYZ123", "1234 5678 9012 3456 789"):
            self.assertTrue(classify_row([text], POLICY)["identifiers"], text)

    def test_labelled_short_ids(self):
        for text in ("Mã SV: A123", "Student ID: 27", "Số/No: 00123456"):
            self.assertTrue(classify_row([text], POLICY)["identifiers"], text)

    def test_dates_and_public_course_year_not_identifiers(self):
        for text in ("Ngày sinh: 07/11/2006 Giới tính: Nữ", "03/01/2026",
                     "Ngày cấp/Date of issue: 03/01/2026", "Khóa: QH-2024-I/CQ"):
            self.assertFalse(classify_row([text], POLICY)["identifiers"], text)
            self.assertFalse(classify_row([text], POLICY)["dates"], text)

    def test_addresses_without_place_name_dictionary(self):
        for text in ("Nơi cư trú/Address: P. Bất Kỳ, TP. Bất Kỳ",
                     "Địa chỉ: 12 Đường Bất Kỳ", "Phường ABC, Quận XYZ"):
            self.assertTrue(classify_row([text], POLICY)["address"], text)

    def test_either_recognizer_can_trigger_redaction(self):
        self.assertTrue(classify_row(["ABC", "76543210"], POLICY)["identifiers"])

    def test_short_unknown_fragment_is_not_silently_released(self):
        decision = classify_row(["1234"], POLICY)
        self.assertTrue(decision["identifiers"])
        self.assertIn("ambiguous_short_numeric_fragment", decision["review"])

    def test_merge_split_name_and_bank_groups_but_not_next_row(self):
        def line(text, x1, x2, y):
            return {"latin": text, "vietnamese": text,
                    "polygon": [[x1, y], [x2, y], [x2, y + 20], [x1, y + 20]]}
        lines = [line("Họ tên: ABC", 0, 100, 10), line("DEF", 105, 150, 10),
                 line("1234", 0, 50, 50), line("5678", 55, 100, 50)]
        rows = assemble_rows(lines)
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["vietnamese"], "Họ tên: ABC DEF")
        self.assertTrue(classify_row([rows[1]["latin"]], POLICY)["identifiers"])

    def test_all_lines_including_digits_are_read_in_vietnamese(self):
        poly = [[0, 0], [100, 0], [100, 30], [0, 30]]
        calls = []
        def recognize(crop):
            calls.append(crop.shape)
            return "Mã SV: 12345678", 0.99
        result = {"rec_texts": ["Ma SV: 12345678"], "rec_polys": [poly], "rec_scores": [0.9]}
        lines = read_all_lines(Image.new("RGB", (100, 40)), result, recognize)
        self.assertEqual(len(calls), 1)
        self.assertEqual(lines[0]["vietnamese"], "Mã SV: 12345678")

    def test_word_mask_keeps_label_and_name_and_blacks_code(self):
        poly = [[10, 10], [180, 10], [180, 30], [10, 30]]
        name_poly = [[10, 50], [180, 50], [180, 70], [10, 70]]
        line = {"polygon": poly, "latin": "Mã SV: 12345678", "vietnamese": "Mã SV: 12345678",
                "words": [{"text": "Mã SV", "polygon": [[10, 10], [60, 10], [60, 30], [10, 30]]},
                          {"text": "12345678", "polygon": [[80, 10], [180, 10], [180, 30], [80, 30]]}]}
        name = {"polygon": name_poly, "latin": "Tên: ABC", "vietnamese": "Tên: ABC", "words": []}
        image = Image.new("RGB", (200, 100), "white")
        result = {"rec_polys": [poly, name_poly], "dt_polys": [poly, name_poly]}
        output, _, actions, _ = apply_policy(image, result, [line, name],
                                             assemble_rows([line, name]), POLICY)
        pixels = np.asarray(output)
        self.assertTrue((pixels[10:31, 80:181] == 0).all())
        self.assertTrue((pixels[50:71, 10:181] == 255).all())
        self.assertTrue((pixels[10:31, 10:60] == 255).all())
        self.assertEqual(len(actions), 1)

    def test_numeric_only_mask_covers_whole_detection_not_tight_word(self):
        poly = [[10, 10], [100, 10], [100, 40], [10, 40]]
        line = {"polygon": poly, "latin": "12345678", "vietnamese": "12345678",
                "words": [{"text": "12345678", "polygon": [[20, 10], [90, 10], [90, 40], [20, 40]]}]}
        result = {"rec_polys": [poly], "dt_polys": [poly]}
        image = Image.new("RGB", (120, 60), "white")
        output, _, _, _ = apply_policy(image, result, [line], assemble_rows([line]), POLICY)
        self.assertTrue((np.asarray(output)[10:41, 10:101] == 0).all())

    def test_multiline_address_stops_at_next_label(self):
        texts = ["Địa chỉ:", "12 Đường ABC", "Phường DEF", "Họ tên: Một Người"]
        lines = [{"latin": text, "vietnamese": text, "words": [],
                  "polygon": [[10, 10 + i * 40], [180, 10 + i * 40],
                              [180, 30 + i * 40], [10, 30 + i * 40]]}
                 for i, text in enumerate(texts)]
        polys = [line["polygon"] for line in lines]
        result = {"rec_polys": polys, "dt_polys": polys}
        image = Image.new("RGB", (200, 180), "white")
        output, _, _, review = apply_policy(image, result, lines, assemble_rows(lines), POLICY)
        pixels = np.asarray(output)
        self.assertTrue((pixels[90:111, 10:181] == 0).all())
        self.assertTrue((pixels[130:151, 10:181] == 255).all())
        self.assertIn("inferred_address_continuation", review)

    def test_blank_image_has_no_machine_codes(self):
        self.assertEqual(machine_codes(Image.new("RGB", (500, 300), "white")), [])


if __name__ == "__main__":
    unittest.main()
