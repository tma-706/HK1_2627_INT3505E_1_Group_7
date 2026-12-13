"""Document membership must follow geometry, preserve OCR, and avoid invented splits."""
import copy
import itertools
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import cv2
import numpy as np
from PIL import Image, ImageDraw

from redaction_service.documents import group_documents
from redaction_service.layout import assemble_rows
from redaction_service.masking import apply_policy
from redaction_service.paths import DEFAULT_POLICY
from redaction_service.policy import load_policy


POLICY = load_policy(DEFAULT_POLICY)


def line(text, x, y, width=180, height=14):
    return {"latin": text, "vietnamese": text, "latin_confidence": 1.0, "vi_confidence": 1.0,
            "words": [], "polygon": [[x, y], [x + width, y], [x + width, y + height], [x, y + height]]}


def text_card(prefix, x, y):
    return [line(f"Họ tên: {prefix}", x, y), line("MSSV: AB123456", x, y + 30),
            line("Ngày sinh: 01/02/2000", x, y + 60)]


def physical_scene(quads):
    image = Image.new("RGB", (1000, 800), (75, 80, 85))
    draw, lines, expected = ImageDraw.Draw(image), [], []
    for number, quad in enumerate(quads):
        draw.polygon(quad, fill=(235, 230, 205))
        transform = cv2.getPerspectiveTransform(np.array([[0, 0], [300, 0], [300, 200], [0, 200]], np.float32),
                                                 np.array(quad, np.float32))
        texts = set()
        for row in range(4):
            source = np.array([[[30, 25 + row * 38], [250, 25 + row * 38],
                                [250, 40 + row * 38], [30, 40 + row * 38]]], np.float32)
            polygon = cv2.perspectiveTransform(source, transform)[0].tolist()
            text = f"region-{number}-text-{row}"
            draw.polygon([tuple(p) for p in polygon], fill=(120, 125, 130))
            lines.append({"latin": text, "vietnamese": text, "words": [], "polygon": polygon})
            texts.add(text)
        expected.append(texts)
    return image, lines, expected


class DocumentTests(unittest.TestCase):
    def assert_membership(self, image, lines, expected):
        original = copy.deepcopy(lines)
        documents, rows, metadata = group_documents(image, lines, POLICY)
        actual = [{lines[i]["latin"] for i in doc["line_indices"]} for doc in documents]
        self.assertCountEqual([frozenset(v) for v in actual], [frozenset(v) for v in expected])
        assigned = [i for doc in documents for i in doc["line_indices"]] + metadata["unassigned_line_indices"]
        self.assertEqual(sorted(assigned), list(range(len(lines))))
        self.assertEqual(sorted(i for row in rows for i in row["line_indices"]), list(range(len(lines))))
        self.assertEqual(lines, original)
        return documents, rows, metadata

    def test_rotated_perspective_cards_without_known_field_labels(self):
        image, lines, expected = physical_scene([
            [(45, 90), (405, 40), (450, 300), (80, 350)],
            [(590, 150), (930, 190), (905, 450), (550, 395)]])
        for inputs in (lines, list(reversed(lines))):
            _, _, meta = self.assert_membership(image, inputs, expected)
            self.assertEqual(meta["method"], "image_boundaries")

    def test_three_cards_of_unequal_sizes_and_positions(self):
        image, lines, expected = physical_scene([
            [(25, 30), (330, 30), (330, 230), (25, 230)],
            [(500, 40), (950, 80), (900, 340), (480, 300)],
            [(190, 450), (620, 430), (650, 735), (200, 760)]])
        self.assert_membership(image, lines, expected)

    def test_four_cards_in_grid(self):
        image, lines, expected = physical_scene([
            [(30, 30), (420, 30), (420, 300), (30, 300)],
            [(560, 30), (950, 30), (950, 300), (560, 300)],
            [(30, 450), (420, 450), (420, 730), (30, 730)],
            [(560, 450), (950, 450), (950, 730), (560, 730)]])
        self.assert_membership(image, lines, expected)

    def test_stacked_cards_with_no_visible_border_use_ocr_gutters(self):
        lines = text_card("OWNER-A", 20, 20) + text_card("OWNER-B", 20, 250)
        _, _, meta = self.assert_membership(Image.new("RGB", (500, 500), "white"), lines,
            [{v["latin"] for v in lines[:3]}, {v["latin"] for v in lines[3:]}])
        self.assertEqual(meta["method"], "ocr_gutters")

    def test_gutters_do_not_depend_on_fixed_position_scale_or_exactly_two_cards(self):
        for scale, offset, count, axis in itertools.product((0.5, 1.5), (0, 80), (2, 3), (0, 1)):
            lines, expected = [], []
            for number in range(count):
                card = text_card(f"OWNER-{number}", 20 + number * 260 * (axis == 0),
                                 20 + number * 180 * (axis == 1))
                expected.append({v["latin"] for v in card})
                for value in card:
                    value["polygon"] = (np.asarray(value["polygon"]) * scale + offset).tolist()
                lines.extend(card)
            with self.subTest(scale=scale, offset=offset, count=count, axis=axis):
                self.assert_membership(Image.new("RGB", (1600, 1400), "white"), lines, expected)

    def test_gutter_layout_is_deskewed_before_partition(self):
        lines = text_card("OWNER-A", 20, 20) + text_card("OWNER-B", 300, 20)
        expected = [{v["latin"] for v in lines[:3]}, {v["latin"] for v in lines[3:]}]
        rotation = cv2.getRotationMatrix2D((0, 0), -17, 1)
        rotation[:, 2] += (150, 100)
        for value in lines:
            value["polygon"] = cv2.transform(np.array([value["polygon"]], np.float32), rotation)[0].tolist()
        self.assert_membership(Image.new("RGB", (900, 500), "white"), lines, expected)

    def test_single_document_label_and_value_columns_are_not_two_people(self):
        lines = [line("Họ tên:", 20, 20, 100), line("Ngày sinh:", 20, 60, 100),
                 line("MSSV:", 20, 100, 100), line("OWNER A", 350, 20),
                 line("01/02/2000", 350, 60), line("AB123456", 350, 100)]
        documents, _, _ = group_documents(Image.new("RGB", (600, 200), "white"), lines, POLICY)
        self.assertEqual(len(documents), 1)

    def test_wide_label_value_gap_joins_but_distant_footer_signature_does_not(self):
        lines = text_card("OWNER-A", 20, 20) + [line("Họ tên:", 320, 35, 90),
            line("OWNER-B", 480, 30, 100), line("MSSV: AB234567", 320, 70),
            line("Ngày sinh: 02/03/2001", 320, 100),
            line("Expires: 01/02/2030", 320, 140, 150), line("SIGNER", 530, 140, 60)]
        documents, rows, _ = group_documents(Image.new("RGB", (650, 220), "white"), lines, POLICY)
        self.assertEqual(len(documents), 2)
        self.assertIn("Họ tên: OWNER-B", documents[1]["full_text"])
        self.assertFalse(any("Expires" in row["latin"] and "SIGNER" in row["latin"] for row in rows))

    def test_one_visible_sheet_with_internal_panels_stays_one_document(self):
        image, lines, _ = physical_scene([
            [(80, 100), (420, 100), (420, 350), (80, 350)],
            [(550, 100), (890, 100), (890, 350), (550, 350)]])
        canvas = Image.new("RGB", image.size, (50, 55, 60))
        ImageDraw.Draw(canvas).rectangle((30, 50, 950, 500), fill=(210, 210, 210))
        # Preserve the two panels inside a clearly visible enclosing sheet.
        canvas.paste(image.crop((80, 100, 421, 351)), (80, 100))
        canvas.paste(image.crop((550, 100, 891, 351)), (550, 100))
        documents, _, _ = group_documents(canvas, lines, POLICY)
        self.assertEqual(len(documents), 1)

    def test_cross_document_ocr_detection_is_retained_unassigned_and_flagged(self):
        image, lines, expected = physical_scene([
            [(30, 80), (420, 80), (420, 400), (30, 400)],
            [(550, 80), (950, 80), (950, 400), (550, 400)]])
        lines.append(line("OCR merged across cards", 250, 360, 500))
        _, _, meta = self.assert_membership(image, lines, expected)
        self.assertEqual(meta["unassigned_line_indices"], [8])
        self.assertEqual(meta["status"], "unresolved")
        self.assertIn("document_grouping_unresolved", meta["review_reasons"])

    def test_caption_outside_cards_is_not_assigned_to_a_person(self):
        image, lines, expected = physical_scene([
            [(30, 80), (420, 80), (420, 400), (30, 400)],
            [(550, 80), (950, 80), (950, 400), (550, 400)]])
        lines.append(line("Shared image caption", 150, 600, 650))
        _, _, meta = self.assert_membership(image, lines, expected)
        self.assertEqual(meta["unassigned_line_indices"], [8])

    def test_overlapping_unresolvable_owners_are_flagged_without_dropping_text(self):
        lines = text_card("OWNER-A", 20, 20) + text_card("OWNER-B", 120, 25)
        documents, _, meta = group_documents(Image.new("RGB", (500, 250), "white"), lines, POLICY)
        self.assertEqual(len(documents), 1)
        self.assertEqual(meta["status"], "unresolved")
        self.assertEqual(documents[0]["line_indices"], list(range(6)))

    def test_address_inference_never_crosses_document_boundary(self):
        lines = [line("Địa chỉ:", 10, 10, 90, 20), line("Other document", 180, 10, 120, 20)]
        rows = assemble_rows(lines)
        self.assertEqual(len(rows), 2)
        for i, row in enumerate(rows):
            row["document_id"] = f"document_{i + 1}"
        polygons = [v["polygon"] for v in lines]
        output, _, _, _ = apply_policy(Image.new("RGB", (400, 100), "white"),
            {"rec_polys": polygons, "dt_polys": polygons}, lines, rows, POLICY)
        self.assertEqual(output.getpixel((220, 20)), (255, 255, 255))

    def test_empty_ocr_and_disabled_grouping(self):
        image = Image.new("RGB", (500, 300), "white")
        docs, rows, meta = group_documents(image, [], POLICY)
        self.assertEqual((docs, rows, meta["status"]), ([], [], "empty"))
        docs, _, meta = group_documents(image, text_card("A", 10, 10) + text_card("B", 280, 10),
                                        {**POLICY, "group_documents": False})
        self.assertEqual(len(docs), 1)
        self.assertEqual(meta["method"], "disabled")

    def test_invalid_grouping_thresholds_fail_explicitly(self):
        for setting in ({"document_min_lines": 0}, {"document_gap_min_heights": -1},
                        {"document_min_area_ratio": 2}, {"document_row_gap_heights": 0}):
            with self.subTest(setting=setting), self.assertRaises(ValueError):
                group_documents(Image.new("RGB", (500, 300), "white"), [], {**POLICY, **setting})


class CLIGroupingTests(unittest.TestCase):
    def test_normal_cli_writes_separate_document_text_after_one_ocr_pass(self):
        from redaction_service.cli import main
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            image_dir = root / "input"
            image_dir.mkdir()
            Image.new("RGB", (600, 200), "white").save(image_dir / "two.png")
            lines = text_card("OWNER-A", 20, 20) + text_card("OWNER-B", 320, 20)
            polygons = np.array([v["polygon"] for v in lines], np.float32)
            result = {"rec_polys": polygons, "dt_polys": polygons}
            fake_ocr = SimpleNamespace(predict=lambda image: [result])
            policy_path = root / "policy.json"
            policy_path.write_text(json.dumps({**POLICY, "redact_faces": False,
                                              "detect_machine_readable_codes": False}), encoding="utf-8")
            watcher = SimpleNamespace(start=lambda: None, peak_gb=0.1)
            for index, source in enumerate((image_dir, image_dir / "two.png")):
                out = root / f"out_{index}"
                args = ["redaction_service", "--images", str(source), "--out", str(out),
                        "--policy", str(policy_path)]
                with self.subTest(source=source), patch("sys.argv", args), \
                        patch("redaction_service.cli.make_ocr", return_value=fake_ocr), \
                        patch("redaction_service.cli.load_recognizer", return_value=None), \
                        patch("redaction_service.cli.read_all_lines", return_value=lines) as read, \
                        patch("redaction_service.cli.RamWatcher", return_value=watcher), patch("builtins.print"):
                    main()
                self.assertEqual(read.call_count, 1)
                payload = json.loads((out / "private/ocr/two.json").read_text(encoding="utf-8"))
                self.assertEqual(len(payload["documents"]), 2)
                self.assertIn("OWNER-A", payload["documents"][0]["full_text"])
                self.assertNotIn("OWNER-B", payload["documents"][0]["full_text"])
                self.assertIn("OWNER-B", payload["documents"][1]["full_text"])
                self.assertEqual(len(payload["lines"]), 6)


if __name__ == "__main__":
    unittest.main()
