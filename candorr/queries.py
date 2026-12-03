"""Startup profile -> search queries across three lenses (self, competitor, tech)."""
from __future__ import annotations

import logging

from typing import Literal

from pydantic import BaseModel

from candorr import llm
from candorr.sources.base import Lens, Query

logger = logging.getLogger(__name__)


class Profile(BaseModel):
    mode: Literal["startup", "topic"] = "startup"
    name: str                     # startup name, or the topic in topic mode
    one_liner: str = ""
    site: str = ""
    competitors: list[str] = []
    tech: list[str] = []          # technologies / categories the product builds on
    audience: str = ""            # who the customers are


class _Q(BaseModel):
    query: str
    lens: Lens
    entity: str
    social: bool  # phrasing that matches how people post on X/Instagram


class _Qs(BaseModel):
    queries: list[_Q]


PROMPT = """You are planning web + social media searches for a market-intelligence report.

Startup: {name} ({site})
What it does: {one_liner}
Customers: {audience}
Competitors: {competitors}
Technologies / categories it builds on: {tech}

Write {n} search queries that surface what REAL PEOPLE think and say (opinions, complaints,
praise, wishes, switching stories, pricing reactions, predictions, trends) - not official
marketing pages. Use three lenses:
- "self": about {name} itself (may return little if it is new - include 2-3 only).
- "competitor": each competitor: complaints, praise, pricing, alternatives, "switched from".
- "tech": the categories/technologies and the customers' underlying problem: pain points,
  "wish there was", trends, predictions, unmet needs, what's changing.
Mix short keyword queries with natural phrases people actually post. Mark social=true for
queries phrased like a tweet/post (good for X and Instagram search). Set entity to the company or
technology the query is about. Keep queries under 10 words."""


TOPIC_PROMPT = """You are planning web + social media searches to map the public conversation
about a topic: "{name}". {one_liner}

Write {n} search queries that surface the DIFFERENT viewpoints real people and outlets hold
(supporters, skeptics, practitioners, critics, business/economic, regulatory, technical,
cultural angles), plus news and trend coverage. Mix short keyword queries with natural phrases
people actually post. Mark social=true for queries phrased like a tweet/post. Use lens "tech"
for the topic itself and lens "competitor" for queries about specific companies/products named
in the debate; entity = the company/sub-topic the query targets. Keep queries under 10 words."""


def generate(p: Profile, n: int = 30) -> list[Query]:
    if p.mode == "topic":
        r = llm.ask(TOPIC_PROMPT.format(n=n, name=p.name, one_liner=p.one_liner), _Qs, effort="low")
        if r is None:
            return [Query(query=p.name, lens="tech", entity=p.name),
                    Query(query=p.name, lens="tech", entity=p.name, platform="x")]
        out = []
        for q in r.queries:
            out.append(Query(query=q.query, lens=q.lens, entity=q.entity))
            if q.social:
                out.append(Query(query=q.query, lens=q.lens, entity=q.entity, platform="x"))
        out.append(Query(query=p.name, lens="tech", entity=p.name, platform="instagram"))
        return out
    r = llm.ask(PROMPT.format(n=n, name=p.name, site=p.site or "-", one_liner=p.one_liner or "-",
                              audience=p.audience or "-", competitors=", ".join(p.competitors) or "-",
                              tech=", ".join(p.tech) or "-"), _Qs, effort="low")
    if r is None:
        logger.warning("Query generation failed; using templates")
        return fallback(p)
    out: list[Query] = []
    for q in r.queries:
        out.append(Query(query=q.query, lens=q.lens, entity=q.entity, platform="web"))
        if q.social:
            out.append(Query(query=q.query, lens=q.lens, entity=q.entity, platform="x"))
    # Instagram for brand-level entities only (it's mostly brand content)
    for e in [p.name, *p.competitors][:4]:
        out.append(Query(query=e, lens="self" if e == p.name else "competitor", entity=e, platform="instagram"))
    return out


def fallback(p: Profile) -> list[Query]:
    qs: list[Query] = [Query(query=p.name, lens="self", entity=p.name)]
    for c in p.competitors:
        for t in ("{} review", "{} too expensive", "switched from {}", "{} alternative"):
            qs.append(Query(query=t.format(c), lens="competitor", entity=c))
            qs.append(Query(query=t.format(c), lens="competitor", entity=c, platform="x"))
    for t in p.tech:
        for tpl in ("{} trends 2026", "{} frustrating", "wish there was a {} tool", "future of {}"):
            qs.append(Query(query=tpl.format(t), lens="tech", entity=t))
            qs.append(Query(query=tpl.format(t), lens="tech", entity=t, platform="x"))
    return qs


class _Inferred(BaseModel):
    name: str
    one_liner: str
    site: str
    audience: str
    competitors: list[str]
    tech: list[str]


def infer_profile(text: str) -> Profile:
    """A startup URL or name -> editable Profile (Keenable fetch/search + Claude)."""
    from candorr.sources import get_source
    from candorr.sources.base import Query as Q

    src = get_source()
    text = text.strip()
    is_url = text.startswith(("http://", "https://", "www.")) or (" " not in text and "." in text)
    ctx = ""
    if is_url:
        url = text if text.startswith("http") else "https://" + text
        ctx = src.fetch([url]).get(url, "")[:8000]
        if not ctx:
            ctx = "\n".join(d.text for d in src.search(Q(query=text, lens="self", entity=text), 8))
    else:
        ctx = "\n".join(f"{d.title}: {d.text}" for d in src.search(Q(query=f"{text} startup", lens="self", entity=text), 8))
    r = llm.ask(
        f"Input from a founder: {text!r}\n\nWeb context:\n{ctx[:9000]}\n\n"
        "Infer the startup's profile: name, one_liner (what it does, <= 25 words), site (domain or ''), "
        "audience (its customers), 3-6 direct competitors (real companies), and 2-5 technologies/"
        "categories it builds on (short phrases suitable as search terms). If the context is about a "
        "different company than the input suggests, trust the input.", _Inferred, effort="low")
    if r is None:
        return Profile(name=text)
    return Profile(mode="startup", **r.model_dump())
