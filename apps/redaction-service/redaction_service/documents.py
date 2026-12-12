"""Group OCR by measured document boundaries, with conservative layout fallbacks."""
import time

import cv2
import numpy as np

from .layout import assemble_rows, line_geometry
from .policy import field_labels


def _line_polygon(line):
    return cv2.convexHull(np.asarray(line["polygon"], dtype=np.float32)).reshape(-1, 2)


def _coverage(line, polygon):
    source = _line_polygon(line)
    area = cv2.contourArea(source)
    if area <= 0:
        return 0.0
    intersection, _ = cv2.intersectConvexConvex(source, np.asarray(polygon, dtype=np.float32))
    return min(1.0, intersection / area)


def _iou(first, second):
    intersection, _ = cv2.intersectConvexConvex(np.asarray(first, np.float32), np.asarray(second, np.float32))
    union = cv2.contourArea(np.asarray(first, np.float32)) + cv2.contourArea(np.asarray(second, np.float32)) - intersection
    return intersection / union if union > 0 else 0.0


def boundary_candidates(image, lines, policy):
    """Find convex paper/card quadrilaterals; no fixed position or card template."""
    factor = min(1.0, 960 / max(image.size))
    rgb = np.asarray(image.convert("RGB"))
    if factor != 1:
        rgb = cv2.resize(rgb, None, fx=factor, fy=factor, interpolation=cv2.INTER_AREA)
    sx, sy = rgb.shape[1] / image.width, rgb.shape[0] / image.height
    gray = cv2.GaussianBlur(cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY), (5, 5), 0)
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    _, dark = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    saturated = ((hsv[:, :, 1] > 35) & (hsv[:, :, 2] > 60)).astype(np.uint8) * 255
    sources = [cv2.Canny(gray, 30, 90), cv2.Canny(gray, 60, 180), dark, saturated]
    minimum = policy.get("document_min_area_ratio", 0.04) * image.width * image.height
    minimum_lines = policy.get("document_min_lines", 3)
    candidates = []
    for source in sources:
        connected = cv2.morphologyEx(source, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
        contours, _ = cv2.findContours(connected, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        for contour in contours:
            if cv2.contourArea(contour) / (sx * sy) < minimum:
                continue
            perimeter = cv2.arcLength(contour, True)
            for epsilon in (0.015, 0.025, 0.04):
                quad = cv2.approxPolyDP(contour, epsilon * perimeter, True)
                if len(quad) != 4 or not cv2.isContourConvex(quad):
                    continue
                polygon = cv2.convexHull(quad.astype(np.float32).reshape(-1, 2) /
                                         np.array([sx, sy], np.float32)).reshape(-1, 2)
                if cv2.contourArea(polygon) < minimum:
                    continue
                sides = np.linalg.norm(polygon - np.roll(polygon, 1, axis=0), axis=1)
                if sides.min() <= 0 or sides.max() / sides.min() > 6:
                    continue
                if any(_iou(polygon, c["polygon"]) > 0.85 for c in candidates):
                    continue
                ids = [i for i, line in enumerate(lines) if _coverage(line, polygon) >= 0.8]
                if len(ids) >= minimum_lines:
                    candidates.append({"polygon": polygon.tolist(), "line_indices": ids,
                                       "area": cv2.contourArea(polygon)})
                break
    return candidates


def _anchors(lines, ids, fields):
    kinds = set()
    for index in ids:
        for key in ("latin", "vietnamese"):
            for field in fields(lines[index].get(key, "")):
                if field["kind"] in ("person", "identifier", "address", "date"):
                    kinds.add(field["kind"])
    return kinds


def _label_only(line, fields):
    for key in ("latin", "vietnamese"):
        labels = fields(line.get(key, ""))
        if labels and all(f["value_start"] == f["value_end"] for f in labels):
            return True
    return False


def _physical_groups(candidates, line_count):
    """Select spatially disjoint boundaries, rejecting nested panels/frames."""
    best, best_score = [], (0, 0)
    ordered = sorted(candidates, key=lambda c: (-len(c["line_indices"]), -c["area"]))[:64]
    for seed in ordered:
        selected = [seed]
        occupied = set(seed["line_indices"])
        for candidate in ordered:
            if candidate is seed or occupied.intersection(candidate["line_indices"]):
                continue
            for previous in selected:
                intersection, _ = cv2.intersectConvexConvex(np.asarray(candidate["polygon"], np.float32),
                                                           np.asarray(previous["polygon"], np.float32))
                if intersection / min(candidate["area"], previous["area"]) > 0.03:
                    break
            else:
                selected.append(candidate)
                occupied.update(candidate["line_indices"])
        score = (len(occupied), len(selected))
        if len(selected) >= 2 and score > best_score:
            best, best_score = selected, score
    if best and best_score[0] >= 0.65 * line_count:
        return [{"polygon": c["polygon"], "boundary_source": "image_quadrilateral"} for c in best]
    return []


def _gutter_groups(lines, policy, fields):
    """Recursive XY cuts in deskewed OCR space, supported by repeated field types."""
    if not lines:
        return []
    angle = float(np.median([line_geometry(line["polygon"])[2] for line in lines]))
    cosine, sine = np.cos(angle), np.sin(angle)
    rotation = np.array([[cosine, sine], [-sine, cosine]])
    projected = [np.asarray(line["polygon"], float) @ rotation.T for line in lines]
    heights = [line_geometry(line["polygon"])[1] for line in lines]
    minimum_lines = policy.get("document_min_lines", 3)

    def divide(ids):
        candidates = []
        height = float(np.median([heights[i] for i in ids]))
        for axis in (0, 1):
            intervals = sorted((projected[i][:, axis].min(), projected[i][:, axis].max()) for i in ids)
            merged = []
            for low, high in intervals:
                if merged and low <= merged[-1][1]:
                    merged[-1][1] = max(merged[-1][1], high)
                else:
                    merged.append([low, high])
            for first, second in zip(merged, merged[1:]):
                low, high = first[1], second[0]
                if high - low < height * policy.get("document_gap_min_heights", 1.0):
                    continue
                before = [i for i in ids if projected[i][:, axis].max() <= low]
                after = [i for i in ids if projected[i][:, axis].min() >= high]
                if min(len(before), len(after)) < minimum_lines:
                    continue
                shared = _anchors(lines, before, fields) & _anchors(lines, after, fields)
                # A normal label/value column cannot qualify: both parts need
                # document evidence, not just whitespace or numbers alone.
                if "person" not in shared and len(shared) < 2:
                    continue
                candidates.append(((high - low) / height, -axis, before, after))
        if not candidates:
            return [ids]
        _, _, before, after = max(candidates, key=lambda item: item[:2])
        return divide(before) + divide(after)

    partitions = divide(list(range(len(lines))))
    return [{"line_indices": ids, "boundary_source": "ocr_gutter"} for ids in partitions]


def _reading_order(groups, lines):
    def bounds(group):
        points = np.concatenate([np.asarray(lines[i]["polygon"], float) for i in group["line_indices"]])
        return [float(points[:, 0].min()), float(points[:, 1].min()),
                float(points[:, 0].max()), float(points[:, 1].max())]
    bands = []
    for group in sorted(groups, key=lambda g: (bounds(g)[1], bounds(g)[0])):
        box = bounds(group)
        for band in bands:
            ref = bounds(band[0])
            if min(box[3], ref[3]) - max(box[1], ref[1]) >= 0.4 * min(box[3] - box[1], ref[3] - ref[1]):
                band.append(group)
                break
        else:
            bands.append([group])
    return [g for band in bands for g in sorted(band, key=lambda g: bounds(g)[0])]


def group_documents(image, lines, policy):
    """Return document groups and per-group rows; never discard or duplicate OCR."""
    start = time.perf_counter()
    enabled = policy.get("group_documents", True)
    # Keep this cache local to one image, so private OCR is not retained across jobs.
    field_cache = {}

    def fields(text):
        if text not in field_cache:
            field_cache[text] = field_labels(text, policy)
        return field_cache[text]
    if (policy.get("document_min_lines", 3) < 2 or
            not 0 < policy.get("document_min_area_ratio", 0.04) < 1 or
            policy.get("document_gap_min_heights", 1.0) <= 0 or
            policy.get("document_row_gap_heights", 8.0) <= 0):
        raise ValueError("Invalid document grouping policy")
    review, unassigned, ambiguities = [], [], []
    method = "single_region"
    groups = []
    candidates = boundary_candidates(image, lines, policy) if enabled and lines else []
    # A visible outer sheet containing all OCR is evidence that inner boxes
    # are panels of one document. Ignore image-edge frames as scene boundaries.
    enclosing = []
    for candidate in candidates:
        points = np.asarray(candidate["polygon"])
        if (len(candidate["line_indices"]) >= 0.95 * len(lines) and
                points[:, 0].min() > 0.01 * image.width and points[:, 1].min() > 0.01 * image.height and
                points[:, 0].max() < 0.99 * image.width and points[:, 1].max() < 0.99 * image.height):
            enclosing.append(candidate)
    physical = _physical_groups(candidates, len(lines)) if not enclosing else []
    if physical:
        method = "image_boundaries"
        for group in physical:
            group["line_indices"] = []
        for index, line in enumerate(lines):
            coverage = [_coverage(line, group["polygon"]) for group in physical]
            best = int(np.argmax(coverage))
            if coverage[best] >= 0.8 and sum(value > 0.1 for value in coverage) == 1:
                physical[best]["line_indices"].append(index)
            else:
                unassigned.append(index)
                if sum(value > 0.1 for value in coverage) > 1:
                    ambiguities.append({"line_index": index, "reason": "line_crosses_document_boundaries"})
        groups = [g for g in physical if g["line_indices"]]
    elif enabled and not enclosing:
        groups = _gutter_groups(lines, policy, fields)
        if len(groups) > 1:
            method = "ocr_gutters"
    if len(groups) <= 1:
        # One fallback region is not proof that the image contains one card.
        groups = [{"line_indices": list(range(len(lines))), "boundary_source": "whole_image"}] if lines else []
        method = "single_region" if enabled else "disabled"
        unassigned, ambiguities = [], []
    groups = _reading_order(groups, lines)
    rows = []
    for number, group in enumerate(groups, 1):
        group["id"] = f"document_{number}"
        ids = group["line_indices"]
        group["row_indices"] = []
        gap = policy.get("document_row_gap_heights", 8.0) if len(groups) > 1 else 2.5
        local_rows = assemble_rows([lines[i] for i in ids], max_gap_heights=gap,
                                  wide_gap_predicate=lambda a, b: _label_only(a, fields) or _label_only(b, fields))
        for row in local_rows:
            row["line_indices"] = [ids[i] for i in row["line_indices"]]
            row["document_id"] = group["id"]
            group["row_indices"].append(len(rows))
            rows.append(row)
        points = np.concatenate([np.asarray(lines[i]["polygon"], float) for i in ids])
        group["text_bounds"] = [float(points[:, 0].min()), float(points[:, 1].min()),
                                float(points[:, 0].max()), float(points[:, 1].max())]
        group["full_text"] = "\n".join(row["vietnamese"] for row in local_rows)
        group["latin_full_text"] = "\n".join(row["latin"] for row in local_rows)
    for row in assemble_rows([lines[i] for i in unassigned]):
        row["line_indices"] = [unassigned[i] for i in row["line_indices"]]
        row["document_id"] = None
        rows.append(row)
    # Repeated owner labels without a defensible partition indicate ambiguity.
    owner_rows = sum(max(sum(f["kind"] == "person" for f in fields(row[key]))
                         for key in ("latin", "vietnamese")) for row in rows)
    unresolved = enabled and (owner_rows > len(groups) or bool(ambiguities))
    if unresolved:
        review.append("document_grouping_unresolved")
    if len(groups) > 1:
        review.append("multiple_documents_inferred")
    if unassigned:
        review.append("unassigned_document_text")
    assigned = [i for group in groups for i in group["line_indices"]] + unassigned
    if sorted(assigned) != list(range(len(lines))):
        raise ValueError("Document grouping lost or duplicated OCR lines")
    metadata = {"status": "empty" if not lines else ("unresolved" if unresolved else
                ("multiple_regions" if len(groups) > 1 else "single_region")),
                "method": method, "document_count": len(groups),
                "unassigned_line_indices": unassigned, "ambiguities": ambiguities,
                "review_reasons": review, "seconds": time.perf_counter() - start}
    return groups, rows, metadata
