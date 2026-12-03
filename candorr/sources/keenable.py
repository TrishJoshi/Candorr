"""Keenable (https://api.keenable.ai): /v1/search and /v1/fetch."""
from __future__ import annotations

import logging
import threading
import time

import httpx

from candorr import config
from candorr.sources.base import Doc, Query

logger = logging.getLogger(__name__)
BASE = "https://api.keenable.ai/v1"


class _Limiter:
    def __init__(self, per_sec: float) -> None:
        self.gap, self.next, self.lock = 1.0 / per_sec, 0.0, threading.Lock()

    def wait(self) -> None:
        with self.lock:
            now = time.monotonic()
            t = max(now, self.next)
            self.next = t + self.gap
        time.sleep(max(0.0, t - now))


class KeenableSource:
    name = "keenable"

    def __init__(self) -> None:
        key = config.env("KEENABLE_API_KEY")
        self.keyed = bool(key)
        headers = {"Content-Type": "application/json", "User-Agent": config.USER_AGENT}
        if key:
            headers["X-API-Key"] = key
        else:
            headers["X-Keenable-Title"] = "Candorr"
        self.http = httpx.Client(base_url=BASE, headers=headers, timeout=60)
        self.limiter = _Limiter(8)

    def _post(self, path: str, body: dict) -> dict:
        if not self.keyed:
            path += "/public"
        for attempt in range(4):
            self.limiter.wait()
            r = self.http.post(path, json=body)
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(2 ** attempt)
                continue
            r.raise_for_status()
            return r.json()
        r.raise_for_status()
        return {}

    def search(self, q: Query, n: int = 30) -> list[Doc]:
        query = q.query
        body = {"query": query, "max_results": min(n, 50), "snippet_max_length": 800,
                "exclude_domains": config.EXCLUDE_DOMAINS}
        if q.platform == "x":
            body["site"] = "x.com"
            body["mode"] = "realtime"
        elif q.platform == "instagram":
            body["site"] = "instagram.com"
        if q.objective:
            body["objective"] = q.objective
        try:
            data = self._post("/search", body)
        except httpx.HTTPError as e:
            logger.warning("Keenable search failed for %r: %s", query, e)
            return []
        return [
            Doc(url=r["url"], title=r.get("title") or "", text=r.get("snippet") or "",
                published_at=r.get("published_at"), query=q.query, lens=q.lens,
                entity=q.entity, provider=self.name)
            for r in data.get("results", []) if r.get("url")
        ]

    def fetch(self, urls: list[str], prompt: str | None = None) -> dict[str, str]:
        """Page content per URL; with ``prompt``, Keenable extracts per that instruction."""
        out: dict[str, str] = {}
        for i in range(0, len(urls), 10):
            content = {"max_chars": 4000 if prompt else 12000}
            if prompt:
                content["prompt"] = prompt
            try:
                data = self._post("/fetch", {"urls": urls[i:i + 10], "content": content})
            except httpx.HTTPError as e:
                logger.warning("Keenable fetch failed: %s", e)
                continue
            batch, res = urls[i:i + 10], data.get("results", [])
            # Keenable normalises URLs (e.g. adds www.), so map back by position when possible
            keys = batch if len(res) == len(batch) else [r.get("url") for r in res]
            for u, r in zip(keys, res):
                if r.get("content") and not r.get("error"):
                    out[u] = r["content"]
        return out
