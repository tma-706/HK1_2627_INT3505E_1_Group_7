"""Rank eligible Found posts with a local SigLIP 2 checkpoint and a LoRA adapter."""

import argparse
import json
import math
import os
import sys
from pathlib import Path

os.environ["USE_TORCH"] = "1"
os.environ["USE_TF"] = "0"

import torch
from peft import PeftModel
from torch.nn import functional as F
from transformers import AutoModel, AutoProcessor

from siglip2_data import MODEL_ID, MODEL_REVISION, PREPROCESSING_VERSION, normalize_match_text


MAX_LENGTH = 64


def resolve_device(name):
    available = {"cpu"}
    if torch.cuda.is_available():
        available.add("cuda")
    if hasattr(torch, "xpu") and torch.xpu.is_available():
        available.add("xpu")
    if name == "auto":
        name = next(device for device in ("cuda", "xpu", "cpu") if device in available)
    if name not in available:
        raise ValueError(f"Device {name!r} unavailable. Available: {', '.join(sorted(available))}.")
    return torch.device(name)


def read_request(payload):
    if not isinstance(payload, dict):
        raise ValueError("Expected a JSON object containing query and candidates.")
    query = payload.get("query")
    if not isinstance(query, dict) or not isinstance(query.get("description"), str):
        raise ValueError("query.description must be a string.")
    if not normalize_match_text(query["description"]):
        raise ValueError("query.description must contain text.")

    candidates = payload.get("candidates")
    if not isinstance(candidates, list):
        raise ValueError("candidates must be a list.")
    post_ids = set()
    for candidate in candidates:
        if not isinstance(candidate, dict):
            raise ValueError("Each candidate must be a JSON object.")
        post_id = candidate.get("postId")
        description = candidate.get("description")
        if not isinstance(post_id, str) or not post_id.strip() or post_id in post_ids:
            raise ValueError("Each candidate must have a unique nonempty postId.")
        if not isinstance(description, str) or not normalize_match_text(description):
            raise ValueError(f"Candidate {post_id!r} must have a nonempty description.")
        post_ids.add(post_id)
    return query["description"], candidates


class Siglip2Matcher:
    def __init__(self, model_path, adapter_path, *, device="auto", batch_size=32):
        if batch_size < 1:
            raise ValueError("Batch size must be positive.")
        self.device = resolve_device(device)
        self.batch_size = batch_size
        model_path, adapter_path = Path(model_path), Path(adapter_path)
        if not model_path.is_dir():
            raise FileNotFoundError(f"Base checkpoint directory not found: {model_path}")
        for filename in ("adapter_config.json", "adapter_model.safetensors", "lora_manifest.json"):
            if not (adapter_path / filename).is_file():
                raise FileNotFoundError(f"Expected {filename} in adapter directory: {adapter_path}")
        manifest = json.loads((adapter_path / "lora_manifest.json").read_text(encoding="utf-8"))
        if (manifest.get("model_id"), manifest.get("model_revision")) != (MODEL_ID, MODEL_REVISION):
            raise ValueError(f"Expected an adapter for {MODEL_ID} at revision {MODEL_REVISION}.")
        config_path = adapter_path / "train_config.json"
        if config_path.is_file():
            config = json.loads(config_path.read_text(encoding="utf-8"))
            if config.get("preprocessing_version", PREPROCESSING_VERSION) != PREPROCESSING_VERSION:
                raise ValueError("Adapter preprocessing version does not match this matcher.")

        self.processor = AutoProcessor.from_pretrained(model_path, local_files_only=True)
        base = AutoModel.from_pretrained(model_path, local_files_only=True, use_safetensors=True)
        self.model = PeftModel.from_pretrained(
            base, adapter_path, is_trainable=False, local_files_only=True,
        ).to(self.device).eval()

    @torch.inference_mode()
    def encode(self, descriptions):
        batches = []
        for start in range(0, len(descriptions), self.batch_size):
            texts = [normalize_match_text(text) for text in descriptions[start:start + self.batch_size]]
            inputs = self.processor(
                text=texts, padding="max_length", truncation=True, max_length=MAX_LENGTH,
                return_tensors="pt",
            ).to(self.device)
            output = self.model.get_text_features(**inputs)
            features = output if isinstance(output, torch.Tensor) else output.pooler_output
            embeddings = F.normalize(features.float(), p=2, dim=-1)
            if not torch.isfinite(embeddings).all():
                raise RuntimeError("SigLIP 2 returned nonfinite embeddings.")
            batches.append(embeddings.cpu())
        return torch.cat(batches, dim=0)

    def rank(self, query, candidates, *, limit=5, min_score=None):
        if limit < 1:
            raise ValueError("Limit must be positive.")
        if min_score is not None and (not math.isfinite(min_score) or not -1 <= min_score <= 1):
            raise ValueError("Minimum score must be between -1 and 1.")
        if not candidates:
            return []

        descriptions = [query] + [candidate["description"] for candidate in candidates]
        unique = list(dict.fromkeys(descriptions))
        index_by_text = {text: index for index, text in enumerate(unique)}
        vectors = self.encode(unique)
        gallery = vectors[[index_by_text[candidate["description"]] for candidate in candidates]]
        scores = (gallery @ vectors[index_by_text[query]]).clamp(-1, 1).tolist()
        results = [
            {"candidatePostId": candidate["postId"], "score": score}
            for candidate, score in zip(candidates, scores, strict=True)
            if min_score is None or score >= min_score
        ]
        results.sort(key=lambda result: (-result["score"], result["candidatePostId"]))
        return results[:limit]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-path", type=Path, required=True, help="Local directory of the pinned base model.")
    parser.add_argument("--adapter-path", type=Path, required=True, help="Notebook checkpoint directory.")
    parser.add_argument("--input", default="-", help="UTF-8 JSON input path or '-' for stdin.")
    parser.add_argument("--device", choices=("auto", "cpu", "cuda", "xpu"), default="auto")
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--limit", type=int, default=5)
    parser.add_argument("--min-score", type=float, help="Optional cosine threshold in [-1, 1].")
    args = parser.parse_args()

    try:
        if args.input == "-":
            payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        else:
            payload = json.loads(Path(args.input).read_text(encoding="utf-8-sig"))
        query, candidates = read_request(payload)
        matcher = Siglip2Matcher(args.model_path, args.adapter_path, device=args.device, batch_size=args.batch_size)
        items = matcher.rank(query, candidates, limit=args.limit, min_score=args.min_score)
    except (OSError, RuntimeError, ValueError) as error:
        parser.exit(1, f"{parser.prog}: {error}\n")
    print(json.dumps({"items": items}, allow_nan=False))


if __name__ == "__main__":
    main()
