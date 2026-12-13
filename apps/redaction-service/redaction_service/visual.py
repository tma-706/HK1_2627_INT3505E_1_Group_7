"""Combine OCR masks with independent QR/barcode and face privacy regions."""
import time

import numpy as np
from PIL import Image, ImageDraw

from .masking import draw_region, machine_codes
from .card_electronics import contact_chips, contactless_marks


def apply_visual_redactions(image, mask, policy, face_detector=None, rows=()):
    mask = mask.copy()
    draw = ImageDraw.Draw(mask)
    actions, review = [], []
    start = time.perf_counter()
    codes = machine_codes(image) if policy.get("detect_machine_readable_codes", False) else []
    code_seconds = time.perf_counter() - start
    for polygon in codes:
        draw_region(draw, polygon, 0.2)
        actions.append({"reason": "machine_readable_code", "polygon": polygon})
    start = time.perf_counter()
    chips = contact_chips(image) if policy.get("redact_contact_chips", False) else []
    marks = contactless_marks(image) if policy.get("redact_contactless_marks", False) else []
    for reason, polygons in (("contact_chip", chips), ("contactless_mark", marks)):
        for polygon in polygons:
            draw_region(draw, polygon, .15)
            actions.append({"reason": reason, "polygon": polygon})
    electronics_seconds = time.perf_counter() - start
    start = time.perf_counter()
    faces = []
    if policy.get("redact_faces", False):
        if face_detector is None:
            raise RuntimeError("Face redaction is enabled but detector is not initialized")
        faces = face_detector.detect(image)
        for face in faces:
            draw.polygon([tuple(p) for p in face["polygon"]], fill=255)
            actions.append(face)
        named_document = any(field["kind"] == "person" for row in rows
                             for analysis in row.get("decision", {}).get("analyses", [])
                             for field in analysis["fields"])
        if not faces and named_document:
            review.append("face_not_detected_on_document")
    face_seconds = time.perf_counter() - start
    pixels = np.array(image)
    pixels[np.asarray(mask) > 0] = 0
    timings = {"machine_codes": len(codes), "faces": len(faces),
               "contact_chips": len(chips), "contactless_marks": len(marks),
               "card_electronics_seconds": electronics_seconds,
               "machine_code_seconds": code_seconds, "face_detection_seconds": face_seconds}
    return Image.fromarray(pixels), mask, actions, review, timings
