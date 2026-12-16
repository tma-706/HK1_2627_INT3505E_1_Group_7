"""Production document HTTP contracts; real RapidFuzz, synthetic OCR pipeline.

TestClient runs ASGI HTTP handling and lifespan. No DB, staging, model download
or GPU. The separate Core HTTPS suite exercises real network/worker persistence.
"""
import base64
import io
import os
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

from PIL import Image
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "apps/matching-service"), str(ROOT / "apps/redaction-service")]
from matching_service.api import app as matching

fake_module = types.ModuleType("redaction_service.pipeline")
fake_module.POLICY_VERSION = "document-redaction-v2"
fake_module.DocumentPipeline = object
with patch.dict(sys.modules, {"redaction_service.pipeline": fake_module}):
    from redaction_service.api import create_app

TOKEN = "document-contract-fixture-only-000000000000"
AUTH = {"Authorization": "Bearer " + TOKEN}
NAME = "Nguy\u1ec5n V\u0103n A"


def post(pid, kind, profiles):
    return {"postId": pid, "type": kind, "categoryId": "document_other", "profiles": profiles}


class MatchingHttpContract(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, LF_INTERNAL_SERVICE_TOKEN=TOKEN)
        self.env.start()
        self.addCleanup(self.env.stop)
        self.client = TestClient(matching, raise_server_exceptions=False)
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)

    def profiles(self, **fields):
        response = self.client.post("/v1/profiles", headers=AUTH,
                                    json={"categoryId": "document_other", **fields})
        self.check_json(response, 200)
        self.assertEqual(response.json()["matcherVersion"], "document-fuzzy-v2")
        return response.json()

    def check_json(self, response, status):
        self.assertEqual(response.status_code, status)
        self.assertEqual(response.headers.get("content-type"), "application/json")
        self.assertEqual(response.headers.get("cache-control"), "no-store")
        self.assertEqual(response.headers.get("x-content-type-options"), "nosniff")

    def rank(self, left, right):
        response = self.client.post("/v1/rank", headers=AUTH, json={
            "query": post("lost-fake", "lost", left),
            "candidates": [post("found-fake", "found", right)]})
        self.check_json(response, 200)
        self.assertEqual(response.json()["matcherVersion"], "document-fuzzy-v2")
        return response.json()["items"]

    def test_ready(self):
        self.check_json(self.client.get("/ready"), 200)

    def test_authentication_required_for_both_operations(self):
        for path in ("/v1/profiles", "/v1/rank"):
            for headers in ({}, {"Authorization": "Bearer wrong"}):
                with self.subTest(path=path, headers=bool(headers)):
                    self.check_json(self.client.post(path, headers=headers, json={}), 401)

    def test_structured_name_works_with_uninformative_description_and_no_image(self):
        result = self.profiles(description="abc", documentDetails={"holderName": NAME})
        self.assertEqual(result["state"], "ready")
        self.assertEqual(result["profiles"][0]["fields"]["holderName"], NAME)

    def test_labeled_description_is_parsed(self):
        result = self.profiles(description="M\u1ea5t th\u1ebb\nH\u1ecd t\u00ean: " + NAME)
        self.assertEqual(result["state"], "ready")

    def test_insufficient_identity_is_http_200_not_a_transport_error(self):
        result = self.profiles(description="Found a card")
        self.assertEqual(result["state"], "insufficientData")
        self.assertEqual(result["profiles"], [])

    def test_name_only_lost_matches_ocr_found_without_penalty_for_extra_fields(self):
        lost = self.profiles(documentDetails={"holderName": NAME})
        found = self.profiles(documents=[{"id": "fake-card",
            "full_text": "Ho ten: NGUYEN VAN A\nNam sinh: 2003\nLop: IT2"}])
        result = self.rank(lost["profiles"], found["profiles"])
        self.assertEqual(len(result), 1)
        self.assertEqual((result[0]["score"], result[0]["evidenceLevel"]), (100, "weak"))
        self.assertEqual(result[0]["matchedFields"], ["holderName"])

    def test_missing_found_profile_returns_http_200_with_empty_items(self):
        lost = self.profiles(documentDetails={"holderName": NAME})
        self.assertEqual(self.rank(lost["profiles"], []), [])

    def test_unrelated_uncertainty_does_not_penalize_name(self):
        left = [{"fields": {"holderName": NAME}}]
        right = [{"fields": {"holderName": NAME, "issuer": "Example Office"},
                  "uncertain": True, "inputConflicts": ["issuer"]}]
        result = self.rank(left, right)
        self.assertEqual((result[0]["score"], result[0]["evidenceLevel"]), (100, "weak"))

    def test_contradictory_birthyear_is_rejected(self):
        left = [{"fields": {"holderName": NAME, "birthYear": "2001"}}]
        right = [{"fields": {"holderName": NAME, "birthYear": "2002"}}]
        self.assertEqual(self.rank(left, right), [])

    def test_two_cards_cannot_supply_one_combined_identity(self):
        found = self.profiles(documents=[
            {"id": "card-a", "full_text": "Ho ten: Nguyen Van A\nNam sinh: 2001"},
            {"id": "card-b", "full_text": "Ho ten: Tran Thi B\nNam sinh: 2002"}])
        self.assertEqual(len(found["profiles"]), 2)
        lost = self.profiles(documentDetails={"holderName": NAME, "birthYear": "2002"})
        self.assertEqual(self.rank(lost["profiles"], found["profiles"]), [])

    def test_malformed_json_and_schema_are_422(self):
        for kwargs in ({"content": b"{"}, {"json": {"categoryId": "document_other", "unexpected": True}}):
            self.check_json(self.client.post("/v1/profiles", headers=AUTH, **kwargs), 422)

    def test_profile_and_body_limits(self):
        many = [{"fields": {"holderName": NAME}}] * 32
        self.check_json(self.client.post("/v1/rank", headers=AUTH, json={
            "query": post("lost", "lost", many), "candidates": []}), 422)
        self.check_json(self.client.post("/v1/profiles", headers=AUTH, content=b" " * 4_000_001), 413)


class FakePipeline:
    def __init__(self):
        self.fail = False
        self.blocked = False

    def process(self, image):
        if self.fail:
            raise RuntimeError("SYNTHETIC-PRIVATE-ERROR")
        return image, {"documents": [{"id": "fake-card", "full_text": "Ho ten: Nguyen Van A"}],
            "review_reasons": [], "blocking_reasons": ["empty_ocr"] if self.blocked else [],
            "publication_status": "blocked" if self.blocked else "needs_review"}


class RedactionHttpContract(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, LF_INTERNAL_SERVICE_TOKEN=TOKEN)
        self.env.start()
        self.addCleanup(self.env.stop)
        self.pipeline = FakePipeline()
        self.client = TestClient(create_app(lambda: self.pipeline), raise_server_exceptions=False)
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)
        buf = io.BytesIO()
        Image.new("RGB", (40, 30), "white").save(buf, "PNG")
        self.image = buf.getvalue()

    def check(self, response, status):
        self.assertEqual(response.status_code, status)
        self.assertEqual(response.headers.get("content-type"), "application/json")
        self.assertEqual(response.headers.get("cache-control"), "no-store")
        self.assertEqual(response.headers.get("x-content-type-options"), "nosniff")
        return response.json()

    def analyse(self, body=None):
        return self.client.post("/v1/analyses", headers=AUTH, content=self.image if body is None else body)

    def test_ready(self):
        self.check(self.client.get("/ready"), 200)

    def test_authentication_before_image_processing(self):
        for headers in ({}, {"Authorization": "Bearer wrong"}):
            self.check(self.client.post("/v1/analyses", headers=headers, content=b"invalid"), 401)

    def test_invalid_image(self):
        self.check(self.analyse(b"invalid"), 422)

    def test_preview_and_private_ocr_metadata_contract(self):
        result = self.check(self.analyse(), 200)
        self.assertEqual(result["policyVersion"], "document-redaction-v2")
        self.assertEqual(result["metadata"]["publication_status"], "needs_review")
        self.assertEqual(len(result["metadata"]["documents"]), 1)
        with Image.open(io.BytesIO(base64.b64decode(result["redactedImageBase64"], validate=True))) as preview:
            self.assertEqual(preview.format, "PNG")
            self.assertEqual(preview.size, (40, 30))

    def test_pipeline_failure_is_503_without_exception_contents(self):
        self.pipeline.fail = True
        response = self.analyse()
        self.check(response, 503)
        self.assertNotIn("SYNTHETIC-PRIVATE-ERROR", response.text)

    def test_blocked_is_successful_analysis_with_blocking_metadata(self):
        self.pipeline.blocked = True
        result = self.check(self.analyse(), 200)
        self.assertEqual(result["metadata"]["publication_status"], "blocked")
        self.assertEqual(result["metadata"]["blocking_reasons"], ["empty_ocr"])

    def test_image_size_limit(self):
        self.check(self.analyse(b" " * 10_000_001), 413)


if __name__ == "__main__":
    unittest.main(verbosity=2)
