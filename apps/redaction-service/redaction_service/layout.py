"""Group OCR fragments into physical text rows."""
import numpy as np

from .policy import date_spans, label_matches, written_date_hint


def line_geometry(poly):
    p = np.asarray(poly, dtype=float)
    center = p.mean(axis=0)
    height = (np.linalg.norm(p[3] - p[0]) + np.linalg.norm(p[2] - p[1])) / 2
    angle = np.arctan2(*(p[1] - p[0])[::-1])
    return center, max(height, 1), angle


def assemble_rows(lines, max_gap_heights=2.5, wide_gap_predicate=None):
    """Ghép mảnh gần nhau trên cùng baseline, không nối hai hàng chỉ vì gần."""
    groups = []
    order = sorted(range(len(lines)), key=lambda i: tuple(line_geometry(lines[i]["polygon"])[0][::-1]))
    for index in order:
        poly = np.asarray(lines[index]["polygon"], dtype=float)
        center, height, angle = line_geometry(poly)
        candidates = []
        for number, group in enumerate(groups):
            previous = np.asarray(lines[group[-1]]["polygon"], dtype=float)
            ref, ref_height, ref_angle = line_geometry(previous)
            direction = np.array([np.cos(ref_angle), np.sin(ref_angle)])
            normal = np.array([-direction[1], direction[0]])
            offset = abs(float((center - ref) @ normal))
            gap = max(float(poly[:, 0].min() - previous[:, 0].max()),
                      float(previous[:, 0].min() - poly[:, 0].max()), 0)
            if (offset <= 0.45 * min(height, ref_height) and
                    gap <= max_gap_heights * max(height, ref_height) and
                    abs(angle - ref_angle) < np.deg2rad(12) and
                    min(height, ref_height) / max(height, ref_height) > 0.5):
                if (gap > 2.5 * max(height, ref_height) and wide_gap_predicate is not None and
                        not wide_gap_predicate(lines[group[-1]], lines[index])):
                    continue
                candidates.append((offset + gap, number))
        if candidates:
            groups[min(candidates)[1]].append(index)
        else:
            groups.append([index])
    rows = []
    for group in groups:
        group.sort(key=lambda i: np.asarray(lines[i]["polygon"])[:, 0].mean())
        rows.append({"line_indices": group,
                     "latin": " ".join(lines[i]["latin"] for i in group),
                     "vietnamese": " ".join(lines[i]["vietnamese"] or lines[i]["latin"] for i in group)})
    return rows


def infer_address_blocks(lines, rows, decisions, policy):
    """Extend anchors by geometry, independent of OCR order and place names."""
    geometry = []
    for row in rows:
        points = np.concatenate([np.asarray(lines[i]["polygon"], dtype=float)
                                 for i in row["line_indices"]])
        items = [line_geometry(lines[i]["polygon"]) for i in row["line_indices"]]
        bounds = np.array([points[:, 0].min(), points[:, 1].min(),
                           points[:, 0].max(), points[:, 1].max()])
        geometry.append((bounds, np.median([g[1] for g in items]),
                         np.median([g[2] for g in items])))

    def boundary(index):
        row = rows[index]
        if decisions[index]["address"]:
            return False
        return any(":" in text or date_spans(text) or written_date_hint(text) or
                   label_matches(text, policy["public_number_labels"], policy["label_similarity"])
                   for text in (row["latin"], row["vietnamese"]))

    def mark(index, reason):
        if not decisions[index]["address"]:
            decisions[index].update(address=True,
                                    reasons=sorted(set(decisions[index]["reasons"]) | {reason}),
                                    review=sorted(set(decisions[index]["review"]) | {"inferred_" + reason}),
                                    address_inferred=True, inferred_address_reason=reason)

    seeds = [i for i, decision in enumerate(decisions) if decision["address"]]
    for anchor in seeds:
        bounds, height, angle = geometry[anchor]
        bounds = bounds.copy()
        center = (bounds[:2] + bounds[2:]) / 2
        normal = np.array([-np.sin(angle), np.cos(angle)])
        members = {anchor}
        same_line = []
        for index, (box, other_height, other_angle) in enumerate(geometry):
            if rows[index].get("document_id") != rows[anchor].get("document_id"):
                continue
            if index == anchor or box[0] < bounds[2] - 0.5 * height:
                continue
            other_center = (box[:2] + box[2:]) / 2
            offset = abs(float((other_center - center) @ normal))
            gap = max(0, box[0] - bounds[2])
            if (offset <= 0.5 * min(height, other_height)
                    and abs(angle - other_angle) < np.deg2rad(12)
                    and min(height, other_height) / max(height, other_height) > 0.5
                    and gap <= policy.get("address_same_line_max_gap_heights", 8) * height):
                same_line.append(index)
        for index in sorted(same_line, key=lambda i: geometry[i][0][0]):
            if boundary(index):
                break
            mark(index, "address_same_line_value")
            members.add(index)
            box = geometry[index][0]
            bounds = np.array([min(bounds[0], box[0]), min(bounds[1], box[1]),
                               max(bounds[2], box[2]), max(bounds[3], box[3])])

        for _ in range(policy["max_address_continuation_lines"]):
            candidates = []
            for index, (box, other_height, other_angle) in enumerate(geometry):
                if rows[index].get("document_id") != rows[anchor].get("document_id"):
                    continue
                if index in members:
                    continue
                h = max(height, other_height)
                center_delta = (box[1] + box[3] - bounds[1] - bounds[3]) / 2
                gap = box[1] - bounds[3]
                overlap = min(bounds[2], box[2]) - max(bounds[0], box[0])
                if (center_delta >= 0.5 * min(height, other_height)
                        and -0.5 * h <= gap <= 1.3 * h
                        and abs(box[0] - bounds[0]) <= 2 * h
                        and overlap > 0 and abs(angle - other_angle) < np.deg2rad(12)):
                    candidates.append((center_delta, index))
            if not candidates:
                break
            _, nearest = min(candidates)
            if boundary(nearest):
                break
            mark(nearest, "address_continuation")
            members.add(nearest)
            bounds, height, angle = geometry[nearest]
            bounds = bounds.copy()
    return decisions
