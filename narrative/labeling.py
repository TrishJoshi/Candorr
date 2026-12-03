"""Labeler protocol for the spatial engine.

The engine asks a :class:`Labeler` for narrative/topic labels; returning ``None``
falls back to c-TF-IDF keywords. Candorr's Claude labeler lives in
:mod:`candorr.llm` (the original NVIDIA Nemotron labeler was removed).
"""

from __future__ import annotations

import re
from typing import Protocol, Sequence


class Labeler(Protocol):
    def label_narrative(self, texts: Sequence[str]) -> str | None: ...
    def label_topic(self, narrative_labels: Sequence[str]) -> str | None: ...


def clean_label(raw: str) -> str:
    """Strip reasoning tags, quotes, prefixes and trailing punctuation from an LLM label."""
    text = re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL)
    lines = [ln.strip() for ln in text.strip().splitlines() if ln.strip()]
    if not lines:
        return ""
    text = re.sub(r"^(label|topic|narrative)\s*:\s*", "", lines[0], flags=re.IGNORECASE)
    return text.strip(" \"'*`.").strip()


def default_labeler() -> Labeler | None:
    """No default LLM: the engine uses keyword labels unless a labeler is passed in."""
    return None
