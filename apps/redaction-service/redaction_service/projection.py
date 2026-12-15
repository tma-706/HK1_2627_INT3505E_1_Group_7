"""Project typed text spans to OCR words, retaining all alphabetic code fragments."""
import cv2
import numpy as np
from .text_regions import align_span, intersects, row_segments, word_regions


def project_row(row, lines, decision):
    targets = {index: {"private": [], "protected": [], "labels": [], "unmapped": []}
               for index in row["line_indices"]}
    for source, analysis in zip(("latin", "vietnamese"), decision["analyses"]):
        text, segments = row_segments(row, lines, source)
        if text != analysis["text"]:
            raise ValueError("Policy spans do not match the OCR text being rendered")
        spans = list(analysis["spans"])
        if decision.get("address_inferred"):
            spans.append({"start": 0, "end": len(text), "kind": "address",
                          "reason": decision["inferred_address_reason"]})
        collections = {"private": spans, "protected": analysis["protected_spans"],
                       "labels": [field for field in analysis["fields"]
                                  if field["kind"] in ("identifier", "address")]}
        for category, entries in collections.items():
            for span in entries:
                for segment in segments:
                    begin = max(span["start"], segment["start"]) - segment["start"]
                    end = min(span["end"], segment["end"]) - segment["start"]
                    if begin >= end or not any(c.isalnum() for c in segment["text"][begin:end]):
                        continue
                    index = segment["line"]
                    location, uncertain = align_span(segment["text"], lines[index]["latin"], begin, end)
                    if location is None:
                        if category == "private":
                            targets[index]["unmapped"].append({"source": source, "text": segment["text"][begin:end]})
                        continue
                    targets[index][category].append({"start": location[0], "end": location[1],
                        "kind": span["kind"], "reason": span.get("reason", "field_label"),
                        "source": source, "source_text": segment["text"][begin:end], "alignment_uncertain": uncertain})
    return targets


def positions(text, spans):
    return {i for span in spans for i in range(span["start"], span["end"]) if text[i].isalnum()}


def resolve_line(line, target):
    """Return polygons only when the private value is localized without a protected value."""
    text = line["latin"]
    private, protected = target["private"], target["protected"]
    words = word_regions(line)
    private_chars, protected_chars = positions(text, private), positions(text, protected)
    all_chars = {i for i, c in enumerate(text) if c.isalnum()}
    label_chars = positions(text, target["labels"])
    review, unresolved, regions = [], [], []
    if not private and not target["unmapped"]:
        return regions, words, review, unresolved
    if any(span.get("alignment_uncertain") for span in private):
        review.append("uncertain_span_alignment")

    def failure(reason):
        unresolved.append({"line": line.get("index"), "reason": reason,
                           "spans": private, "unmapped": target["unmapped"]})
        review.append("unresolved_sensitive_span")

    if private_chars & protected_chars:
        failure("conflicting_private_and_preserved_spans")
        return regions, words, review, unresolved
    whole_line_private = bool(private_chars) and all_chars.issubset(private_chars) and not protected_chars
    if whole_line_private:
        return [{"polygon": line["polygon"], "spans": private, "localization": "whole_private_detection"}], words, review, unresolved
    # OCR word boxes can underestimate the first/last address glyph. When the
    # entire detection is one address field, cover the detection (label too)
    # rather than trusting its narrower word boxes. Mixed name/date rows still
    # use the precise projection below and fail closed if localization is unclear.
    if (private_chars and not protected_chars and not target["unmapped"]
            and all_chars.issubset(private_chars | label_chars)
            and any(span["kind"] == "address" for span in private)):
        return [{"polygon": line["polygon"], "spans": private,
                 "localization": "whole_address_field"}], words, review, unresolved
    covered_chars = positions(text, words)
    if (target["unmapped"] or not words or not private_chars.issubset(covered_chars)
            or not protected_chars.issubset(covered_chars)):
        # It is safe to cover a whole code/address detection only when the
        # remaining text is its own label, never an adjacent name/date/field.
        if (private_chars and not protected_chars and not target["unmapped"]
                and all_chars.issubset(private_chars | label_chars)):
            review.append("sensitive_region_fallback")
            regions.append({"polygon": line["polygon"], "spans": private, "localization": "whole_sensitive_field"})
        else:
            failure("missing_or_incomplete_word_geometry")
        return regions, words, review, unresolved
    selected = [word for word in words if any(intersects((word["start"], word["end"]),
                          (span["start"], span["end"])) for span in private)]
    if any(any(intersects((word["start"], word["end"]), (span["start"], span["end"]))
               for span in protected) for word in selected):
        failure("one_word_box_contains_both_private_and_preserved_values")
        return regions, words, review, unresolved
    # Join consecutive private words, including alphabetic fragments and spaces,
    # so narrow gaps between OCR boxes cannot reveal pieces of the same value.
    groups, current = [], []
    for word in words:
        if word in selected:
            current.append(word)
        elif current:
            groups.append(current)
            current = []
    if current:
        groups.append(current)
    for group in groups:
        begin, end = group[0]["start"], group[-1]["end"]
        spans = [span for span in private if intersects((begin, end), (span["start"], span["end"]))]
        polygon = cv2.convexHull(np.concatenate([np.asarray(w["polygon"], dtype=np.float32) for w in group]))
        regions.append({"polygon": polygon.reshape(-1, 2).tolist(), "spans": spans,
                        "localization": "ocr_word_band", "word_ranges": [[w["start"], w["end"]] for w in group]})
    for span in private:
        source_digits = "".join(c for c in span["source_text"] if c.isdigit())
        target_digits = "".join(c for c in text[span["start"]:span["end"]] if c.isdigit())
        if source_digits != target_digits:
            review.append("digit_models_disagree")
    return regions, words, sorted(set(review)), unresolved
