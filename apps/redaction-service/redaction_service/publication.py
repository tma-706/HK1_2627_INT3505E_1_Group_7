"""Persist backend data and withhold candidates with unresolved private regions."""
from pathlib import Path
from uuid import uuid4

from .common import write_json


BLOCKING_REASONS = frozenset({"unresolved_sensitive_span", "identifier_value_missing", "empty_ocr"})


def save_outputs(out, stem, image, mask, payload):
    out = Path(out)
    if Path(stem).name != stem or stem in ("", ".", ".."):
        raise ValueError("Output stem must be a file name")
    reasons = sorted(set(payload["review_reasons"]))
    blocked = sorted(BLOCKING_REASONS.intersection(reasons))
    public = out / "public" / f"{stem}.png"
    candidate = out / "private/candidates" / f"{stem}.png"
    for folder in ("public", "private/candidates", "private/ocr", "private/masks"):
        (out / folder).mkdir(parents=True, exist_ok=True)
    # A rerun must not leave the old public image visible after a blocked pass.
    # Archive it rather than deleting user output.
    archived = None
    if public.exists():
        archive = out / "private/previous_public"
        archive.mkdir(parents=True, exist_ok=True)
        archived = archive / f"{stem}-{uuid4().hex}.png"
        public.replace(archived)
    destination = candidate if blocked else public
    image.save(destination)
    mask.save(out / "private/masks" / f"{stem}.png")
    payload.update(schema_version=2, review_reasons=reasons, review_required=bool(reasons),
                   blocking_reasons=blocked,
                   publication_status="blocked" if blocked else ("needs_review" if reasons else "unreviewed"),
                   public_image=str(public.relative_to(out)) if not blocked else None,
                   private_candidate=str(candidate.relative_to(out)) if blocked else None,
                   archived_previous_public=str(archived.relative_to(out)) if archived else None)
    write_json(out / "private/ocr" / f"{stem}.json", payload)
    return payload
