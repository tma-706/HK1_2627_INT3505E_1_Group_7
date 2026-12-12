"""Raster masks, numeric word regions, and machine-readable code detection."""
import re

import cv2
import numpy as np
from PIL import Image, ImageDraw

from .policy import classify_row
from .layout import infer_address_blocks
from .projection import project_row, resolve_line
from .text_regions import intersects

def draw_region(draw, polygon, padding_ratio=0.12):
    points = np.asarray(polygon, dtype=float)
    corners = [tuple(map(int, np.round(p))) for p in points]
    edges = np.linalg.norm(points - np.roll(points, 1, axis=0), axis=1)
    pad = max(3, round(float(edges.min()) * padding_ratio))
    draw.polygon(corners, fill=255)
    draw.line(corners + corners[:1], fill=255, width=2 * pad, joint="curve")


def apply_policy(image, result, lines, rows, policy):
    core = Image.new("L", image.size, 0)
    padded = Image.new("L", image.size, 0)
    keep = Image.new("L", image.size, 0)
    semantic_keep = Image.new("L", image.size, 0)
    actions, review, planned = [], [], []
    recognized = {np.asarray(p, dtype=np.float32).tobytes() for p in result["rec_polys"]}
    for poly in result["dt_polys"]:
        if np.asarray(poly, dtype=np.float32).tobytes() not in recognized:
            planned.append({"reason": "unrecognized_detection", "polygon": np.asarray(poly).tolist()})
            review.append("unrecognized_detection")
    decisions = [classify_row([row["latin"], row["vietnamese"]], policy) for row in rows]
    decisions = infer_address_blocks(lines, rows, decisions, policy)
    for row_id, row in enumerate(rows):
        decision = decisions[row_id]
        row["decision"] = decision
        review.extend(decision["review"])
        targets = project_row(row, lines, decision)
        decision["unresolved_spans"] = []
        for index in row["line_indices"]:
            line = lines[index]
            target = targets[index]
            regions, words, notes, unresolved = resolve_line(line, target)
            review.extend(notes)
            decision["unresolved_spans"].extend(unresolved)
            selected_ranges = [pair for region in regions for pair in region.get("word_ranges", [])]
            whole_detection = any(region["localization"].startswith("whole_") for region in regions)
            if not regions:
                ImageDraw.Draw(keep).polygon([tuple(p) for p in line["polygon"]], fill=255)
            for word in words:
                if not whole_detection and [word["start"], word["end"]] not in selected_ranges:
                    ImageDraw.Draw(keep).polygon([tuple(p) for p in word["polygon"]], fill=255)
                if any(intersects((word["start"], word["end"]), (s["start"], s["end"]))
                       for s in target["protected"]):
                    ImageDraw.Draw(semantic_keep).polygon([tuple(p) for p in word["polygon"]], fill=255)
            if target["protected"] and not words and not target["private"]:
                ImageDraw.Draw(semantic_keep).polygon([tuple(p) for p in line["polygon"]], fill=255)
            for region in regions:
                planned.append({"row": row_id, "line": index,
                                "reasons": sorted({s["reason"] for s in region["spans"]}), **region})
    preserved = np.asarray(semantic_keep) > 0
    for action in planned:
        region = Image.new("L", image.size, 0)
        ImageDraw.Draw(region).polygon([tuple(p) for p in action["polygon"]], fill=255)
        if np.any((np.asarray(region) > 0) & preserved):
            review.append("unresolved_sensitive_span")
            if "row" in action:
                rows[action["row"]]["decision"]["unresolved_spans"].append(
                    {"line": action["line"], "reason": "private_geometry_overlaps_preserved_value"})
            continue
        ImageDraw.Draw(core).polygon([tuple(p) for p in action["polygon"]], fill=255)
        draw_region(ImageDraw.Draw(padded), action["polygon"])
        actions.append(action)
    mask_array = (np.asarray(core) > 0) | ((np.asarray(padded) > 0) & (np.asarray(keep) == 0))
    array = np.array(image)
    array[mask_array] = 0
    mask = Image.fromarray(mask_array.astype(np.uint8) * 255)
    return Image.fromarray(array), mask, actions, sorted(set(review))


def machine_codes(image):
    """Mã vạch có thể chứa chính mã SV; che vùng mã, không cần gửi đi giải mã."""
    bgr, found = np.asarray(image)[:, :, ::-1].copy(), []
    qr = cv2.QRCodeDetector()
    # A second bounded scale helps small QR modules without decoding payloads.
    # Multi detection can still find fewer than all codes at any single scale.
    scale = min(2.0, 3200 / max(image.size))
    for factor in (1.0, scale) if scale > 1.0 else (1.0,):
        sample = bgr if factor == 1 else cv2.resize(bgr, None, fx=factor, fy=factor)
        sx, sy = sample.shape[1] / image.width, sample.shape[0] / image.height
        for detect in (qr.detectMulti, qr.detect):
            ok, points = detect(sample)
            if ok and points is not None:
                found.extend((np.asarray(points).reshape(-1, 4, 2) / [sx, sy]).tolist())
    detectors = []
    if hasattr(cv2, "barcode_BarcodeDetector"):
        detectors.append(cv2.barcode_BarcodeDetector())
    for detector in detectors:
        ok, points = detector.detect(bgr)
        if ok and points is not None:
            found.extend(np.asarray(points).reshape(-1, 4, 2).tolist())
    # Dò vạch nhỏ bằng gradient + morphology rồi xác nhận nhiều chuyển
    # đen/trắng; không dùng tọa độ cố định hay giá trị mã của một thẻ.
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=-1)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=-1)
    gradient = cv2.blur(cv2.convertScaleAbs(gx - gy), (9, 9))
    _, binary = cv2.threshold(gradient, 225, 255, cv2.THRESH_BINARY)
    connected = cv2.morphologyEx(binary, cv2.MORPH_CLOSE,
                                 cv2.getStructuringElement(cv2.MORPH_RECT, (21, 7)))
    connected = cv2.erode(connected, None, iterations=4)
    connected = cv2.dilate(connected, None, iterations=4)
    contours, _ = cv2.findContours(connected, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for contour in contours:
        x, y, width, height = cv2.boundingRect(contour)
        if width < 70 or height < 25 or not 1.5 <= width / height <= 8:
            continue
        region = gray[y + height // 4:y + 3 * height // 4, x:x + width]
        profile = region.mean(axis=0).astype(np.uint8)
        _, bands = cv2.threshold(profile, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        transitions = np.count_nonzero(np.diff(bands.ravel().astype(int)))
        vertical = np.abs(gx[y:y + height, x:x + width]).mean()
        horizontal = np.abs(gy[y:y + height, x:x + width]).mean()
        if (transitions >= 16 and profile.std() >= 25 and
                vertical > 1.8 * horizontal and 0.15 < (bands > 0).mean() < 0.85):
            found.append([[x, y], [x + width, y], [x + width, y + height], [x, y + height]])
    unique = []
    for polygon in found:
        candidate = cv2.convexHull(np.asarray(polygon, dtype=np.float32))
        area = cv2.contourArea(candidate)
        if area <= 0:
            continue
        duplicate = False
        for previous in unique:
            other = cv2.convexHull(np.asarray(previous, dtype=np.float32))
            overlap, _ = cv2.intersectConvexConvex(candidate, other)
            if overlap / min(area, cv2.contourArea(other)) > 0.8:
                duplicate = True
                break
        if not duplicate:
            unique.append(polygon)
    return unique
