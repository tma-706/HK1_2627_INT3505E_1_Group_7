"""Exercise the production SigLIP2 HTTP handler without weights or ML packages.

Only unused heavy imports and the model instance are substituted. The handler,
read_request and Vietnamese text normalizer are imported from production files.
"""
import http.client
import importlib
import json
from pathlib import Path
import sys
import threading
import types
import unittest
from unittest.mock import patch
from http.server import ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "notebooks"))


def import_handler():
    names = ["torch", "torch.nn", "torch.nn.functional", "peft", "transformers",
             "numpy", "pandas", "PIL", "PIL.Image", "PIL.ImageOps"]
    modules = {name: types.ModuleType(name) for name in names}
    modules["torch"].inference_mode = lambda: lambda function: function
    modules["torch.nn"].functional = modules["torch.nn.functional"]
    modules["peft"].PeftModel = object
    modules["pandas"].DataFrame = object
    modules["transformers"].AutoModel = object
    modules["transformers"].AutoProcessor = object
    modules["PIL"].Image = modules["PIL.Image"]
    modules["PIL"].ImageOps = modules["PIL.ImageOps"]
    with patch.dict(sys.modules, modules):
        return importlib.import_module("siglip2_matching_service")


service = import_handler()
TOKEN = "contract-provider-test-token-0000000000"


class FakeMatcher:
    def __init__(self):
        self.fail = False
        self.block = False
        self.entered = threading.Event()
        self.release = threading.Event()

    def rank(self, query, candidates, **kwargs):
        if self.fail:
            raise RuntimeError("controlled inference failure")
        if self.block:
            self.entered.set()
            self.release.wait(5)
        return [{"candidatePostId": item["postId"], "score": 0.95} for item in candidates]


class SiglipHttpContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.matcher = FakeMatcher()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), service.matching_handler(cls.matcher, TOKEN, image_weight=0.5))
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(5)

    def setUp(self):
        self.matcher.fail = False
        self.matcher.block = False
        self.matcher.entered.clear()
        self.matcher.release.clear()
        self.payload = {"query": {"description": "Mình mất ví màu xanh"},
                        "candidates": [{"postId": "found-1", "description": "Nhặt được ví xanh"}]}

    def request(self, path="/rank", payload=None, token=TOKEN, method="POST", headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=8)
        body = json.dumps(self.payload if payload is None else payload).encode("utf-8")
        values = {"Authorization": "Bearer " + token, "Content-Type": "application/json"}
        values.update(headers or {})
        try:
            conn.request(method, path, body=body if method == "POST" else None, headers=values)
            response = conn.getresponse()
            self.assertEqual(response.getheader("Content-Type"), "application/json")
            self.assertEqual(response.getheader("Cache-Control"), "no-store")
            return response.status, json.loads(response.read())
        finally:
            conn.close()

    def test_ready_and_unknown_routes(self):
        self.assertEqual(self.request("/ready", method="GET"), (200, {"status": "ready"}))
        self.assertEqual(self.request("/unknown")[0], 404)

    def test_service_token_required(self):
        self.assertEqual(self.request(token="incorrect")[0], 401)

    def test_rank_response(self):
        status, data = self.request()
        self.assertEqual(status, 200)
        self.assertEqual(data, {"items": [{"candidatePostId": "found-1", "score": 0.95}]})

    def test_empty_candidates(self):
        self.payload["candidates"] = []
        self.assertEqual(self.request(), (200, {"items": []}))

    def test_invalid_query_and_duplicate_ids(self):
        self.assertEqual(self.request(payload={"query": {"description": "  "}, "candidates": []})[0], 400)
        self.payload["candidates"] *= 2
        self.assertEqual(self.request()[0], 400)

    def test_candidate_limit(self):
        self.payload["candidates"] = [{"postId": str(i), "description": "ví xanh"} for i in range(201)]
        self.assertEqual(self.request()[0], 400)

    def test_body_size_limit(self):
        self.assertEqual(self.request(headers={"Content-Length": str(service.MAX_BODY_BYTES + 1)})[0], 400)

    def test_inference_failure_is_retryable(self):
        self.matcher.fail = True
        self.assertEqual(self.request(), (503, {"error": "matching_unavailable"}))

    def test_busy_lock_rejects_second_request(self):
        self.matcher.block = True
        results = []
        thread = threading.Thread(target=lambda: results.append(self.request()), daemon=True)
        thread.start()
        try:
            self.assertTrue(self.matcher.entered.wait(3))
            self.assertEqual(self.request(), (503, {"error": "matcher_busy"}))
        finally:
            self.matcher.release.set()
            thread.join(5)
        self.assertEqual(results[0][0], 200)


if __name__ == "__main__":
    unittest.main(verbosity=2)
