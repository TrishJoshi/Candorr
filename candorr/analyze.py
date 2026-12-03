"""End-to-end: profile -> queries -> collect -> mentions -> narratives -> enrichment -> insights.

    run(profile, report_id=None, progress=print) -> report dict (also data/reports/<id>/report.json)

Intermediate files are cached per report so a rerun skips finished steps.
"""
from __future__ import annotations

import json
import logging
import time
import uuid
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Callable, Literal

import numpy as np
from pydantic import BaseModel

from candorr import config, llm
from candorr.collect import collect
from candorr.enrich import enrich
from candorr.insights import insights
from candorr.prompts import idea_of, objective_for
from candorr.mentions import to_mentions
from candorr.queries import Profile, generate
from candorr.sources import Doc, Query, get_source
from narrative.schemas import NOISE_ID, Comment
from narrative.spatial_engine import SpatialEngine, SpatialEngineConfig

logger = logging.getLogger(__name__)
RECENT_DAYS = 30


def engine_config(n: int) -> SpatialEngineConfig:
    """Corpora of ~400-1,200 mentions: cluster size scales with n; 'leaf' for fine-grained narratives."""
    return SpatialEngineConfig(
        embedding_backend=config.EMBEDDING_BACKEND,
        hdbscan_min_cluster_size=max(5, min(12, n // 100)),
        hdbscan_min_samples=3,
        hdbscan_selection_method="leaf",
        # MiniLM's tuned 0.6 merges everything on ~800 short web snippets; tighter here.
        topic_distance_threshold=0.45 if config.EMBEDDING_BACKEND == "local" else None,
        umap_n_neighbors=min(15, max(5, n // 20)),
        representatives_per_narrative=8,
    )


class _NarrativeCard(BaseModel):
    label: str
    summary: str
    stance: Literal["positive", "negative", "mixed", "neutral"]
    signal: Literal["demand", "complaint", "praise", "trend", "comparison", "news", "other"]


class _TopicCard(BaseModel):
    label: str
    summary: str


def _epoch(v) -> float | None:
    if not v:
        return None
    try:
        return datetime.fromisoformat(str(v).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def _save(dirp, name, obj):
    (dirp / name).write_text(json.dumps(obj, ensure_ascii=False, indent=1, default=str), encoding="utf-8")


def _load(dirp, name):
    p = dirp / name
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def run(profile: Profile, report_id: str | None = None,
        progress: Callable[[str, float], None] = lambda m, p: print(f"[{p:4.0%}] {m}"),
        provider: str | None = None, n_queries: int = 30,
        objective: bool | None = None, extract: bool | None = None,
        n_insights: int = 7, tier: str | None = None) -> dict:
    report_id = report_id or uuid.uuid4().hex[:10]
    d = config.DATA / "reports" / report_id
    d.mkdir(parents=True, exist_ok=True)
    _save(d, "profile.json", profile.model_dump())
    t0 = time.time()
    source = get_source(provider)
    objective = config.SEARCH_OBJECTIVE if objective is None else objective
    extract = config.EXTRACT_PAGES if extract is None else extract

    # 1. queries
    if (qs := _load(d, "queries.json")) is None:
        progress("Planning searches", 0.02)
        queries = generate(profile, n_queries)
        if objective:
            obj = objective_for(idea_of(profile))
            for q in queries:
                q.objective = obj
        _save(d, "queries.json", [q.model_dump() for q in queries])
    else:
        queries = [Query(**q) for q in qs]

    # 2. collect
    if (raw := _load(d, "docs.json")) is None:
        progress(f"Searching the web and social ({len(queries)} queries via {source.name})", 0.08)
        docs = collect(source, queries)
        if extract:
            progress(f"Reading {len(docs)} pages (engagement, date, location)", 0.2)
            enrich(source, docs)
        _save(d, "docs.json", [x.model_dump() for x in docs])
    else:
        docs = [Doc(**x) for x in raw]

    # 3. mentions
    mentions = to_mentions(docs)
    progress(f"{len(docs)} sources -> {len(mentions)} mentions", 0.35)
    if len(mentions) < 15:
        raise RuntimeError(f"Only {len(mentions)} mentions found; not enough to find narratives")

    # 4. embed + cluster (keyword labels here; Claude cards below)
    engine = SpatialEngine(engine_config(len(mentions)), labeler=None)
    emb_path = d / "embeddings.npy"
    if emb_path.exists() and len(np.load(emb_path)) == len(mentions):
        emb = np.load(emb_path)
    else:
        progress(f"Embedding {len(mentions)} mentions ({config.EMBEDDING_BACKEND})", 0.40)
        emb = engine.embed(mentions)
        np.save(emb_path, emb)
    progress("Clustering narratives", 0.55)
    result = engine.process(mentions, embeddings=emb)
    from narrative.visualize import project_2d
    xy = project_2d(emb)

    # 5. enrichment
    progress(f"Describing {len(result.narratives)} narratives", 0.65)
    report = _build(profile, result, xy, report_id, source.name,
                    objective_used=any(q.objective for q in queries))
    progress(f"Generating insights across {len(report['narratives'])} narratives", 0.85)
    report["insights"] = insights(profile, report, n_insights)
    report["tier"] = tier
    report["limits"] = {"queries": n_queries, "insights": n_insights}
    report["stats"]["seconds"] = round(time.time() - t0, 1)
    _save(d, "report.json", report)
    progress("Done", 1.0)
    return report


def _build(profile: Profile, result, xy: np.ndarray, report_id: str, provider: str,
           objective_used: bool = False) -> dict:
    comments: list[Comment] = result.comments
    extracted = sum(1 for c in comments if getattr(c, "extracted", False))
    by_id = {c.comment_id: c for c in comments}
    now = time.time()
    dated = [e for c in comments if (e := _epoch(getattr(c, "published_at", None)))]
    base_recent = (sum(1 for e in dated if now - e < RECENT_DAYS * 86400) / len(dated)) if dated else 0

    members: dict[int, list[Comment]] = {}
    for c in comments:
        if c.narrative_id is not None and c.narrative_id != NOISE_ID:
            members.setdefault(c.narrative_id, []).append(c)
    clustered = sum(len(v) for v in members.values())

    def card(ns) -> tuple[int, _NarrativeCard | None]:
        reps = [by_id[i] for i in ns.representative_comment_ids]
        lines = "\n".join(f"- [{getattr(c, 'platform', 'web')} | about {getattr(c, 'entity', '')}] {c.text[:500]}" for c in reps)
        kw = ", ".join(k.word for k in ns.keywords[:10])
        return ns.narrative_id, llm.ask(
            f"These mentions (tweets, posts, articles) about {profile.name}'s market were clustered "
            f"as one narrative. Keywords: {kw}.\n\n{lines}\n\n"
            "Return: label = the shared claim/opinion in 3-7 words; summary = 1-2 neutral sentences "
            "(max 45 words) on what people say and why; stance = overall sentiment toward the entity "
            "discussed; signal = what kind of market signal it is.", _NarrativeCard, effort="low")

    with ThreadPoolExecutor(8) as ex:
        cards = dict(ex.map(card, result.narratives))

    narratives = []
    for ns in result.narratives:
        ms = members.get(ns.narrative_id, [])
        c = cards.get(ns.narrative_id)
        eps = [e for m in ms if (e := _epoch(getattr(m, "published_at", None)))]
        recent = sum(1 for e in eps if now - e < RECENT_DAYS * 86400)
        ratio = (recent / len(eps)) / base_recent if eps and base_recent else None
        momentum = ("rising" if ratio and ratio > 1.3 and recent >= 2 else
                    "fading" if ratio is not None and ratio < 0.6 else "steady" if ratio is not None else "unknown")
        lens = Counter(getattr(m, "lens", "tech") for m in ms)
        ents = Counter(getattr(m, "entity", "") for m in ms)
        plats = Counter(getattr(m, "platform", "web") for m in ms)
        eng = sum(getattr(m, "engagement_total", 0) or 0 for m in ms)
        locs = Counter(l for m in ms if (l := getattr(m, "location", None)))
        narratives.append({
            "id": ns.narrative_id, "topic_id": ns.topic_id,
            "label": c.label if c else ns.label, "summary": c.summary if c else None,
            "stance": c.stance if c else None, "signal": c.signal if c else None,
            "size": len(ms), "share": round(len(ms) / max(clustered, 1), 4),
            "lens_mix": {k: round(v / len(ms), 3) for k, v in lens.items()},
            "entities": [{"name": k, "count": v} for k, v in ents.most_common(5) if k],
            "platforms": dict(plats),
            "engagement": eng, "locations": [{"name": k, "count": v} for k, v in locs.most_common(5)],
            "momentum": momentum, "recent_mentions": recent, "dated_mentions": len(eps),
            "first_seen": min(eps) if eps else None, "last_seen": max(eps) if eps else None,
            "keywords": [k.word for k in ns.keywords[:12]],
            "quotes": [{"text": by_id[i].text[:400], "url": getattr(by_id[i], "url", None),
                        "platform": getattr(by_id[i], "platform", None),
                        "engagement": getattr(by_id[i], "engagement", None),
                        "published_at": getattr(by_id[i], "published_at", None)}
                       for i in ns.representative_comment_ids[:5]],
        })
    narratives.sort(key=lambda n: -n["size"])
    nlabel = {n["id"]: n["label"] for n in narratives}

    def tcard(ts):
        labels = [nlabel[n] for n in ts.narrative_ids]
        if len(labels) == 1:
            return ts.topic_id, _TopicCard(label=labels[0], summary="")
        return ts.topic_id, llm.ask(
            f"Narratives in one market topic around {profile.name}: {'; '.join(labels)}.\n"
            "label = the overarching topic in 1-4 words; summary = one sentence on how the narratives differ.",
            _TopicCard, effort="low")

    with ThreadPoolExecutor(8) as ex:
        tcards = dict(ex.map(tcard, result.topics))
    topics = [{"id": t.topic_id, "label": (tcards.get(t.topic_id) or t).label,
               "summary": getattr(tcards.get(t.topic_id), "summary", None),
               "narrative_ids": t.narrative_ids, "size": t.size} for t in result.topics]
    topics.sort(key=lambda t: -t["size"])

    points = [{"x": round(float(x), 4), "y": round(float(y), 4), "narrative_id": c.narrative_id,
               "topic_id": c.topic_id, "lens": getattr(c, "lens", None), "entity": getattr(c, "entity", None),
               "platform": getattr(c, "platform", None), "url": getattr(c, "url", None),
               "title": getattr(c, "title", "")[:160], "domain": c.author,
               "engagement": getattr(c, "engagement", None), "engagement_total": getattr(c, "engagement_total", 0),
               "location": getattr(c, "location", None),
               "text": c.text[:240], "published_at": getattr(c, "published_at", None)}
              for c, (x, y) in zip(comments, xy)]
    return {
        "id": report_id, "company": json.loads(Profile.model_validate(profile).model_dump_json()),
        "provider": provider, "embedding": config.EMBEDDING_BACKEND,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "pipeline": {"search_objective": objective_used, "page_extraction": extracted > 0},
        "stats": {"mentions": len(comments), "extracted": extracted,
                  "with_engagement": sum(1 for c in comments if getattr(c, "engagement_total", 0)),
                  "with_location": sum(1 for c in comments if getattr(c, "location", None)),
                  "dated": len(dated), "clustered": clustered,
                  "noise_pct": round(100 * (1 - clustered / max(len(comments), 1)), 1),
                  "narratives": len(narratives), "topics": len(topics),
                  "platforms": dict(Counter(getattr(c, "platform", "web") for c in comments)),
                  "lenses": dict(Counter(getattr(c, "lens", "tech") for c in comments))},
        "topics": topics, "narratives": narratives, "points": points,
    }
