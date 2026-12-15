"""Rank eligible Found posts with a local SigLIP 2 checkpoint and a LoRA adapter."""

import argparse
import base64
import binascii
import io
import json
import math
import os
import sys
from pathlib import Path
from statistics import mean

os.environ["USE_TORCH"] = "1"
os.environ["USE_TF"] = "0"

import torch
from peft import PeftModel
from PIL import Image, ImageOps
from torch.nn import functional as F
from transformers import AutoModel, AutoProcessor

from siglip2_data import MODEL_ID, MODEL_REVISION, PREPROCESSING_VERSION, normalize_match_text


MAX_LENGTH = 64
MAX_WIRE_IMAGE_BYTES = 20 * 1024
TITLE_WEIGHT = 0.50
DESCRIPTION_WEIGHT = 0.25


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
    if "title" in query and not isinstance(query["title"], str):
        raise ValueError("query.title must be a string when supplied.")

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
        if "title" in candidate and not isinstance(candidate["title"], str):
            raise ValueError(f"Candidate {post_id!r} must have a string title when supplied.")
        post_ids.add(post_id)
    return query["description"], candidates


def read_wire_image(value):
    if value is None:
        return None
    if not isinstance(value, str) or len(value) > 4 * ((MAX_WIRE_IMAGE_BYTES + 2) // 3):
        raise ValueError("Invalid imageBase64 size.")
    try:
        content = base64.b64decode(value, validate=True)
        if not 0 < len(content) <= MAX_WIRE_IMAGE_BYTES:
            raise ValueError("Invalid imageBase64 size.")
        with Image.open(io.BytesIO(content), formats=("WEBP",)) as image:
            if max(image.size) > 224 or getattr(image, "is_animated", False):
                raise ValueError("Expected a single WebP image at most 224 pixels per side.")
            return image.convert("RGB")
    except (binascii.Error, OSError, Image.DecompressionBombError) as error:
        raise ValueError("Invalid WebP imageBase64.") from error


def read_local_image(value, directory):
    if value is None:
        return None
    if not isinstance(value, str) or not value.strip():
        raise ValueError("imagePath must be a nonempty file path.")
    with Image.open(directory / value) as image:
        return ImageOps.exif_transpose(image).convert("RGB")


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

    @torch.inference_mode()
    def encode_images(self, images):
        batches = []
        for start in range(0, len(images), self.batch_size):
            inputs = self.processor(images=images[start:start + self.batch_size], return_tensors="pt").to(self.device)
            output = self.model.get_image_features(**inputs)
            features = output if isinstance(output, torch.Tensor) else output.pooler_output
            embeddings = F.normalize(features.float(), p=2, dim=-1)
            if not torch.isfinite(embeddings).all():
                raise RuntimeError("SigLIP 2 returned nonfinite image embeddings.")
            batches.append(embeddings.cpu())
        return torch.cat(batches, dim=0)

    def rank(self, query, candidates, *, limit=5, min_score=None, query_title=None, query_image=None,
             candidate_images=None, image_weight=0.15):
        if limit < 1:
            raise ValueError("Limit must be positive.")
        if min_score is not None and (not math.isfinite(min_score) or not -1 <= min_score <= 1):
            raise ValueError("Minimum score must be between -1 and 1.")
        if not 0 <= image_weight <= 1:
            raise ValueError("Image weight must be between 0 and 1.")
        if not candidates:
            return []

        descriptions = [query] + [candidate["description"] for candidate in candidates]
        candidate_titles = {}
        if query_title and normalize_match_text(query_title):
            candidate_titles = {candidate["postId"]: candidate["title"] for candidate in candidates
                                if normalize_match_text(candidate.get("title", ""))}
        titles = [query_title, *candidate_titles.values()] if candidate_titles else []
        unique = list(dict.fromkeys(descriptions + titles))
        index_by_text = {text: index for index, text in enumerate(unique)}
        vectors = self.encode(unique)
        gallery = vectors[[index_by_text[candidate["description"]] for candidate in candidates]]
        query_text = vectors[index_by_text[query]]
        description_scores = (gallery @ query_text).clamp(-1, 1).tolist()
        title_scores = {}
        if candidate_titles:
            title_gallery = vectors[[index_by_text[title] for title in candidate_titles.values()]]
            title_scores = dict(zip(candidate_titles, (title_gallery @ vectors[index_by_text[query_title]]).clamp(-1, 1).tolist(), strict=True))
        candidate_images = candidate_images or {}
        images = {item["postId"]: candidate_images[item["postId"]] for item in candidates
                  if item["postId"] in candidate_images}
        if query_image is not None:
            images[None] = query_image
        image_vectors = {}
        if images and (title_scores or image_weight):
            image_vectors = dict(zip(images, self.encode_images(list(images.values())), strict=True))
        query_visual = image_vectors.get(None)
        visual_scores = {}
        cross_modal_by_post = {}
        cross_modal_scores = []
        if image_vectors:
            logit_scale = float(self.model.logit_scale.detach().float().exp())
            logit_bias = float(self.model.logit_bias.detach().float())
        for position, candidate in enumerate(candidates):
            post_id = candidate["postId"]
            candidate_visual = image_vectors.get(post_id)
            cross_cosines = []
            if candidate_visual is not None:
                cross_cosines.append(float(torch.dot(query_text, candidate_visual).clamp(-1, 1)))
            if query_visual is not None:
                cross_cosines.append(float(torch.dot(query_visual, gallery[position]).clamp(-1, 1)))
            if not cross_cosines:
                continue
            cross_cosine = mean(cross_cosines)
            # Map the SigLIP logit to [-1, 1] for the Core score.
            cross_modal_by_post[post_id] = math.tanh((logit_scale * cross_cosine + logit_bias) / 2)
            paired_images = query_visual is not None and candidate_visual is not None
            if paired_images:
                visual_scores[post_id] = (float(torch.dot(query_visual, candidate_visual).clamp(-1, 1)), True)
            else:
                visual_scores[post_id] = (cross_cosine, False)
                cross_modal_scores.append(cross_cosine)
        cross_modal_mean = mean(cross_modal_scores) if cross_modal_scores else 0.0

        results = []
        for candidate, description_score in zip(candidates, description_scores, strict=True):
            post_id = candidate["postId"]
            text_score = description_score
            visual = visual_scores.get(post_id)
            result = {
                "candidatePostId": post_id,
                "titleScore": title_scores.get(post_id),
                "textScore": description_score,
                "imagePairScore": visual[0] if visual and visual[1] else None,
                "crossModalScore": cross_modal_by_post.get(post_id),
            }
            weight = image_weight
            if post_id in title_scores:
                title_score = title_scores[post_id]
                text_weight = TITLE_WEIGHT + DESCRIPTION_WEIGHT
                text_score = (TITLE_WEIGHT * title_score + DESCRIPTION_WEIGHT * description_score) / text_weight
                weight = 1 - text_weight
            combined_score = text_score
            if weight and visual:
                image_score, paired_images = visual
                # Raw text–image cosines have a different scale from text–text cosines.
                reference_score = text_score if paired_images else cross_modal_mean
                combined_score += weight * (image_score - reference_score)
                result["imageScore"] = image_score
            result["score"] = max(-1.0, min(1.0, combined_score))
            if min_score is None or result["score"] >= min_score:
                results.append(result)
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
    parser.add_argument("--image-weight", type=float, default=0.15, help="Visual weight when either post lacks a title.")
    args = parser.parse_args()

    try:
        if args.input == "-":
            payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        else:
            payload = json.loads(Path(args.input).read_text(encoding="utf-8-sig"))
        query, candidates = read_request(payload)
        directory = Path.cwd() if args.input == "-" else Path(args.input).resolve().parent
        query_image = read_local_image(payload["query"].get("imagePath"), directory)
        candidate_images = {candidate["postId"]: read_local_image(candidate["imagePath"], directory)
                            for candidate in candidates if candidate.get("imagePath") is not None}
        matcher = Siglip2Matcher(args.model_path, args.adapter_path, device=args.device, batch_size=args.batch_size)
        items = matcher.rank(query, candidates, limit=args.limit, min_score=args.min_score,
                             query_title=payload["query"].get("title"), query_image=query_image,
                             candidate_images=candidate_images, image_weight=args.image_weight)
    except (OSError, RuntimeError, ValueError, Image.DecompressionBombError) as error:
        parser.exit(1, f"{parser.prog}: {error}\n")
    print(json.dumps({"items": items}, allow_nan=False))


if __name__ == "__main__":
    main()
