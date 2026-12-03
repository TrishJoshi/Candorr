"""Narratives -> insights (Claude): the big picture plus evidence-backed takeaways."""
from __future__ import annotations

import json
import logging
from typing import Literal

from pydantic import BaseModel

from candorr import llm
from candorr.queries import Profile

logger = logging.getLogger(__name__)


class Insight(BaseModel):
    kind: Literal["demand", "complaint", "trend", "competitor", "risk", "shift"]
    title: str             # the takeaway, one sentence
    detail: str            # 2-3 sentences: what the narratives show and why it matters
    narrative_ids: list[int]
    evidence_urls: list[str]
    confidence: Literal["low", "medium", "high"]


class _Out(BaseModel):
    big_picture: str
    insights: list[Insight]


PROMPT = """You are an analyst briefing the founders of an early-stage startup.

{subject}

Below are the narratives our clustering found in posts and pages across social media and the
open web. Each has: id, label, summary, stance, signal type, size (number of posts/pages),
engagement (summed likes/comments/views/shares where known), lens mix (self/competitor/tech),
momentum, top locations, and sample quotes with URLs.

{narratives}

Write:
1. big_picture: 3-4 sentences on what the conversation says overall and where it is heading.
2. insights: {n_range} specific, evidence-backed takeaways the founders should know: what people want,
   what they complain about, how competitors are perceived, rising or fading trends, risks,
   and shifts in the market. Put narrative ids only in narrative_ids and URLs only in evidence_urls; never mention ids,
   item counts or engagement numbers inside title or detail (the UI shows them). Weigh size, engagement and
   momentum. Describe what the evidence shows; do not invent products or prescribe pricing."""


def _subject(p: Profile) -> str:
    if p.mode == "topic":
        return f'The topic: "{p.name}". {p.one_liner}'
    return (f"Startup: {p.name} - {p.one_liner}\nCompetitors: {', '.join(p.competitors) or '-'}\n"
            f"Technologies/categories: {', '.join(p.tech) or '-'}")


def insights(profile: Profile, report: dict, n: int = 7) -> list[dict]:
    rows = []
    for nar in report["narratives"][:25]:
        rows.append({k: nar.get(k) for k in ("id", "label", "summary", "stance", "signal", "size",
                                          "engagement", "lens_mix", "momentum")} |
                    {"entities": [e["name"] for e in nar["entities"]],
                     "locations": [l["name"] for l in nar.get("locations", [])[:3]],
                     "quotes": [{"text": q["text"][:220], "url": q["url"]} for q in nar["quotes"][:3]]})
    n_range = f"exactly {n}" if n <= 3 else f"{max(3, n - 2)}-{n}"
    r = llm.ask(PROMPT.format(subject=_subject(profile), n_range=n_range,
                              narratives=json.dumps(rows, ensure_ascii=False, indent=1)),
                _Out, effort="high", max_tokens=32000)
    if r is None:
        logger.error("Insight generation failed")
        return []
    report["big_picture"] = r.big_picture
    return [{"id": i} | x.model_dump() for i, x in enumerate(r.insights[:n])]
