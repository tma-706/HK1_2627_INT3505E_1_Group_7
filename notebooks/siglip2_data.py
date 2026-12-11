"""Dataset V2 audit and text preparation shared by the SigLIP2 notebook."""

import hashlib
import itertools
import json
import re
import unicodedata
from pathlib import Path

import numpy as np
import pandas as pd
from PIL import Image, ImageOps


MODEL_ID = "google/siglip2-base-patch16-224"
MODEL_REVISION = "75de2d55ec2d0b4efc50b3e9ad70dba96a7b2fa2"
PREPROCESSING_VERSION = "vi-item-first-v1"
SPLITS = {"train", "validation", "test"}
NEAR_DUPLICATE_DISTANCE = 4

_CONTEXT_START = (
    r"sáng nay|chiều nay|tối qua|hôm qua|hôm nay|trưa nay|lúc|tầm|"
    r"khoảng|sau giờ|cuối giờ|gần|ở|tại|trong|trước|cạnh|bên|"
    r"sang nay|chieu nay|hom qua|hom nay|snay|hnay"
)
_REPORTER = r"(?:mình|tôi|tớ|em|m|minh|toi|mk|mik|tui|t)"
_REPORT_PREFIX = re.compile(
    rf"^(?:(?:{_CONTEXT_START})\b[^.!?;|]{{0,100}}?\s+)?"
    rf"(?:{_REPORTER}\s+)?"
    r"(?:đánh rơi|để quên|bỏ quên|nhặt được|nhặt thấy|tìm thấy|danh roi|de quen|nhat duoc)\s+",
    re.IGNORECASE,
)
_SHORT_REPORT_PREFIX = re.compile(
    rf"^(?:(?:{_CONTEXT_START})\b[^.!?;|]{{0,100}}?\s+)?"
    rf"{_REPORTER}\s+(?:mất|thấy|mat|thay)\s+",
    re.IGNORECASE,
)
_CONTEXT_CLAUSE = re.compile(
    rf"^(?:{_CONTEXT_START}|ai thấy|ai nhặt|ai biết|liên hệ|xin cảm ơn)\b",
    re.IGNORECASE,
)


def normalize_match_text(text: str) -> str:
    """Order description before reporting context without removing Vietnamese accents."""
    text = " ".join(unicodedata.normalize("NFC", text).split())
    clauses = re.split(r"(?<=[.!?;])\s+|\s+\|\s+", text)
    details = []
    context = []
    for clause in clauses:
        prefix = _REPORT_PREFIX.match(clause) or _SHORT_REPORT_PREFIX.match(clause)
        if prefix:
            details.append(clause[prefix.end():])
        elif _CONTEXT_CLAUSE.match(clause):
            context.append(clause)
        else:
            details.append(clause)
    return " ".join(details + context)


def _fold(text: str) -> str:
    """Accent-insensitive comparison for annotations while retaining source spelling."""
    folded = []
    for char in text:
        base = unicodedata.normalize("NFD", char.lower().replace("đ", "d"))[0]
        folded.append(base)
    return "".join(folded)


def _json_value(value):
    return json.loads(value) if isinstance(value, str) else value


def _detail_excerpt(text, facts, phrases, view, context=()):
    text = " ".join(unicodedata.normalize("NFC", text).split())
    folded = _fold(text)
    spans = []
    for fact in facts:
        phrase = phrases.get(fact, {}).get(view)
        if not phrase:
            return None
        pattern = rf"(?<!\w){re.escape(_fold(' '.join(phrase.split())))}(?!\w)"
        match = re.search(pattern, folded)
        if match is None:
            return None
        spans.append(match.span())
    if not spans:
        return None

    first = min(start for start, _ in spans)
    last = max(end for _, end in spans)
    # Retain the natural wording between the annotated facts, including abbreviations.
    excerpt = text[first:last]
    folded_excerpt = folded[first:last]
    context_spans = []
    for phrase in context:
        if phrase:
            pattern = rf"(?<!\w){re.escape(_fold(' '.join(phrase.split())))}(?!\w)"
            context_spans.extend(match.span() for match in re.finditer(pattern, folded_excerpt))
    if context_spans:
        masked = list(excerpt)
        for start, end in context_spans:
            overlaps_fact = any(
                start + first < fact_end and end + first > fact_start
                for fact_start, fact_end in spans
            )
            if overlaps_fact:
                return None
            masked[start:end] = " " * (end - start)
        excerpt = "".join(masked)
    return normalize_match_text(excerpt.strip(" ,.;:-"))


def build_training_views(train_items, train_images, train_noise):
    """Use annotated item details from V2 posts without binding synthetic GEO to photos."""
    rows = []
    approved_noise_indices = []
    noise_by_item = {key: group for key, group in train_noise.groupby("item_id", sort=False)}
    images_by_item = train_images.groupby("item_id", sort=False)["image_path"].unique()

    for item in train_items.itertuples(index=False):
        facts = _json_value(item.protected_facts)
        phrases = _json_value(item.fact_phrases)
        if not isinstance(phrases, dict):
            phrases = {entry["fact"]: entry for entry in phrases}
        context = [_json_value(item.location), _json_value(item.time)]
        views = [("object_text", item.object_text, normalize_match_text(item.object_text))]
        for role in ("lost", "found"):
            view = f"{role}_text"
            text = getattr(item, view)
            synthetic = [
                entry[f"{role}_expression"] for entry in context if entry["source"] == "synthetic"
            ]
            excerpt = _detail_excerpt(text, facts, phrases, view, synthetic)
            if excerpt:
                views.append((view, text, excerpt))

        for noise in noise_by_item[item.item_id].itertuples():
            if noise.role not in {"lost", "found"}:
                continue
            if noise.clean_text != getattr(item, f"{noise.role}_text"):
                continue
            synthetic = [
                entry[f"{role}_expression"]
                for entry in context if entry["source"] == "synthetic"
                for role in ("lost", "found")
            ]
            synthetic.extend(
                entry["surface"] for entry in _json_value(noise.normalizations)
                if entry["type"] in {"location", "time"}
            )
            excerpt = _detail_excerpt(noise.noisy_text, facts, phrases, noise.variant, synthetic)
            if excerpt:
                views.append((noise.variant, noise.noisy_text, excerpt))
                approved_noise_indices.append(noise.Index)

        for image_path in images_by_item[item.item_id]:
            rows.extend(
                (item.item_id, image_path, text, view, source_text)
                for view, source_text, text in views
            )

    result = pd.DataFrame(rows, columns=["item_id", "image_path", "text", "text_type", "source_text"])
    return result, train_noise.loc[approved_noise_indices].reset_index(drop=True)


def build_lost_found_pairs(train_items):
    """Mine same-category Found descriptions for distinctly labeled training items."""
    if not train_items["split"].eq("train").all():
        raise ValueError("Lost–Found training pairs must come from the train split.")

    rows = []
    for category, group in train_items.groupby("canonical_category", sort=True):
        candidates = list(group.sort_values("item_id").itertuples(index=False))
        facts = {
            item.item_id: {
                _fold(fact) for fact in _json_value(item.protected_facts)
                if _fold(fact) != _fold(category)
            }
            for item in candidates
        }
        found_texts = {
            item.item_id: _fold(normalize_match_text(item.found_core_text))
            for item in candidates
        }
        for item in candidates:
            item_facts = facts[item.item_id]
            negative = None
            best_overlap = 0
            for other in candidates:
                if (
                    item.item_id == other.item_id
                    or item.group_id == other.group_id
                    or item.parent_image_id == other.parent_image_id
                    or found_texts[item.item_id] == found_texts[other.item_id]
                ):
                    continue
                other_facts = facts[other.item_id]
                overlap = len(item_facts & other_facts)
                if overlap > best_overlap and item_facts != other_facts:
                    negative = other
                    best_overlap = overlap
            rows.append({
                "item_id": item.item_id,
                "lost_text": item.lost_core_text,
                "found_text": item.found_core_text,
                "negative_item_id": negative.item_id if negative is not None else "",
                "negative_found_text": negative.found_core_text if negative is not None else "",
            })
    return pd.DataFrame(rows)


def validate_splits(items, image_pairs, style_pairs, noise_pairs):
    expected = set(items[["item_id", "split"]].itertuples(index=False, name=None))
    for name, frame in {
        "items": items,
        "image_text_pairs": image_pairs,
        "style_pairs": style_pairs,
        "sentence_noise_pairs": noise_pairs,
    }.items():
        if set(frame["split"]) != SPLITS or frame["item_id"].isna().any():
            raise ValueError(f"{name}: expected item IDs and train/validation/test splits")
        if frame.groupby("item_id")["split"].nunique().gt(1).any():
            raise ValueError(f"{name}: item_id shared across splits")
        actual = set(frame[["item_id", "split"]].itertuples(index=False, name=None))
        if actual != expected:
            raise ValueError(f"{name}: item membership differs from items.parquet")
    if not items["item_id"].is_unique:
        raise ValueError("items.parquet: expected one metadata row per item_id")
    for column in ("group_id", "parent_image_id"):
        if items[column].isna().any() or items.groupby(column)["split"].nunique().gt(1).any():
            raise ValueError(f"items.parquet: missing or shared {column}")


def open_rgb(path):
    with Image.open(path) as source:
        return ImageOps.exif_transpose(source).convert("RGB")


def audit_image_splits(data_root: Path, images: pd.DataFrame):
    """Report exact duplicates and likely near duplicates in different splits."""
    paths = images[["image_path", "split"]].drop_duplicates()
    if paths["image_path"].isna().any():
        raise ValueError("Image path is missing")
    frequencies = np.arange(8)[:, None]
    dct = np.cos(np.pi * frequencies * (np.arange(32) + 0.5) / 32)
    fingerprints = {split: [] for split in sorted(SPLITS)}
    data_root = data_root.resolve()
    for image_path, split in paths.itertuples(index=False, name=None):
        path = (data_root / image_path).resolve()
        if not path.is_relative_to(data_root) or not path.is_file():
            raise ValueError(f"Missing or invalid dataset image: {image_path}")
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        image = open_rgb(path)
        pixels = hashlib.sha256(image.tobytes()).digest()
        thumbnail = np.asarray(image.convert("L").resize((32, 32), Image.Resampling.LANCZOS))
        coefficients = (dct @ thumbnail @ dct.T).ravel()[1:]
        bits = int.from_bytes(np.packbits(coefficients > np.median(coefficients)).tobytes())
        fingerprints[split].append((image_path, digest, (image.size, pixels), bits))

    findings = []
    for left_split, right_split in itertools.combinations(fingerprints, 2):
        for left, right in itertools.product(fingerprints[left_split], fingerprints[right_split]):
            distance = (left[3] ^ right[3]).bit_count()
            exact = left[1] == right[1] or left[2] == right[2]
            if exact or distance <= NEAR_DUPLICATE_DISTANCE:
                findings.append((left_split, left[0], right_split, right[0], "exact" if exact else "near", distance))
    columns = ["split_a", "image_a", "split_b", "image_b", "match_type", "phash_distance"]
    return pd.DataFrame(findings, columns=columns)
