"""Provider-neutral document model and Source protocol."""
from __future__ import annotations

from typing import Literal, Protocol
import re
from urllib.parse import urlparse

from pydantic import BaseModel

_BLOG_HOSTS = ("substack.com", "medium.com", "wordpress.com", "blogspot.", "ghost.io", "dev.to",
               "hashnode", "beehiiv.com", "tumblr.com")
_NEWS_HOSTS = ("techcrunch.com", "theverge.com", "wired.com", "reuters.com", "bloomberg.com",
               "forbes.com", "cnbc.com", "nytimes.com", "wsj.com", "theguardian.com", "bbc.",
               "venturebeat.com", "businessinsider.com", "axios.com", "fortune.com", "zdnet.com",
               "theinformation.com", "ft.com", "cnn.com", "apnews.com", "engadget.com",
               "arstechnica.com", "siliconangle.com", "adweek.com", "marketingweek.com", "prnewswire.com",
               "businesswire.com", "globenewswire.com")
_FORUMS = ("quora.com", "stackexchange.com", "stackoverflow.com", "discourse", "forum", "indiehackers.com",
           "producthunt.com", "g2.com", "capterra.com", "trustpilot.com")

Lens = Literal["self", "competitor", "tech"]


class Query(BaseModel):
    query: str
    lens: Lens
    entity: str          # the company / technology this query is about
    platform: str = "web"  # web | x | instagram (search variant)
    objective: str | None = None  # natural-language intent sent alongside the keywords


class Doc(BaseModel):
    url: str
    title: str = ""
    text: str = ""               # snippet (search) or page content (fetch)
    published_at: str | None = None
    query: str = ""
    lens: Lens = "tech"
    entity: str = ""
    provider: str = ""
    # Filled by per-page extraction (candorr.enrich); None = not extracted
    body: str | None = None
    engagement: dict[str, int | None] | None = None   # likes/comments/views/shares
    location: str | None = None
    extracted_platform: str | None = None

    @property
    def engagement_total(self) -> int:
        return sum(v for v in (self.engagement or {}).values() if isinstance(v, int))

    @property
    def domain(self) -> str:
        return urlparse(self.url).netloc.lower().removeprefix("www.")

    @property
    def platform(self) -> str:
        d = self.domain
        if d in ("x.com", "twitter.com", "mobile.twitter.com") or d.endswith(".x.com"):
            return "x"
        if "instagram.com" in d:
            return "instagram"
        if d in ("news.ycombinator.com",) or any(f in d for f in _FORUMS):
            return "forums"
        if "youtube.com" in d or d == "youtu.be":
            return "youtube"
        if "tiktok.com" in d:
            return "tiktok"
        path = urlparse(self.url).path.lower()
        if any(b in d for b in _BLOG_HOSTS) or d.startswith("blog.") or "/blog" in path:
            return "blogs"
        if any(n in d for n in _NEWS_HOSTS) or "news" in d or re.search(r"/20\d\d/\d\d?/", path):
            return "news"
        return "web"


class Source(Protocol):
    name: str

    def search(self, q: Query, n: int = 30) -> list[Doc]: ...
    def fetch(self, urls: list[str], prompt: str | None = None) -> dict[str, str]: ...
