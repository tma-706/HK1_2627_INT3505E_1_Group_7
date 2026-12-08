"""Experimental NER on saved OCR; never imported by the default redaction CLI."""
import os
from pathlib import Path
import sys

from .paths import ROOT


def make_context(payload):
    """Build the existing reading order with exact character-to-OCR mappings."""
    chunks, segments, offset = [], [], 0
    for row_index, row in enumerate(payload["rows"]):
        for number, line_index in enumerate(row["line_indices"]):
            if number:
                chunks.append(" ")
                offset += 1
            line = payload["lines"][line_index]
            text = line["vietnamese"] or line["latin"]
            segments.append({"line": line_index, "row": row_index, "start": offset,
                             "end": offset + len(text), "text": text})
            chunks.append(text)
            offset += len(text)
        chunks.append("\n")
        offset += 1
    return "".join(chunks).rstrip("\n"), segments


def make_windows(text, words, fits, max_words=160, overlap=24):
    """No silent tokenizer truncation; overlapping windows preserve boundary spans."""
    if max_words <= overlap or overlap < 0:
        raise ValueError("max_words must exceed nonnegative overlap")
    windows, start = [], 0
    while start < len(words):
        end = min(start + max_words, len(words))
        while end > start and not fits([item[0] for item in words[start:end]]):
            end -= 1
        if end <= start:
            raise ValueError("A single word plus label prompt exceeds the tokenizer budget")
        first, last = words[start][1], words[end - 1][2]
        windows.append({"start": first, "end": last, "text": text[first:last]})
        if end == len(words):
            break
        start = max(start + 1, end - overlap)
    return windows


def merge_entities(text, predictions):
    """Keep model offsets unchanged; reject invented/misaligned spans."""
    merged = {}
    for entity in predictions:
        start, end = int(entity["start"]), int(entity["end"])
        if not 0 <= start < end <= len(text) or text[start:end] != entity["text"]:
            raise ValueError("NER entity does not match the original OCR character span")
        key = (start, end, entity["label"])
        if key not in merged or entity["score"] > merged[key]["score"]:
            merged[key] = entity
    return sorted(merged.values(), key=lambda e: (e["start"], e["end"], e["label"]))


def selected_lines(entities, segments, labels):
    selected = set()
    for entity in entities:
        if entity["label"] in labels:
            selected.update(segment["line"] for segment in segments
                            if entity["start"] < segment["end"] and entity["end"] > segment["start"])
    return selected


def load_classifier(model_dir, threads):
    overlay = ROOT / ".deps" / "ner"
    if not (overlay / "gliner").is_dir():
        raise RuntimeError("Missing optional .deps/ner runtime; see requirements/ner.txt")
    sys.path.insert(0, str(overlay))
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    os.environ.setdefault("HF_HOME", str(ROOT / "models/hf_home"))
    os.environ["TOKENIZERS_PARALLELISM"] = "false"
    import torch
    from gliner import GLiNER
    torch.set_num_threads(threads)
    torch.set_num_interop_threads(1)
    model = GLiNER.from_pretrained(str(Path(model_dir).resolve()), map_location="cpu",
                                  local_files_only=True, strict=True, low_cpu_mem_usage=True)
    model.eval()
    return model


def predict(model, text, config):
    words = list(model.data_processor.words_splitter(text))
    tokenizer = model.data_processor.transformer_tokenizer

    def fits(tokens):
        prepared, _ = model.data_processor.prepare_inputs([tokens], config["labels"])
        encoded = tokenizer(prepared, is_split_into_words=True, add_special_tokens=True, truncation=False)
        return len(encoded["input_ids"][0]) <= config["max_subtokens_per_window"]

    windows = make_windows(text, words, fits, config["max_words_per_window"], config["overlap_words"])
    predictions = []
    for window in windows:
        entities = model.predict_entities(window["text"], config["labels"], threshold=config["threshold"])
        for entity in entities:
            predictions.append({**entity, "start": entity["start"] + window["start"],
                                "end": entity["end"] + window["start"], "score": float(entity["score"])})
    return merge_entities(text, predictions), windows
