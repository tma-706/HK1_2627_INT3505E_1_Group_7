"""Shadow benchmark: classify saved OCR with GLiNER, without changing production outputs."""
import argparse
import hashlib
import importlib.metadata
import json
from pathlib import Path
import re
import statistics
import sys
import time

import numpy as np
from PIL import Image, ImageDraw

from redaction_service.common import RamWatcher, load_image, write_json
from redaction_service.masking import draw_region
from redaction_service.paths import ROOT
from redaction_service.semantic import load_classifier, make_context, predict, selected_lines


def evaluate(payload, annotation, text, segments, entities, selected, redact_labels):
    """Human annotations are read after inference and only used to score outputs."""
    spans = {segment["line"]: segment for segment in segments}
    sensitive_entities = [entity for entity in entities if entity["label"] in redact_labels]
    results = []
    documents = annotation["documents"]
    targets = [(index, kind, field) for index, document in enumerate(documents)
               for kind, field in document.items() if isinstance(field, dict) and "lines" in field]
    targets.extend((None, "additional_identifier", field) for field in annotation.get("additional_identifiers", []))
    for document, kind, field in targets:
        target_chars = set()
        for index in field["lines"]:
            segment = spans[index]
            value = segment["text"]
            start = value.find(":") + 1 if ":" in value else 0
            if kind == "identifier":
                position = value.find(field["expected"])
                if position >= 0:
                    start = position
                    value = value[:position + len(field["expected"])]
            elif kind == "birth_date":
                match = re.search(r"\d{1,2}/\d{1,2}/\d{4}", value)
                if match:
                    start = match.start()
                    value = value[:match.end()]
            target_chars.update(segment["start"] + pos for pos in range(start, len(value)) if value[pos].isalnum())
        covered = {pos for entity in sensitive_entities for pos in range(entity["start"], entity["end"])}
        projection = set(field["lines"]) & selected
        results.append({"document": document, "kind": kind, "reference_lines": field["lines"],
                        "raw_span_character_coverage": len(target_chars & covered) / max(len(target_chars), 1),
                        "all_reference_lines_projected": set(field["lines"]).issubset(selected),
                        "any_reference_line_projected": bool(projection)})
    return results


def preview(payload, source_dir, selected, destination):
    source = source_dir / Path(payload["source_file"]).name
    coordinates = payload["coordinate_space"]
    image = load_image(source, max(coordinates["width"], coordinates["height"]))
    if coordinates["rotation_ccw"] == 90:
        image = image.transpose(Image.Transpose.ROTATE_90)
    if image.size != (coordinates["width"], coordinates["height"]):
        raise ValueError("Source image no longer matches the saved OCR coordinate space")
    mask = Image.new("L", image.size, 0)
    draw = ImageDraw.Draw(mask)
    for index in selected:
        draw_region(draw, payload["lines"][index]["polygon"])
    # This is a text classifier: retain the separately detected barcode/QR mask.
    for action in payload["redactions"]:
        if action.get("reason") == "machine_readable_code":
            draw_region(draw, action["polygon"], 0.2)
    array = np.array(image)
    array[np.asarray(mask) > 0] = 0
    Image.fromarray(array).save(destination)


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ocr", type=Path, default=ROOT / "outputs/redaction/manual/private/ocr")
    parser.add_argument("--images", type=Path, default=ROOT / "data/input/manual")
    parser.add_argument("--model-dir", type=Path, default=ROOT / "models/gliner_multi_v2_1")
    parser.add_argument("--config", type=Path, default=ROOT / "configs/ner_experiment.json")
    parser.add_argument("--review", type=Path, default=ROOT / "outputs/verification/ocr_review/private/ground_truth.json")
    parser.add_argument("--out", type=Path, default=ROOT / "outputs/experiments/gliner_multi_v2_1")
    parser.add_argument("--threads", type=int, default=8)
    parser.add_argument("--ram-limit", type=float, default=6)
    args = parser.parse_args()
    config = json.loads(args.config.read_text(encoding="utf-8"))
    watcher = RamWatcher(args.ram_limit)
    watcher.start()
    for folder in ("private/entities", "preview"):
        (args.out / folder).mkdir(parents=True, exist_ok=True)
    start = time.perf_counter()
    model = load_classifier(args.model_dir, args.threads)
    load_seconds = time.perf_counter() - start
    print(f"Loaded GLiNER on CPU in {load_seconds:.2f}s", flush=True)
    sanity, _ = predict(model, "John Smith lives at 12 Main Street, London. His student ID is AB1234567.", config)
    write_json(args.out / "private/sanity.json", {"entities": sanity, "note": "Runtime smoke check, not a Vietnamese accuracy benchmark"})
    # Ground truth is deliberately not consulted until all model inference finishes.
    items = []
    for path in sorted(args.ocr.glob("*.json")):
        source_bytes = path.read_bytes()
        payload = json.loads(source_bytes)
        text, segments = make_context(payload)
        if text != payload["full_text"]:
            raise ValueError("Reading-order reconstruction differs from saved full_text")
        start = time.perf_counter()
        entities, windows = predict(model, text, config)
        seconds = time.perf_counter() - start
        selected = selected_lines(entities, segments, set(config["redact_labels"]))
        result = {"source_file": payload["source_file"], "source_ocr_sha256": hashlib.sha256(source_bytes).hexdigest(),
                  "context": text, "segments": segments, "entities": entities, "windows": windows,
                  "selected_lines": sorted(selected), "seconds": seconds, "config": config,
                  "mode": "model-only text classification; baseline barcode/QR masks retained; preview is not approved for publication"}
        write_json(args.out / "private/entities" / path.name, result)
        preview(payload, args.images, selected, args.out / "preview" / f"{path.stem}.png")
        items.append((path, payload, result))
        print(f"{path.name}: {seconds:.2f}s, {len(windows)} windows, {len(entities)} entities, {len(selected)} candidate mask lines", flush=True)
    truth = json.loads(args.review.read_text(encoding="utf-8")) if args.review.exists() else {"images": {}}
    evaluations = []
    for path, payload, result in items:
        annotation = truth["images"].get(payload["source_file"])
        if annotation:
            evaluations.append({"image": payload["source_file"], "fields": evaluate(
                payload, annotation, result["context"], result["segments"], result["entities"],
                set(result["selected_lines"]), set(config["redact_labels"]))})
        assert hashlib.sha256(path.read_bytes()).hexdigest() == result["source_ocr_sha256"]
    summary = {"model": config["model_repo"], "revision": config["model_revision"], "config": config,
               "load_seconds": load_seconds, "median_ner_seconds": statistics.median(r[2]["seconds"] for r in items),
               "max_ner_seconds": max(r[2]["seconds"] for r in items), "peak_ram_gb": watcher.peak_gb,
               "images": len(items), "evaluations": evaluations,
               "versions": {name: importlib.metadata.version(name) for name in ("gliner", "torch", "transformers", "huggingface_hub")},
               "notes": ["NER timing excludes OCR, model load and preview rendering", "Threshold fixed at 0.5; no per-image tuning", "Original OCR and public outputs unchanged", "Projection to complete OCR polygons may mask more than the predicted character span"]}
    write_json(args.out / "private/summary.json", summary)
    print(f"NER median {summary['median_ner_seconds']:.2f}s; peak RSS {watcher.peak_gb:.2f} GB", flush=True)


if __name__ == "__main__":
    main()
