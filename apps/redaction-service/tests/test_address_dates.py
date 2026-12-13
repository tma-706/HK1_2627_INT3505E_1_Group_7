"""Regression cases for split, wrapped addresses and written issue dates."""
import unittest

import numpy as np
from PIL import Image

from redaction_service.layout import assemble_rows
from redaction_service.masking import apply_policy
from redaction_service.paths import DEFAULT_POLICY
from redaction_service.policy import classify_row, load_policy


POLICY = load_policy(DEFAULT_POLICY)


def line(text, left, top, right, bottom):
    return {"latin": text, "vietnamese": text, "words": [],
            "polygon": [[left, top], [right, top], [right, bottom], [left, bottom]]}


def apply(lines):
    rows = assemble_rows(lines)
    polys = [item["polygon"] for item in lines]
    result = {"rec_polys": polys, "dt_polys": polys}
    return apply_policy(Image.new("RGB", (640, 200), "white"), result, lines, rows, POLICY), rows


class AddressDateTests(unittest.TestCase):
    def test_split_value_before_label_and_overlapping_wrapped_line(self):
        # The value is higher/right of its label; the second line's detection
        # overlaps the first by 2 px. This must not depend on input list order.
        lines = [line("Họ tên: Một Người", 10, 20, 340, 40),
                 line("Một địa danh", 250, 58, 340, 78),
                 line("Nơi cư trú/Address:", 10, 60, 120, 80),
                 line("Địa danh khác không có nhãn", 50, 78, 350, 100),
                 line("ngày/date 13 tháng/month 09 năm/year 2021", 10, 115, 400, 135)]
        for inputs in (lines, list(reversed(lines))):
            with self.subTest(reversed=inputs is not lines):
                (output, _, _, _), _ = apply(inputs)
                pixels = np.asarray(output)
                self.assertTrue((pixels[58:79, 250:341] == 0).all())
                self.assertTrue((pixels[78:101, 50:351] == 0).all())
                self.assertTrue((pixels[20:41, 10:341] == 255).all())
                self.assertTrue((pixels[115:136, 10:401] == 255).all())

    def test_address_extension_stops_at_new_field(self):
        lines = [line("Địa chỉ:", 10, 10, 120, 30),
                 line("Một địa danh", 10, 45, 250, 65),
                 line("Họ tên: Một Người", 10, 80, 300, 100),
                 line("Dòng khác", 10, 115, 300, 135)]
        (output, _, _, _), _ = apply(lines)
        pixels = np.asarray(output)
        self.assertTrue((pixels[45:66, 10:251] == 0).all())
        self.assertTrue((pixels[80:101, 10:301] == 255).all())
        self.assertTrue((pixels[115:136, 10:301] == 255).all())

    def test_address_extension_does_not_cross_columns(self):
        lines = [line("Địa chỉ:", 10, 10, 120, 30),
                 line("Cột khác", 450, 45, 600, 65)]
        (output, _, _, _), _ = apply(lines)
        self.assertTrue((np.asarray(output)[45:66, 450:601] == 255).all())

    def test_abbreviated_administrative_units_without_place_dictionary(self):
        self.assertTrue(classify_row(["X. ABC, H. DEF, T. GHI"], POLICY)["address"])
        # One TP. is still one cue, not two cues due to its long/short spelling.
        self.assertFalse(classify_row(["Cơ quan: TP. ABC"], POLICY)["address"])

    def test_written_dates_not_classified_as_identifiers(self):
        texts = ["ngày 13 tháng 09 năm 2021", "ngày/date13 tháng/month09 năm/year2021",
                 "TP. ABC, ngày/dare13 thángmonth 09 nămhyear 2021",
                 "day 13 month 09 year 2021"]
        for text in texts:
            with self.subTest(text=text):
                decision = classify_row([text], POLICY)
                self.assertFalse(decision["identifiers"])
                self.assertFalse(decision["dates"])
                self.assertFalse(decision["address"])
                self.assertTrue(classify_row([text], {**POLICY, "redact_dates": True})["dates"])

    def test_date_exclusion_does_not_hide_real_identifier_in_same_text(self):
        self.assertTrue(classify_row(["ngày 13 tháng 09 năm 2021; ID 12345678"], POLICY)["identifiers"])


if __name__ == "__main__":
    unittest.main()
