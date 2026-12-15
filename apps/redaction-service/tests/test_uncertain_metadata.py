"""Synthetic OCR fixture; no model load, images from users or storage/DB access."""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from redaction_service import pipeline as module


class OcrReliabilityMetadata(unittest.TestCase):
    def run_pipeline(self, quality, reasons=()):
        image = Image.new('RGB', (120, 80), 'white')
        mask = Image.new('L', image.size)
        lines = [{'index': 0}, {'index': 1}]
        documents = [{'id': 'card-a', 'line_indices': [0], 'row_indices': [0]},
                     {'id': 'card-b', 'line_indices': [1], 'row_indices': [1]}]
        rows = [{'line_indices': [0], 'vietnamese': 'Fake first row', 'latin': 'Fake first row Latin'},
                {'line_indices': [1], 'vietnamese': 'Fake second row', 'latin': 'Fake second row Latin'}]
        pipeline = module.DocumentPipeline.__new__(module.DocumentPipeline)
        pipeline.policy = {}
        pipeline.faces = None
        pipeline.recognizer = None
        pipeline.ocr = SimpleNamespace(predict=lambda _: [{'dt_polys': np.empty((0, 4, 2))}])
        with patch.object(module, 'read_all_lines', return_value=lines), \
                patch.object(module, 'group_documents', return_value=(documents, rows, {'review_reasons': []})), \
                patch.object(module, 'apply_policy', return_value=(image, mask, [], list(reasons))), \
                patch.object(module, 'assess_ocr_quality', return_value=quality), \
                patch.object(module, 'apply_visual_redactions', return_value=(image, mask, [], [], {})):
            _, result = pipeline._process(image)
        return result

    def test_uncertain_rows_stay_with_their_own_card(self):
        result = self.run_pipeline([{'line': 1, 'reason': 'low_ocr_confidence'}])
        self.assertFalse(result['documents'][0]['uncertain'])
        self.assertEqual(result['documents'][0]['uncertain_texts'], [])
        self.assertTrue(result['documents'][1]['uncertain'])
        self.assertEqual(result['documents'][1]['uncertain_texts'], ['Fake second row', 'Fake second row Latin'])
        self.assertEqual(result['publication_status'], 'needs_review')

    def test_mask_alignment_warning_does_not_taint_recognized_fields(self):
        result = self.run_pipeline([], ['uncertain_span_alignment'])
        self.assertTrue(all(not document['uncertain'] for document in result['documents']))
        self.assertEqual(result['blocking_reasons'], [])

    def test_existing_blocking_policy_is_unchanged(self):
        for reason in ['empty_ocr', 'unresolved_sensitive_span', 'identifier_value_missing']:
            with self.subTest(reason=reason):
                result = self.run_pipeline([], [reason])
                self.assertEqual(result['publication_status'], 'blocked')
                self.assertIn(reason, result['blocking_reasons'])


if __name__ == '__main__':
    unittest.main()
