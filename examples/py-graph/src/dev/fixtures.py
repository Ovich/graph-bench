"""The fixtures next to the workflows: every input, list item and event payload comes from here (no network, no randomness)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict

_FOLDER = Path(__file__).parent / "fixtures"


def load(name: str) -> Dict[str, Any]:
    """Read ``fixtures/<name>.json``."""
    return json.loads((_FOLDER / f"{name}.json").read_text(encoding="utf-8"))


def system_block(ttl: str) -> Dict[str, Any]:
    """The long, cache-marked system block (the shared policy text, over the stand-in's cache minimum)."""
    text = " ".join(load("policy")["rules"])
    return {"type": "text", "text": text, "cache_control": {"type": "ephemeral", "ttl": ttl}}
