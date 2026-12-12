import hmac
import os
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from .profiles import build_profiles
from .scoring import rank, VERSION


class ProfileInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    categoryId: str = Field(max_length=100)
    title: str = Field(default="", max_length=100)
    description: str = Field(default="", max_length=2000)
    documentDetails: dict[str, str] = Field(default_factory=dict, max_length=9)
    documents: list[dict] = Field(default_factory=list, max_length=150)


class PostInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    postId: str = Field(max_length=100)
    type: str = Field(pattern="^(lost|found)$")
    categoryId: str = Field(max_length=100)
    profiles: list[dict] = Field(max_length=31)


class RankInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: PostInput
    candidates: list[PostInput] = Field(max_length=100)


@asynccontextmanager
async def lifespan(app):
    token = os.environ.get("LF_INTERNAL_SERVICE_TOKEN", "")
    if len(token) < 32:
        raise RuntimeError("LF_INTERNAL_SERVICE_TOKEN must contain at least 32 characters")
    app.state.token = token
    yield


app = FastAPI(title="Internal document matching", lifespan=lifespan,
              docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def authenticate(request: Request, call_next):
    if request.url.path != "/ready" and not hmac.compare_digest(
            request.headers.get("authorization", ""), "Bearer " + app.state.token):
        return JSONResponse({"detail": "Unauthorized"}, status_code=401)
    async def bounded():
        size = 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > 4_000_000:
                raise ValueError("Request too large")
            yield chunk
    if request.url.path != "/ready":
        try:
            request._body = b"".join([chunk async for chunk in bounded()])
        except ValueError:
            return JSONResponse({"detail": "Request too large"}, status_code=413)
    return await call_next(request)


@app.get("/ready")
def ready():
    return {"status": "ready", "matcherVersion": VERSION}


@app.post("/v1/profiles")
def profiles(value: ProfileInput):
    built = build_profiles(value.categoryId, value.title, value.description, value.documentDetails, value.documents)
    useful = any(p["fields"].get("holderName") or p["fields"].get("documentNumber") for p in built)
    return {"profiles": built, "state": "ready" if useful else "insufficientData", "matcherVersion": VERSION}


@app.post("/v1/rank")
def ranking(value: RankInput):
    return {"items": rank(value.query.model_dump(), [c.model_dump() for c in value.candidates]), "matcherVersion": VERSION}
