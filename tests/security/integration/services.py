"""Test local service contracts with synthetic data and no model downloads."""
import asyncio
import io
import json
import os
import secrets
import sys
from contextlib import contextmanager
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from unittest.mock import MagicMock, patch

import httpx
from PIL import Image

if not __debug__:
    raise RuntimeError("Run without Python optimization")

ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(ROOT / name) for name in
                ("apps/redaction-service", "apps/matching-service", "notebooks")]
from matching_service.api import app as matching

# Load the actual HTTP handlers and wire parser without importing model runtimes.
pipeline = MagicMock(POLICY_VERSION="document-redaction-v2")
with patch.dict(sys.modules, {"redaction_service.pipeline": pipeline}):
    from redaction_service.api import create_app
with patch.dict(sys.modules, {mod: MagicMock() for mod in
                             ("torch", "torch.nn", "peft", "transformers", "numpy", "pandas")}):
    from siglip2_matching_service import matching_handler

internal, semantic, session = (secrets.token_urlsafe(32) for _ in range(3))
os.environ["LF_INTERNAL_SERVICE_TOKEN"] = internal


@contextmanager
def check(case):
    status = "failed"
    try:
        yield
        status = "passed"
    finally:
        if "LF_RESULTS" in os.environ:
            with open(os.environ["LF_RESULTS"], "a", encoding="utf8") as out:
                print(json.dumps({"caseId": case, "status": status}), file=out)
        print(status, case)


def bearer(value):
    return {"Authorization": "Bearer " + value}


def capture(service, response):
    directory = os.environ.get("LF_ZAP_DIR")
    if not directory:
        return
    req = response.request
    auth = req.headers.get("authorization")
    roles = {"Bearer "+internal: "internal", "Bearer "+semantic: "matching", "Bearer "+session: "session"}
    headers = {"host": "core.test"}
    if auth:
        headers["authorization"] = "Bearer fixture"
    body = ""
    if req.headers.get("content-type") == "application/json":
        headers["content-type"] = "application/json"
        body = req.content.decode()
    row = dict(fixture=service, actor=roles.get(auth, "anonymous"), method=req.method,
               url="/"+service+req.url.path, route=req.url.path, headers=headers, body=body,
               status=response.status_code, response=dict(response.headers), text=response.text)
    with open(Path(directory)/"traffic.jsonl", "a", encoding="utf8") as out:
        print(json.dumps(row), file=out)


def observe(service):
    async def record(response):
        await response.aread()
        capture(service, response)
    return {"response": [record]}


async def contract(client, name, path, payload, limit, over, code):
    async def post(body, headers):
        args = {"content": body} if isinstance(body, bytes) else {"json": body}
        return await client.post(path, headers=headers, **args)

    with check(name + "-auth"):
        assert (await post(payload, {})).status_code == 401
        assert (await post(payload, bearer(internal))).status_code == 200
    with check(name + "-role"):
        for other in (session, semantic):
            assert (await post(payload, bearer(other))).status_code == 401
    with check(name + "-limit"):
        assert (await post(limit, bearer(internal))).status_code == 200
        assert (await post(over, bearer(internal))).status_code == code


async def services():
    model = MagicMock()
    model.process.side_effect = lambda image: (image, {})
    redaction = create_app(lambda: model)
    buf = io.BytesIO()
    Image.new("RGB", (12, 12)).save(buf, format="PNG")
    png = buf.getvalue()
    async with redaction.router.lifespan_context(redaction), httpx.AsyncClient(
        event_hooks=observe("ocr"), transport=httpx.ASGITransport(app=redaction), base_url="http://fixture"
    ) as client:
        with check("ocr-ready"):
            assert (await client.get("/ready")).json() == {
                "status": "ready", "policyVersion": "document-redaction-v2"}
        bounded = png.ljust(10_000_000, b"\0")
        await contract(client, "ocr", "/v1/analyses", png, bounded, bounded+b"x", 413)
        with check("ocr-error"):
            assert model.process.call_count == 2
            model.process.side_effect = RuntimeError("private fixture")
            response = await client.post("/v1/analyses", content=png, headers=bearer(internal))
            assert response.status_code == 503
            assert response.json() == {"detail": "Document processing unavailable"}

    async with matching.router.lifespan_context(matching), httpx.AsyncClient(
        event_hooks=observe("rapidfuzz"), transport=httpx.ASGITransport(app=matching), base_url="http://fixture"
    ) as client:
        with check("fuzzy-ready"):
            assert (await client.get("/ready")).json() == {
                "status": "ready", "matcherVersion": "document-fuzzy-v2"}
        def profiles(n):
            return {"categoryId": "student_card",
                    "documents": [{"id": str(i), "full_text": "Demo"} for i in range(n)]}

        def rank(n):
            base = {"categoryId": "student_card", "profiles": []}
            return {"query": dict(base, type="lost", postId="query"),
                    "candidates": [dict(base, type="found", postId=str(i)) for i in range(n)]}

        for name, build, maximum in (("profiles", profiles, 150), ("rank", rank, 100)):
            path = "/v1/" + name
            await contract(client, name, path, build(1), build(maximum), build(maximum+1), 422)
            with check(name + "-error"):
                response = await client.post(path, json=build(1))
                assert response.status_code == 401 and response.json() == {"detail": "Unauthorized"}


def semantic_service():
    matcher = MagicMock()
    matcher.rank.return_value = []
    handler = matching_handler(matcher, semantic, 0.5)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            def record(response):
                response.read()
                capture("siglip", response)
            with httpx.Client(event_hooks={"response": [record]}, base_url=f"http://127.0.0.1:{server.server_port}", trust_env=False) as client:
                def post(n, token=None):
                    data = {"query": {"description": "Lost wallet"},
                            "candidates": [{"postId": str(i), "description": "Found wallet"} for i in range(n)]}
                    return client.post("/rank", json=data, headers=bearer(token) if token else {})
                with check("semantic-ready"):
                    assert client.get("/ready").json() == {"status": "ready"}
                with check("semantic-auth"):
                    assert post(1).status_code == 401 and post(1, semantic).status_code == 200
                with check("semantic-role"):
                    assert all(post(1, key).status_code == 401 for key in (session, internal))
                with check("semantic-limit"):
                    assert post(200, semantic).status_code == 200
                    assert post(201, semantic).status_code == 400
                    assert matcher.rank.call_count == 2
                with check("semantic-error"):
                    matcher.rank.side_effect = RuntimeError("private fixture")
                    response = post(1, semantic)
                    assert response.status_code == 503 and response.json() == {"error": "matching_unavailable"}
                    assert response.headers["cache-control"] == "no-store"
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    asyncio.run(services())
    semantic_service()
