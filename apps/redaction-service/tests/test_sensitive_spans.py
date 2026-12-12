"""Mixed fields must redact only the private value, regardless of field order."""
import unittest
import itertools
import unicodedata

import numpy as np
from PIL import Image

from redaction_service.layout import assemble_rows
from redaction_service.masking import apply_policy
from redaction_service.paths import DEFAULT_POLICY
from redaction_service.policy import analyze_text, classify_row, load_policy


POLICY = load_policy(DEFAULT_POLICY)


def render(text, tokens):
    words = [{"text": word, "polygon": [[left, 10], [right, 10], [right, 40], [left, 40]]}
             for word, left, right in tokens]
    poly = [[5, 5], [590, 5], [590, 45], [5, 45]]
    line = {"index": 0, "latin": text, "vietnamese": text,
            "polygon": poly, "words": words}
    result = {"rec_polys": [poly], "dt_polys": [poly]}
    return apply_policy(Image.new("RGB", (600, 60), "white"), result,
                        [line], assemble_rows([line]), POLICY)


class SensitiveSpanTests(unittest.TestCase):
    def test_address_detection_covers_edges_outside_narrow_word_boxes(self):
        output, _, actions, review = render('Dia chi: 123 Duong ABC, Quan XYZ',
            [('Dia chi:',20,100),('123',120,150),('Duong',155,210),('ABC,',215,250),('Quan',255,300),('XYZ',305,340)])
        self.assertTrue((np.asarray(output)[5:46,5:591] == 0).all())
        self.assertTrue(any(action.get('localization') == 'whole_address_field' for action in actions))
        self.assertNotIn('unresolved_sensitive_span',review)

    def test_field_permutations_and_spelling_variants_preserve_only_their_value(self):
        for label, code in itertools.product(("MSSV", "Mã SV", "Student ID", "Số/No"),
                                             ("AB123", "ABCDEF", "AB20XYZ123")):
            fields = ("Họ tên: TRẦN AN", "Ngày sinh: 07/11/2006", f"{label}: {code}")
            for ordering in itertools.permutations(fields):
                for normalize in (lambda s: s, lambda s: unicodedata.normalize("NFD", s)):
                    text = normalize(" ; ".join(ordering))
                    analysis = analyze_text(text, POLICY)
                    with self.subTest(text=text):
                        spans = analysis["spans"]
                        self.assertTrue(any(text[s["start"]:s["end"]] == code for s in spans))
                        self.assertFalse(any("07/11/2006" in text[s["start"]:s["end"]] for s in spans))
                        self.assertFalse(any("TR" in text[s["start"]:s["end"]] for s in spans))

    def test_name_or_date_label_does_not_exempt_unlabelled_numeric_suffix(self):
        for text in ("Họ tên: TRAN AN 12345678", "Ngày sinh: 07/11/2006 12345678"):
            self.assertTrue(classify_row([text], POLICY)["identifiers"], text)

    def test_date_shaped_house_number_is_part_of_address(self):
        analysis = analyze_text("Địa chỉ: 12/2024 đường ABC, Phường DEF, Quận GHI", POLICY)
        self.assertTrue(analysis["address"])
        self.assertEqual(analysis["protected_spans"], [])

    def test_shared_word_box_does_not_erase_birth_date(self):
        text = "07/11/2006 MSSV: 12345678"
        output, _, _, review = render(text, [(text, 80, 400)])
        self.assertIn("unresolved_sensitive_span", review)
        self.assertTrue((np.asarray(output)[10:41, 80:401] == 255).all())

    def test_multiple_private_values_separated_by_preserved_date(self):
        output, _, actions, review = render("MSSV: AB123 Ngày sinh: 07/11/2006 Số: 87654321",
            [("MSSV:", 10, 50), ("AB123", 60, 120), ("Ngày sinh:", 150, 220),
             ("07/11/2006", 240, 370), ("Số:", 390, 420), ("87654321", 440, 550)])
        pixels = np.asarray(output)
        self.assertEqual(len(actions), 2)
        self.assertNotIn("unresolved_sensitive_span", review)
        self.assertTrue((pixels[10:41, 60:121] == 0).all())
        self.assertTrue((pixels[10:41, 240:371] == 255).all())
        self.assertTrue((pixels[10:41, 440:551] == 0).all())

    def test_short_word_box_is_extended_to_inclined_detection_height(self):
        poly = [[5, 15], [590, 5], [590, 40], [5, 50]]
        text = "Address: Phường ABC, Quận DEF"
        line = {"index": 0, "polygon": poly, "latin": text, "vietnamese": text,
                "words": [{"text": "Address:", "polygon": [[10, 20], [90, 20], [90, 30], [10, 30]]},
                          {"text": "Phường ABC, Quận DEF", "polygon": [[110, 20], [580, 20], [580, 30], [110, 30]]}]}
        output, _, _, review = apply_policy(Image.new("RGB", (600, 60), "white"),
            {"rec_polys": [poly], "dt_polys": [poly]}, [line], assemble_rows([line]), POLICY)
        self.assertNotIn("unresolved_sensitive_span", review)
        self.assertTrue((np.asarray(output)[15:40, 150:550] == 0).all())

    def test_ocr_damaged_written_date_is_preserved_and_flagged(self):
        text = "TP. ABC, ngày/date 2F tháng/month 05 năm/year 201"
        analysis = analyze_text(text, POLICY)
        self.assertFalse(analysis["address"])
        self.assertFalse(analysis["identifiers"])
        self.assertIn("ambiguous_written_date", analysis["review"])

    def test_uncertain_cross_model_alignment_is_reviewed_even_for_whole_detection(self):
        poly = [[5, 5], [590, 5], [590, 45], [5, 45]]
        line = {"index": 0, "polygon": poly, "latin": "12345678", "vietnamese": "12345679", "words": []}
        output, _, _, review = apply_policy(Image.new("RGB", (600, 60), "white"),
            {"rec_polys": [poly], "dt_polys": [poly]}, [line], assemble_rows([line]), POLICY)
        self.assertIn("uncertain_span_alignment", review)
        self.assertTrue((np.asarray(output)[10:41, 100:241] == 0).all())

    def test_allowed_field_cannot_exempt_identifier_later_on_row(self):
        for text in ("Khóa: 2024 MSSV: 12345678", "Ngày cấp: 01/02/2020 Số: 12345678"):
            with self.subTest(text=text):
                self.assertTrue(classify_row([text], POLICY)["identifiers"])

    def test_birth_date_kept_and_identifier_masked_in_same_detection(self):
        output, _, _, _ = render("Ngày sinh: 07/11/2006 MSSV: 12345678",
                                 [("Ngày sinh:", 10, 90), ("07/11/2006", 100, 240),
                                  ("MSSV:", 260, 310), ("12345678", 330, 450)])
        pixels = np.asarray(output)
        self.assertTrue((pixels[10:41, 100:241] == 255).all())
        self.assertTrue((pixels[10:41, 330:451] == 0).all())

    def test_all_fragments_of_alphanumeric_identifier_are_masked(self):
        output, _, _, _ = render("MSSV: AB20XYZ123",
                                 [("MSSV:", 10, 70), ("AB", 90, 120), ("20", 121, 150),
                                  ("XYZ", 151, 195), ("123", 196, 240)])
        self.assertTrue((np.asarray(output)[10:41, 90:241] == 0).all())

    def test_alphabetic_value_after_sensitive_label_is_private(self):
        self.assertTrue(classify_row(["MSSV: ABCDEF"], POLICY)["identifiers"])

    def test_short_unlabelled_code_requires_review(self):
        decision = classify_row(["AB123"], POLICY)
        self.assertTrue(decision["review"])

    def test_missing_word_boxes_does_not_black_out_date(self):
        output, _, _, review = render("Ngày sinh: 07/11/2006 MSSV: 12345678", [])
        self.assertTrue((np.asarray(output)[10:41, 100:241] == 255).all())
        self.assertIn("unresolved_sensitive_span", review)


if __name__ == "__main__":
    unittest.main()
