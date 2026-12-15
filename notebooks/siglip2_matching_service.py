"""Serve the local SigLIP 2 matcher on the private Core-to-model connection."""

import argparse
import hmac
import json
import os
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock, Thread

from siglip2_matching import Siglip2Matcher, read_request, read_wire_image


MAX_BODY_BYTES = 8 * 1024 * 1024
MAX_CANDIDATES = 200


def matching_handler(matcher, token, image_weight):
    inference_lock = Lock()
    expected_auth = f"Bearer {token}".encode("ascii")

    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            self.request.settimeout(10)
            super().setup()

        def log_message(self, *_args):
            # Requests contain processed text from private Lost posts.
            return

        def send_json(self, status, data):
            payload = json.dumps(data, allow_nan=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(payload)

        def do_GET(self):
            if self.path == "/ready":
                self.send_json(200, {"status": "ready"})
            else:
                self.send_json(404, {"error": "not_found"})

        def do_POST(self):
            if self.path != "/rank":
                self.send_json(404, {"error": "not_found"})
                return
            supplied_auth = self.headers.get("Authorization", "").encode("latin-1")
            if not hmac.compare_digest(supplied_auth, expected_auth):
                self.send_json(401, {"error": "invalid_service_token"})
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = 0
            if not 0 < length <= MAX_BODY_BYTES:
                self.send_json(400, {"error": "invalid_body_size"})
                return
            try:
                payload = json.loads(self.rfile.read(length).decode("utf-8"))
                query, candidates = read_request(payload)
                if len(candidates) > MAX_CANDIDATES:
                    raise ValueError("Too many candidates")
                query_image = read_wire_image(payload["query"].get("imageBase64"))
                candidate_images = {item["postId"]: read_wire_image(item["imageBase64"])
                                    for item in candidates if item.get("imageBase64") is not None}
            except (OSError, ValueError):
                self.send_json(400, {"error": "invalid_matching_request"})
                return
            if not inference_lock.acquire(blocking=False):
                self.send_json(503, {"error": "matcher_busy"})
                return
            try:
                items = matcher.rank(query, candidates, limit=max(len(candidates), 1),
                                     query_title=payload["query"].get("title"), query_image=query_image,
                                     candidate_images=candidate_images, image_weight=image_weight)
                self.send_json(200, {"items": items})
            except (RuntimeError, ValueError):
                self.send_json(503, {"error": "matching_unavailable"})
            finally:
                inference_lock.release()

    return Handler


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-path", required=True)
    parser.add_argument("--adapter-path", required=True)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8775)
    parser.add_argument("--device", choices=("auto", "cpu", "cuda", "xpu"), default="auto")
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--image-weight", type=float, default=0.15, help="Visual weight when either post lacks a title.")
    parser.add_argument("--exit-on-stdin-close", action="store_true", help="Stop when the parent closes stdin.")
    args = parser.parse_args()
    if not 0 <= args.image_weight <= 1:
        parser.error("--image-weight must be between 0 and 1.")
    token = os.environ.get("LF_MATCHING_TOKEN", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,}", token):
        parser.error("Set LF_MATCHING_TOKEN to a URL-safe secret of at least 32 characters.")
    matcher = Siglip2Matcher(args.model_path, args.adapter_path, device=args.device, batch_size=args.batch_size)
    with ThreadingHTTPServer((args.host, args.port), matching_handler(matcher, token, args.image_weight)) as server:
        if args.exit_on_stdin_close:
            def stop_on_eof():
                sys.stdin.buffer.read()
                server.shutdown()

            Thread(target=stop_on_eof, daemon=True).start()
        print(f"SigLIP 2 matcher ready at {args.host}:{server.server_port} on {matcher.device}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
