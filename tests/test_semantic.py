import unittest

from redaction_service.semantic import make_context, make_windows, merge_entities, selected_lines


class SemanticAdapterTests(unittest.TestCase):
    def test_context_maps_split_rows_to_original_lines(self):
        payload = {"lines": [{"vietnamese": "Họ tên: ABC", "latin": ""},
                              {"vietnamese": "DEF", "latin": ""},
                              {"vietnamese": "", "latin": "12345678"}],
                   "rows": [{"line_indices": [0, 1]}, {"line_indices": [2]}]}
        text, segments = make_context(payload)
        self.assertEqual(text, "Họ tên: ABC DEF\n12345678")
        for item in segments:
            self.assertEqual(text[item["start"]:item["end"]], item["text"])

    def test_windows_cover_input_and_overlap_without_truncation(self):
        text = " ".join("word" + str(i) for i in range(40))
        import re
        words = [(m.group(), m.start(), m.end()) for m in re.finditer(r"\S+", text)]
        windows = make_windows(text, words, lambda tokens: len(tokens) <= 12, max_words=16, overlap=4)
        self.assertEqual(windows[0]["start"], 0)
        self.assertEqual(windows[-1]["end"], len(text))
        for previous, current in zip(windows, windows[1:]):
            self.assertLess(current["start"], previous["end"])
        self.assertTrue(all(len(w["text"].split()) <= 12 for w in windows))

    def test_bad_prediction_offsets_are_rejected(self):
        with self.assertRaises(ValueError):
            merge_entities("ABC DEF", [{"start": 0, "end": 3, "text": "XYZ", "label": "person", "score": .9}])

    def test_overlap_window_duplicate_keeps_highest_score(self):
        low = {"start": 0, "end": 3, "text": "ABC", "label": "person", "score": .6}
        high = {**low, "score": .9}
        self.assertEqual(merge_entities("ABC DEF", [low, high]), [high])

    def test_person_does_not_become_mask_target(self):
        entities = [{"start": 0, "end": 3, "label": "person"},
                    {"start": 4, "end": 12, "label": "student id number"}]
        segments = [{"line": 0, "start": 0, "end": 3}, {"line": 1, "start": 4, "end": 12}]
        self.assertEqual(selected_lines(entities, segments, {"address", "student id number"}), {1})


if __name__ == "__main__":
    unittest.main()
