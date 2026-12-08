"""Character offsets and OCR word geometry; never estimate pixel positions from text length."""
from difflib import SequenceMatcher
import unicodedata
import cv2
import numpy as np

from .common import unaccent


def fold_offsets(text):
    folded, offsets = [], []
    for index, character in enumerate(text):
        for value in unaccent(character):
            folded.append(value)
            offsets.append(index)
    return "".join(folded), offsets


def original_range(text, offsets, start, end):
    if end <= start or not offsets:
        return None
    left, right = offsets[start], offsets[end - 1] + 1
    while right < len(text) and unicodedata.combining(text[right]):
        right += 1
    return left, right


def align_span(source, target, start, end):
    if source == target:
        return (start, end), False
    left, left_map = fold_offsets(source)
    right, right_map = fold_offsets(target)
    source_indices = [i for i, offset in enumerate(left_map) if start <= offset < end]
    if not source_indices:
        return None, True
    begin, finish = source_indices[0], source_indices[-1] + 1
    locations, uncertain = [], False
    for operation, a, b, c, d in SequenceMatcher(None, left, right, autojunk=False).get_opcodes():
        lo, hi = max(a, begin), min(b, finish)
        if lo >= hi:
            continue
        if operation == "equal":
            locations.extend((c + lo - a, c + hi - a - 1))
        elif operation == "replace" and c < d:
            locations.extend((c, d - 1))
            uncertain = True
        elif operation == "delete":
            uncertain = True
    if not locations:
        return None, True
    return original_range(target, right_map, min(locations), max(locations) + 1), uncertain


def row_segments(row, lines, source):
    parts, segments, position = [], [], 0
    for number, index in enumerate(row["line_indices"]):
        if number:
            parts.append(" ")
            position += 1
        line = lines[index]
        value = line["latin"] if source == "latin" else (line["vietnamese"] or line["latin"])
        segments.append({"line": index, "start": position, "end": position + len(value), "text": value})
        parts.append(value)
        position += len(value)
    return "".join(parts), segments


def word_regions(line):
    """Map Paddle words monotonically; omitted punctuation/whitespace is OK."""
    text, cursor, regions = line["latin"], 0, []
    detection = np.asarray(line["polygon"], dtype=np.float32)
    if detection.shape != (4, 2) or not np.isfinite(detection).all() or cv2.contourArea(detection) <= 0:
        return []
    for word in line.get("words", []):
        value = word["text"]
        if not value:
            continue
        start = text.find(value, cursor)
        if start < 0 or any(c.isalnum() for c in text[cursor:start]):
            return []
        polygon = np.asarray(word["polygon"], dtype=np.float32)
        if polygon.shape != (4, 2) or not np.isfinite(polygon).all() or cv2.contourArea(polygon) <= 0:
            return []
        # Paddle can report axis-aligned word boxes shorter than an inclined
        # detection. Use the measured word interval with the full line height;
        # never infer a word's position from character count.
        axis = 0 if abs(detection[1, 0] - detection[0, 0]) >= abs(detection[1, 1] - detection[0, 1]) else 1
        bounds = [detection.min(axis=0), detection.max(axis=0)]
        lo, hi = polygon[:, axis].min(), polygon[:, axis].max()
        bounds[0][axis], bounds[1][axis] = lo, hi
        a, b = bounds
        strip = np.array([[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]], dtype=np.float32)
        area, band = cv2.intersectConvexConvex(detection, strip)
        if band is None or area <= 0:
            return []
        regions.append({**word, "polygon": band.reshape(-1, 2).tolist(),
                        "original_polygon": word["polygon"], "start": start, "end": start + len(value)})
        cursor = start + len(value)
    return regions


def intersects(first, second):
    return first[0] < second[1] and second[0] < first[1]
