"""Classify identifiers and addresses using configurable rules."""
from difflib import SequenceMatcher
from datetime import date
import json
from pathlib import Path
import re
from functools import lru_cache

from .common import normalize, unaccent
from .text_regions import fold_offsets, original_range, intersects

DATE_PATTERN = re.compile(r"(?<!\d)(?:\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}|\d{1,2}[/]\d{4}|\d{2}[/]\d{2})(?!\d)")


WRITTEN_DATE_PATTERN = re.compile(
    r"(?<!\d)(?P<day>\d{1,2})\s*(?:THANG|MONTH)[^\d]{0,24}"
    r"(?P<month>\d{1,2})\s*(?:NAM|YEAR)[^\d]{0,24}(?P<year>\d{4})(?!\d)"
)


def date_spans(text):
    """Numeric and Vietnamese/bilingual written dates, including OCR joins."""
    folded, offsets = fold_offsets(text)
    spans = [match.span() for match in DATE_PATTERN.finditer(folded)]
    for match in WRITTEN_DATE_PATTERN.finditer(folded):
        try:
            date(int(match["year"]), int(match["month"]), int(match["day"]))
        except ValueError:
            continue
        spans.append(match.span())
    return sorted({original_range(text, offsets, start, end) for start, end in spans})


def without_dates(text):
    folded = list(text)
    for start, end in date_spans(text):
        folded[start:end] = " " * (end - start)
    return unaccent("".join(folded))


def written_date_hint(text):
    """Recognize date context even when OCR damaged the day/year digits."""
    folded = unaccent(text)
    return (re.search(r"(?<!\w)(?:NGAY|DAY)", folded) is not None and
            re.search(r"(?:THANG|MONTH|NAM|YEAR)", folded) is not None and
            any(c.isdigit() for c in text))


def load_policy(path):
    policy = json.loads(Path(path).read_text(encoding="utf-8"))
    if policy["unlabelled_min_digits"] < 1 or not 0 < policy["label_similarity"] <= 1:
        raise ValueError("Policy có ngưỡng không hợp lệ")
    return policy


def label_matches(text, labels, threshold):
    label, sep, _ = text.partition(":")
    if not sep:
        # Không có dấu ':' vẫn chấp nhận nhãn đứng đầu, theo ranh giới từ.
        words = re.sub(r"[^A-Z0-9]+", " ", unaccent(text)).strip()
        return any(words == unaccent(s) or words.startswith(unaccent(s) + " ")
                   for s in labels if len(normalize(s)) > 2)
    key = normalize(label)
    return any(SequenceMatcher(None, key, normalize(s)).ratio() >= threshold for s in labels)


def address_reason(text, policy):
    if label_matches(text, policy["address_labels"], policy["label_similarity"]):
        return "address_label"
    # Không tính chữ 'quan' trong nhãn 'Cơ quan' thành đơn vị quận.
    _, colon, value = text.partition(":")
    semantic_text = value if colon else text
    words = " " + re.sub(r"[^A-Z0-9]+", " ", unaccent(semantic_text)).strip() + " "
    abbreviations = policy.get("address_abbreviations", {})
    cues = {abbreviations.get(s, s) for s in policy["address_cues"] if " " + s + " " in words}
    # Viết tắt đơn vị hành chính, không dùng tên địa danh cụ thể.
    folded = unaccent(semantic_text)
    for short, full in abbreviations.items():
        if re.search(r"(?<!\w)" + re.escape(short) + r"\s*\.(?=\s*\w)", folded):
            cues.add(full)
    if written_date_hint(semantic_text):
        return None  # Dòng nơi/ngày cấp không phải địa chỉ cư trú.
    return "address_structure" if len(cues) >= policy["address_min_cues"] else None


CODE_TOKEN = re.compile(r"\w+(?:[-./]\w+)*", re.UNICODE)


@lru_cache(maxsize=64)
def _patterns(registry):
    patterns = []
    for kind, alias in registry:
        words = re.findall(r"[A-Z0-9]+", unaccent(alias))
        expression = r"(?<!\w)" + r"[\W_]*".join(map(re.escape, words)) + r"(?!\w)"
        patterns.append((kind, alias, re.compile(expression)))
    return patterns


def field_labels(text, policy):
    """Find each field independently, including repeated/embedded labels on a row."""
    groups = {"identifier": policy["identifier_labels"], "address": policy["address_labels"],
              "person": policy.get("person_labels", ["HO TEN", "HO VA TEN", "FULL NAME"]),
              "date": policy.get("date_labels", ["NGAY SINH", "DATE OF BIRTH", "DOB"]),
              "public": policy["public_number_labels"],
              "other": policy.get("other_field_labels", [])}
    registry = tuple((kind, alias) for kind, aliases in groups.items() for alias in aliases)
    folded, offsets = fold_offsets(text)
    candidates = []
    for kind, alias, pattern in _patterns(registry):
        for match in pattern.finditer(folded):
            suffix = re.match(r"\s*[:：.]", folded[match.end():])
            if len(normalize(alias)) <= 2 and suffix is None:
                continue
            end = match.end() + (suffix.end() if suffix else 0)
            start, end = original_range(text, offsets, match.start(), end)
            candidates.append({"kind": kind, "start": start, "end": end, "exact": True})
    # Fuzzy OCR labels are only considered immediately before a colon, not
    # against arbitrary text or a complete row that could include other fields.
    for colon in re.finditer(r"[:：]", folded):
        previous = max(folded.rfind(":", 0, colon.start()), folded.rfind(";", 0, colon.start())) + 1
        words = list(re.finditer(r"[A-Z]+", folded[previous:colon.start()]))[-6:]
        for word in words:
            begin = previous + word.start()
            label = folded[begin:colon.start()]
            if any(c.isdigit() for c in label):
                continue
            key = normalize(label)
            for kind, alias in registry:
                reference = normalize(alias)
                if min(len(key), len(reference)) < 4:
                    continue
                if SequenceMatcher(None, key, reference).ratio() >= policy["label_similarity"]:
                    start, end = original_range(text, offsets, begin, colon.end())
                    candidates.append({"kind": kind, "start": start, "end": end, "exact": key == reference})
    fields = []
    for candidate in sorted(candidates, key=lambda x: (x["start"], -(x["end"] - x["start"]), not x["exact"])):
        if fields and candidate["start"] < fields[-1]["end"]:
            continue
        if (fields and fields[-1]["kind"] == candidate["kind"] and
                not any(c.isalnum() for c in text[fields[-1]["end"]:candidate["start"]])):
            fields[-1]["end"] = candidate["end"]
        else:
            fields.append(dict(candidate))
    # Unknown colon-delimited metadata is still a boundary, never a reason to
    # grant an exemption to the entire row. The last label word bounds the value.
    for colon in re.finditer(r"[:：]", text):
        if any(field["start"] <= colon.start() < field["end"] for field in fields):
            continue
        match = re.search(r"[^\W\d_]+\s*$", text[:colon.start()], re.UNICODE)
        if match and not any(intersects((match.start(), colon.end()), (f["start"], f["end"])) for f in fields):
            fields.append({"kind": "other", "start": match.start(), "end": colon.end(), "exact": True})
    fields.sort(key=lambda x: x["start"])
    for index, field in enumerate(fields):
        end = fields[index + 1]["start"] if index + 1 < len(fields) else len(text)
        start = field["end"]
        while start < end and (text[start].isspace() or text[start] in ":："):
            start += 1
        while end > start and (text[end - 1].isspace() or text[end - 1] in ";|"):
            end -= 1
        field.update(value_start=start, value_end=end)
    return fields


def analyze_text(text, policy):
    fields, private, protected, review = field_labels(text, policy), [], [], []
    dates = date_spans(text)

    def add(target, start, end, kind, reason):
        if start < end and any(c.isalnum() for c in text[start:end]):
            target.append({"start": start, "end": end, "kind": kind, "reason": reason})

    for field in fields:
        start, end, kind = field["value_start"], field["value_end"], field["kind"]
        if kind == "identifier":
            tokens = list(CODE_TOKEN.finditer(text, start, end))
            if not tokens:
                review.append("identifier_value_missing")
                continue
            first, last = tokens[0].start(), tokens[0].end()
            for token in tokens[1:]:
                value = token.group()
                if (text[last:token.start()].strip() or
                        any(intersects(token.span(), span) for span in dates) or
                        (value.isalpha() and (not value.isupper() or len(value) > 4))):
                    break
                last = token.end()
            add(private, first, last, "identifier", "identifier_label")
        elif kind == "address":
            add(private, start, end, "address", "address_label")
        elif kind == "person":
            # Preserve name words, never grant numeric suffixes an exemption
            # just because OCR appended an unlabelled number to the name.
            for token in CODE_TOKEN.finditer(text, start, end):
                if not any(c.isdigit() for c in token.group()):
                    add(protected, *token.span(), kind, "explicit_preserved_field")
        elif kind == "date":
            for begin, finish in dates:
                if start <= begin and finish <= end:
                    add(private if policy["redact_dates"] else protected,
                        begin, finish, kind, "explicit_preserved_field")
        elif kind == "public":
            token = CODE_TOKEN.search(text, start, end)
            if token and sum(c.isdigit() for c in token.group()) < policy["unlabelled_min_digits"]:
                add(protected, token.start(), token.end(), "public", "public_field_value")
    if written_date_hint(text) and not WRITTEN_DATE_PATTERN.search(unaccent(text)):
        # An OCR-damaged written date is uncertain, not a new address/code.
        # Bound its preservation at the next detected field, just like a valid date.
        folded, offsets = fold_offsets(text)
        for match in re.finditer(r"(?<!\w)(?:NGAY|DAY)", folded):
            begin = offsets[match.start()]
            end = min((f["start"] for f in fields if f["start"] > begin), default=len(text))
            if written_date_hint(text[begin:end]):
                review.append("ambiguous_written_date")
                add(private if policy["redact_dates"] else protected, begin, end,
                    "date", "uncertain_written_date")
    for start, end in dates:
        # A date-looking document number is still private when explicitly
        # labelled as such; otherwise dates are protected independently.
        explicit_identifier = any(s["reason"] == "identifier_label" and
                                  intersects((start, end), (s["start"], s["end"])) for s in private)
        if not explicit_identifier:
            add(private if policy["redact_dates"] else protected, start, end, "date", "date_policy")
    address = any(field["kind"] == "address" for field in fields)
    if not address and address_reason(text, policy):
        # No explicit field labels: structural address clues apply to this text
        # block only. Do not extend through a named person/date/public field.
        ranges = [(0, len(text))] if not fields else [(f["value_start"], f["value_end"]) for f in fields if f["kind"] == "other"]
        for start, end in ranges:
            if address_reason(text[start:end], policy):
                add(private, start, end, "address", "address_structure")
                address = True
    # Street/house numbers can resemble dates (e.g. 12/2024). A bounded
    # address value takes precedence over an unlabelled date-shaped token.
    protected = [s for s in protected if s["reason"] != "date_policy" or not any(
        p["kind"] == "address" and intersects((s["start"], s["end"]), (p["start"], p["end"]))
        for p in private)]
    available = list(text)
    excluded = protected + private + [{"start": f["start"], "end": f["end"]} for f in fields]
    for span in excluded:
        available[span["start"]:span["end"]] = " " * (span["end"] - span["start"])
    available = "".join(available)
    numeric = list(re.finditer(r"(?<!\w)\d+(?:[ \t]+\d+)*(?!\w)", available))
    for match in numeric:
        count = sum(c.isdigit() for c in match.group())
        if count >= policy["unlabelled_min_digits"]:
            add(private, *match.span(), "identifier", "unlabelled_numeric_sequence")
        elif not available[:match.start()].strip() and not available[match.end():].strip():
            review.append("ambiguous_short_numeric_fragment")
            if policy["mask_unknown_numeric_fragments"]:
                add(private, *match.span(), "identifier", "conservative_numeric_fragment")
    for match in CODE_TOKEN.finditer(available):
        value = match.group()
        digits = sum(c.isdigit() for c in value)
        letters = any(c.isalpha() for c in value)
        if not letters or not digits:
            continue
        if len(value) >= policy["alphanumeric_min_length"] and digits >= policy["alphanumeric_min_digits"]:
            add(private, *match.span(), "identifier", "unlabelled_alphanumeric_code")
        elif digits >= policy.get("short_code_min_digits", 3):
            review.append("ambiguous_short_alphanumeric_code")
            if policy.get("mask_ambiguous_short_codes", True):
                add(private, *match.span(), "identifier", "conservative_short_code")
    return {"text": text, "fields": fields, "spans": private, "protected_spans": protected,
            "address": address, "identifiers": any(s["kind"] == "identifier" for s in private),
            "dates": any(s["kind"] == "date" for s in private), "review": sorted(set(review))}


def classify_row(texts, policy):
    analyses = [analyze_text(text, policy) for text in texts]
    return {"address": any(a["address"] for a in analyses),
            "identifiers": any(a["identifiers"] for a in analyses),
            "dates": any(a["dates"] for a in analyses),
            "reasons": sorted({span["reason"] for analysis in analyses for span in analysis["spans"]} |
                              {"address_label" for a in analyses if a["address"] and any(f["kind"] == "address" for f in a["fields"])}),
            "review": sorted({r for a in analyses for r in a["review"]}), "analyses": analyses}
