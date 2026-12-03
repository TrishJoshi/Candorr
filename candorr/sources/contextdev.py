"""context.dev fallback (https://api.context.dev/v1): /web/search and /web/scrape."""
from __future__ import annotations

import logging
import time

import httpx

from candorr import config
from candorr.sources.base import Doc, Query

logger = logging.getLogger(__name__)
BASE = "https://api.context.dev/v1"


class ContextDevSource:
    name = "contextdev"

    def __init__(self) -> None:
        headers = {"Content-Type": "application/json", "User-Agent": config.USER_AGENT}
        if key := config.env("CONTEXT_DEV_API_KEY"):
            headers["Authorization"] = f"Bearer {key}"
        self.http = httpx.Client(base_url=BASE, headers=headers, timeout=120)

    def _post(self, path: str, body: dict) -> dict:
        for attempt in range(4):
            r = self.http.post(path, json=body)
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(float(r.headers.get("Retry-After", 2 ** attempt)))
                continue
            r.raise_for_status()
            return r.json()
        r.raise_for_status()
        return {}

    def search(self, q: Query, n: int = 30) -> list[Doc]:
        query = q.query
        body = {"query": query, "numResults": min(n, 100), "excludeDomains": config.EXCLUDE_DOMAINS,
                "highlightsOptions": {"enabled": True, "maxCharacters": 800}}
        if q.platform == "x":
            body["includeDomains"] = ["x.com", "twitter.com"]
        elif q.platform == "instagram":
            body["includeDomains"] = ["instagram.com"]
        try:
            data = self._post("/web/search", body)
        except httpx.HTTPError as e:
            logger.warning("context.dev search failed for %r: %s", query, e)
            return []
        docs = []
        for r in data.get("results", []):
            hl = r.get("highlights")
            if isinstance(hl, list):
                hl = " … ".join(h if isinstance(h, str) else h.get("text", "") for h in hl)
            text = hl or r.get("description") or ""
            docs.append(Doc(url=r["url"], title=r.get("title") or "", text=text,
                            published_at=r.get("published_at") or r.get("publishedDate"),
                            query=q.query, lens=q.lens, entity=q.entity, provider=self.name))
        return docs

    def fetch(self, urls: list[str], prompt: str | None = None) -> dict[str, str]:
        if prompt:
            return {}  # no server-side extraction prompt; enrichment is skipped on this provider
        out: dict[str, str] = {}
        for u in urls:
            try:
                data = self._post("/web/scrape", {"url": u, "formats": {"markdown": True},
                                                  "sharedParams": {"mainContentOnly": True}})
                md = (data.get("markdown") or {}).get("data")
                if md:
                    out[u] = md[:12000]
            except httpx.HTTPError as e:
                logger.warning("context.dev scrape failed for %s: %s", u, e)
        return out
