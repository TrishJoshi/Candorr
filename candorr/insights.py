"""Narratives -> opportunities (feature demand, pivots, threats), each with a CREEM smoke-test spec."""
from __future__ import annotations

import json
import logging
from typing import Literal

from pydantic import BaseModel

from candorr import llm
from candorr.queries import Profile

logger = logging.getLogger(__name__)


class SmokeTest(BaseModel):
    product_name: str
    description: str          # what the buyer pre-orders / reserves (shown on checkout)
    price_cents: int          # >= 100
    currency: Literal["USD", "EUR"]
    billing_type: Literal["onetime", "recurring"]
    pitch: str                # one line for the landing/checkout share link


class Opportunity(BaseModel):
    type: Literal["feature", "pivot", "positioning", "threat", "pricing"]
    title: str
    rationale: str
    narrative_ids: list[int]
    evidence_urls: list[str]
    confidence: Literal["low", "medium", "high"]
    smoke_test: SmokeTest


class _Out(BaseModel):
    big_picture: str
    opportunities: list[Opportunity]


PROMPT = """You advise the founders of an early-stage startup.

Startup: {name} - {one_liner}
Competitors: {competitors}
Technologies/categories: {tech}

Below are the narratives found in recent web + social media discussion (X, Instagram, blogs,
articles) about the startup, its competitors and its technology. Each has: id, label, summary,
stance, signal type, size (number of mentions), lens mix (self/competitor/tech), momentum, and
sample quotes with URLs.

{narratives}

Write:
1. big_picture: 3-4 sentences on where this market's conversation is heading.
2. opportunities: 4-6 concrete, evidence-backed business decisions - features to build that
   people are asking for, competitor weaknesses to exploit, pivots or new segments, pricing
   moves, threats to prepare for. Cite narrative ids and quote URLs as evidence. Prefer large or
   rising narratives. Be specific; no generic advice.
   For each, smoke_test = a minimal paid pre-order/deposit the founder can put in front of
   people TODAY to test willingness to pay for exactly this (realistic price in cents, >= 100)."""


TOPIC_HEAD = """You advise founders of early-stage startups who are considering building in the space of
"{name}". {one_liner}

Below are the narratives found in recent web + social discussion of this topic. Each has: id,
label, summary, stance, signal type, size, lens mix, momentum, and sample quotes with URLs.

{narratives}

Write:
1. big_picture: 3-4 sentences on where this conversation is heading and what it means for builders.
2. opportunities: 4-6 concrete, evidence-backed startup opportunities or threats in this space
   (products people are asking for, unmet needs, pricing gaps, segments, risks). Cite narrative ids
   and quote URLs as evidence. Prefer large or rising narratives. Be specific.
   For each, smoke_test = a minimal paid pre-order/deposit a founder could put in front of people
   TODAY to test willingness to pay for exactly this (realistic price in cents, >= 100)."""


def opportunities(profile: Profile, report: dict) -> list[dict]:
    rows = []
    for n in report["narratives"][:25]:
        rows.append({k: n[k] for k in ("id", "label", "summary", "stance", "signal", "size",
                                       "lens_mix", "momentum")} |
                    {"entities": [e["name"] for e in n["entities"]],
                     "quotes": [{"text": q["text"][:220], "url": q["url"]} for q in n["quotes"][:3]]})
    tmpl = TOPIC_HEAD if profile.mode == "topic" else PROMPT
    r = llm.ask(tmpl.format(name=profile.name, one_liner=profile.one_liner,
                              competitors=", ".join(profile.competitors) or "-",
                              tech=", ".join(profile.tech) or "-",
                              narratives=json.dumps(rows, ensure_ascii=False, indent=1)),
                _Out, effort="high", max_tokens=32000)
    if r is None:
        logger.error("Insight generation failed")
        return []
    report["big_picture"] = r.big_picture
    out = []
    for i, o in enumerate(r.opportunities):
        o.smoke_test.price_cents = max(100, o.smoke_test.price_cents)
        out.append({"id": i} | o.model_dump())
    return out
