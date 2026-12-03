"""Docs -> mentions (the engine's Comment records)."""
from __future__ import annotations

import hashlib
import re

from narrative.schemas import Comment

from candorr.sources.base import Doc

_MD_LINK = re.compile(r"!?\[([^\]]*)\]\([^)]*\)")
_URL = re.compile(r"https?://\S+")


def clean(text: str) -> str:
    text = _MD_LINK.sub(r"\1", text)
    text = _URL.sub("", text)
    text = re.sub(r"^#+\s*", "", text, flags=re.MULTILINE)
    text = re.sub(r"[*_`>|]{1,3}", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def to_mentions(docs: list[Doc], min_chars: int = 40) -> list[Comment]:
    out: list[Comment] = []
    seen: set[str] = set()
    for d in docs:
        body = clean(d.body or "")
        text = body if len(body) >= min_chars else clean(d.text)
        if len(text) < min_chars:
            continue
        key = text[:200].lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(Comment(
            comment_id=hashlib.sha1(d.url.encode()).hexdigest()[:12],
            author=d.domain, text=text,
            url=d.url, title=clean(d.title), published_at=d.published_at,
            lens=d.lens, entity=d.entity, platform=d.platform, query=d.query,
            engagement=d.engagement, engagement_total=d.engagement_total, location=d.location,
            extracted=d.body is not None,
        ))
    return out
