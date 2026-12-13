"""Resolve workspace assets independently of the shell working directory."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG_DIR = ROOT / "configs"
MODEL_DIR = ROOT / "models" / "viesvtr"
OUTPUT_DIR = ROOT / "outputs"
DEFAULT_POLICY = CONFIG_DIR / "redaction_policy.json"
REVISION = "61bcfb92a1010a01b8d7ed59961419667abe655f"
