"""Internal image API. Core owns upload authorization, persistence and publication."""
import asyncio
import base64
import hmac
import io
import os
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request
from PIL import Image, ImageOps, UnidentifiedImageError
from .pipeline import DocumentPipeline, POLICY_VERSION

MAX_INPUT = 10_000_000
Image.MAX_IMAGE_PIXELS = 16_000_000


def create_app(pipeline_factory=None):
    @asynccontextmanager
    async def lifespan(app):
        token = os.environ.get("LF_INTERNAL_SERVICE_TOKEN", "")
        if len(token) < 32:
            raise RuntimeError("LF_INTERNAL_SERVICE_TOKEN must contain at least 32 characters")
        app.state.token = token
        app.state.pipeline = (pipeline_factory or DocumentPipeline)()
        app.state.slots = asyncio.Semaphore(2)
        yield

    app = FastAPI(title="Internal document processing", lifespan=lifespan,
                  docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Strict-Transport-Security"] = "max-age=31536000"
        return response


    @app.get("/ready")
    def ready():
        return {"status": "ready", "policyVersion": POLICY_VERSION}

    @app.post("/v1/analyses")
    async def analyse(request: Request):
        supplied = request.headers.get("authorization", "")
        if not hmac.compare_digest(supplied, "Bearer " + app.state.token):
            raise HTTPException(401, "Unauthorized")
        async with app.state.slots:
            chunks, total = [], 0
            async for chunk in request.stream():
                total += len(chunk)
                if total > MAX_INPUT:
                    raise HTTPException(413, "Image too large")
                chunks.append(chunk)
            try:
                with Image.open(io.BytesIO(b"".join(chunks))) as source:
                    if source.format not in ("JPEG", "PNG", "WEBP") or getattr(source, "n_frames", 1) != 1:
                        raise ValueError("Unsupported image")
                    if source.width * source.height > 16_000_000:
                        raise ValueError("Image dimensions too large")
                    image = ImageOps.exif_transpose(source).convert("RGB")
                    image.thumbnail((1600, 1600))
            except (ValueError, OSError, UnidentifiedImageError, Image.DecompressionBombError):
                raise HTTPException(422, "Invalid image") from None
            try:
                masked, metadata = await asyncio.to_thread(app.state.pipeline.process, image)
            except Exception:
                # Never include OCR, source bytes or third-party exception messages.
                raise HTTPException(503, "Document processing unavailable") from None
            output = io.BytesIO()
            masked.save(output, "PNG")
            return {"policyVersion": POLICY_VERSION, "metadata": metadata,
                    "redactedImageBase64": base64.b64encode(output.getvalue()).decode("ascii")}

    return app


app = create_app()
