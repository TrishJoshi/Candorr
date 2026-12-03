"""Per-page extraction: Keenable fetch with the column spec -> body, engagement, date, location."""
from __future__ import annotations

import json
import logging
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

from candorr.prompts import EXTRACT
from candorr.sources.base import Doc, Source

logger = logging.getLogger(__name__)
_NA = {"", "n/a", "na", "none", "null", "unknown", "not available"}


def _num(v) -> int | None:
    if isinstance(v, (int, float)):
        return int(v)
    if not isinstance(v, str) or v.strip().lower() in _NA:
        return None
    m = re.match(r"^\s*([\d.,]+)\s*([kKmM]?)", v)
    if not m:
        return None
    try:
        x = float(m.group(1).replace(",", ""))
    except ValueError:
        return None
    return int(x * {"k": 1e3, "m": 1e6}.get(m.group(2).lower(), 1))


def _str(v) -> str | None:
    return None if v is None or (isinstance(v, str) and v.strip().lower() in _NA) else str(v).strip()


def _date(v) -> str | None:
    s = _str(v)
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).isoformat()
    except ValueError:
        m = re.search(r"\d{4}-\d{2}-\d{2}", s)
        return m.group(0) if m else None


def parse(raw: str) -> dict | None:
    m = re.search(r"\{.*\}", raw, re.DOTALL)
    if not m:
        return None
    try:
        d = json.loads(m.group(0))
    except json.JSONDecodeError:
        return None
    eng = d.get("engagement") if isinstance(d.get("engagement"), dict) else {}
    return {
        "title": _str(d.get("title")), "body": _str(d.get("body")),
        "engagement": {k: _num(eng.get(k)) for k in ("likes", "comments", "views", "shares")},
        "platform": _str(d.get("platform")), "published_at": _date(d.get("published_at")),
        "location": _str(d.get("location")),
    }


def enrich(source: Source, docs: list[Doc], workers: int = 8) -> int:
    """Fill body/engagement/location (and missing title/date) in place. Returns # enriched."""
    batches = [docs[i:i + 10] for i in range(0, len(docs), 10)]

    def run(batch: list[Doc]) -> dict[str, str]:
        return source.fetch([d.url for d in batch], prompt=EXTRACT)

    n = 0
    with ThreadPoolExecutor(workers) as ex:
        for batch, out in zip(batches, ex.map(run, batches)):
            for d in batch:
                x = parse(out.get(d.url, "")) if d.url in out else None
                if not x:
                    continue
                n += 1
                d.body = x["body"]
                d.engagement = x["engagement"]
                d.location = x["location"]
                d.extracted_platform = x["platform"]
                if x["title"] and not d.title:
                    d.title = x["title"]
                if x["published_at"] and not d.published_at:
                    d.published_at = x["published_at"]
    logger.info("Extracted %d / %d pages", n, len(docs))
    return n
