"""Historical OCR benchmarks, kept separate from the application pipeline."""
import os
from pathlib import Path

os.environ.setdefault("PADDLE_PDX_CACHE_HOME", str(Path(__file__).resolve().parent.parent / "models"))
