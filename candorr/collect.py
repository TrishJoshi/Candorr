"""Run all queries against the source in parallel and dedupe."""
from __future__ import annotations

import logging
import re
from concurrent.futures import ThreadPoolExecutor

from candorr.sources.base import Doc, Query, Source

logger = logging.getLogger(__name__)

# x.com pages that are marketing/docs, not people's posts.
_JUNK_HOSTS = ("partners.x.com", "marketing.x.com", "business.x.com", "developer.x.com",
               "blog.x.com", "help.x.com", "about.x.com")


def _keep(d: Doc) -> bool:
    host = d.domain
    if any(host == h or host.endswith("." + h) for h in _JUNK_HOSTS):
        return False
    if d.platform == "x" and "/status/" not in d.url:
        return False  # profile pages: self-description, not opinions
    return len(d.text.strip()) >= 40


def _canon(url: str) -> str:
    url = re.sub(r"[?#].*$", "", url).rstrip("/")
    return url.replace("twitter.com/", "x.com/").replace("://www.", "://")


def collect(source: Source, queries: list[Query], per_query: int = 30, workers: int = 6) -> list[Doc]:
    with ThreadPoolExecutor(workers) as ex:
        batches = list(ex.map(lambda q: source.search(q, per_query), queries))
    seen: dict[str, Doc] = {}
    raw = 0
    for docs in batches:
        for d in docs:
            raw += 1
            if not _keep(d):
                continue
            key = _canon(d.url)
            if key not in seen:
                seen[key] = d
    logger.info("%d queries -> %d results -> %d unique kept", len(queries), raw, len(seen))
    return list(seen.values())
