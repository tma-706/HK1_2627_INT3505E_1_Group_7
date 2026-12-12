"""Visible contact chips and contactless marks, independent of card category.

Geometry/colour heuristics; this cannot locate an antenna hidden under plastic.
No OCR values or fixed coordinates from individual cards are used.
"""
from itertools import combinations
import cv2
import numpy as np


def _unique(polygons):
    result = []
    for polygon in sorted(polygons, key=lambda p: cv2.contourArea(np.asarray(p, np.float32))):
        candidate = cv2.convexHull(np.asarray(polygon, np.float32))
        area = cv2.contourArea(candidate)
        if area <= 0:
            continue
        if any(cv2.intersectConvexConvex(candidate, cv2.convexHull(np.asarray(p, np.float32)))[0]
               / min(area, cv2.contourArea(np.asarray(p, np.float32))) > .55 for p in result):
            continue
        result.append(polygon)
    return result


def _sample(image):
    rgb = np.asarray(image.convert("RGB"))
    factor = min(1.0, 1000 / max(image.size))
    if factor < 1:
        rgb = cv2.resize(rgb, None, fx=factor, fy=factor, interpolation=cv2.INTER_AREA)
    return rgb, np.array([rgb.shape[1] / image.width, rgb.shape[0] / image.height])


def _warp(rgb, box):
    # Consistent clockwise ordering, regardless of camera/card rotation.
    points = np.asarray(box, np.float32)
    center = points.mean(axis=0)
    points = points[np.argsort(np.arctan2(points[:, 1] - center[1], points[:, 0] - center[0]))]
    points = np.roll(points, -np.argmin(points.sum(axis=1)), axis=0)
    matrix = cv2.getPerspectiveTransform(points, np.float32([[0, 0], [127, 0], [127, 95], [0, 95]]))
    return cv2.warpPerspective(rgb, matrix, (128, 96))


def _contact_layout(patch):
    hsv = cv2.cvtColor(patch, cv2.COLOR_RGB2HSV)
    gold = (hsv[:, :, 0] >= 8) & (hsv[:, :, 0] <= 45) & (hsv[:, :, 1] >= 15) & (hsv[:, :, 1] <= 170)
    silver = hsv[:, :, 1] < 70
    metal = (gold | silver) & (hsv[:, :, 2] > 55) & (hsv[:, :, 2] < 240)
    if metal[7:-7, 7:-7].mean() < .5:
        return False
    gray = cv2.cvtColor(patch, cv2.COLOR_RGB2GRAY)
    if gray.std() < 12:
        return False
    lines = cv2.HoughLinesP(cv2.Canny(gray, 35, 95), 1, np.pi / 180, 14,
                            minLineLength=28, maxLineGap=6)
    horizontal, vertical = [], []
    for x1, y1, x2, y2 in [] if lines is None else lines[:, 0]:
        dx, dy = abs(int(x2) - int(x1)), abs(int(y2) - int(y1))
        if dx > 3 * dy and dx >= 40 and 8 < (y1 + y2) / 2 < 87:
            horizontal.append((y1 + y2) / 2)
        if dy > 3 * dx and dy >= 28 and 8 < (x1 + x2) / 2 < 119:
            vertical.append((x1 + x2) / 2)
    # Internal separators in both axes distinguish contacts from a plain gold logo.
    def distinct(values):
        kept = []
        for value in sorted(values):
            if not kept or value - kept[-1] >= 8:
                kept.append(value)
        return len(kept)
    h, v = distinct(horizontal), distinct(vertical)
    return 1 <= h <= 4 and 1 <= v <= 4 and (h >= 2 or v >= 2)


def contact_chips(image):
    rgb, scale = _sample(image)
    height, width = rgb.shape[:2]
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    gold = cv2.inRange(hsv, (8, 25, 40), (45, 255, 255))
    gold = cv2.morphologyEx(gold, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    edges = cv2.morphologyEx(cv2.Canny(gray, 40, 110), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    polygons = []
    for binary in (gold, edges):
        contours, _ = cv2.findContours(binary, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        for contour in contours:
            area = cv2.contourArea(contour)
            if not 90 <= area <= width * height * .075:
                continue
            rect = cv2.minAreaRect(contour)
            a, b = rect[1]
            if min(a, b) < 18 or max(a, b) > min(width, height) * .38:
                continue
            if max(a, b) / min(a, b) > 2.4 or area / (a * b) < .55:
                continue
            box = cv2.boxPoints(rect)
            if _contact_layout(_warp(rgb, box)):
                polygons.append((box / scale).tolist())
    return _unique(polygons)


def _arc_parts(binary):
    count, labels, stats, _ = cv2.connectedComponentsWithStats(binary, 8)
    parts = []
    for label in range(1, count):
        x, y, width, height, area = stats[label]
        if not 9 <= height <= 160 or not .10 <= width / height <= .7:
            continue
        if not .10 <= area / (width * height) <= .75:
            continue
        region = labels[y:y + height, x:x + width] == label
        means = np.array([np.flatnonzero(row).mean() if row.any() else np.nan for row in region])
        top = means[max(0, height // 12):max(1, height // 4)]
        middle = means[height * 2 // 5:height * 3 // 5]
        bottom = means[height * 3 // 4:height - max(1, height // 12)]
        if any(np.isnan(section).all() for section in (top, middle, bottom)):
            continue
        ends = (np.nanmean(top) + np.nanmean(bottom)) / 2
        if np.nanmean(middle) - ends < max(1.2, width * .12):
            continue
        if abs(np.nanmean(top) - np.nanmean(bottom)) > max(3, width * .8):
            continue
        parts.append((int(x), int(y), int(width), int(height)))
    return sorted(parts)


def _wave_groups(binary):
    parts = _arc_parts(binary)
    groups = []
    for index, a in enumerate(parts):
        ax, ay, aw, ah = a
        cy = ay + ah / 2
        neighbors = [p for p in parts[index + 1:] if
                     2 <= p[0] + p[2] / 2 - (ax + aw / 2) <= 120 and
                     abs(p[1] + p[3] / 2 - cy) <= max(ah, p[3]) * .18][:16]
        for b, c in combinations(neighbors, 2):
            trio = sorted((a, b, c), key=lambda p: p[0] + p[2] / 2)
            hs = [p[3] for p in trio]
            if not hs[0] + 2 <= hs[1] <= hs[2] - 2 or hs[2] / hs[0] < 1.35:
                continue
            centers = [p[1] + p[3] / 2 for p in trio]
            if max(centers) - min(centers) > hs[2] * .16:
                continue
            xs = [p[0] + p[2] / 2 for p in trio]
            gaps = np.diff(xs)
            if gaps.min() < 2 or gaps.max() > hs[2] * .5 or gaps.max() / gaps.min() > 3:
                continue
            x1, y1 = min(p[0] for p in trio), min(p[1] for p in trio)
            x2, y2 = max(p[0] + p[2] for p in trio), max(p[1] + p[3] for p in trio)
            groups.append([[x1 - 2, y1 - 2], [x2 + 2, y1 - 2], [x2 + 2, y2 + 2], [x1 - 2, y2 + 2]])
    return groups


def contactless_marks(image):
    rgb, scale = _sample(image)
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    height, width = gray.shape
    polygons = []
    # Contactless symbols may be light/dark and the card may be turned sideways.
    for angle in (-20, 0, 20, 70, 90, 110, 160, 180, 200, 250, 270, 290):
        matrix = cv2.getRotationMatrix2D((width / 2, height / 2), angle, 1)
        cosine, sine = abs(matrix[0, 0]), abs(matrix[0, 1])
        out_w, out_h = int(width * cosine + height * sine), int(height * cosine + width * sine)
        matrix[:, 2] += [(out_w - width) / 2, (out_h - height) / 2]
        rotated = cv2.warpAffine(gray, matrix, (out_w, out_h), borderValue=127)
        inverse = cv2.invertAffineTransform(matrix)
        for mode in (cv2.THRESH_BINARY, cv2.THRESH_BINARY_INV):
            binary = cv2.adaptiveThreshold(rotated, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, mode, 31, 7)
            for group in _wave_groups(binary):
                points = cv2.transform(np.float32([group]), inverse)[0] / scale
                points[:, 0] = np.clip(points[:, 0], 0, image.width - 1)
                points[:, 1] = np.clip(points[:, 1], 0, image.height - 1)
                polygons.append(points.tolist())
    # Three-of-four arc candidates overlap: union them so the outer arc is masked too.
    merged = []
    for polygon in polygons:
        candidate = cv2.convexHull(np.asarray(polygon, np.float32))
        remaining = []
        for previous in merged:
            overlap, _ = cv2.intersectConvexConvex(candidate, previous)
            minimum = min(cv2.contourArea(candidate), cv2.contourArea(previous))
            if minimum > 0 and overlap / minimum > .45:
                candidate = cv2.convexHull(np.concatenate((candidate, previous)))
            else:
                remaining.append(previous)
        merged = remaining + [candidate]
    return [polygon.reshape(-1, 2).tolist() for polygon in merged]
