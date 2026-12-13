from __future__ import annotations

import json
from pathlib import Path

_RANGE_PATH = Path(__file__).resolve().parent.parent / "demo-range.json"
_RANGE_DATA = json.loads(_RANGE_PATH.read_text(encoding="utf-8"))

DEMO_RANGE: dict[str, str] = {
    "start": str(_RANGE_DATA["start"]),
    "end": str(_RANGE_DATA["end"]),
    "default": str(_RANGE_DATA["default"]),
}


def has_seeded_constraints(month: str) -> bool:
    return DEMO_RANGE["start"] <= month <= DEMO_RANGE["end"]
