"""One live call per provider: python -m candorr.smoke"""
from __future__ import annotations

import sys
import traceback

from candorr import config


def check(name, fn):
    try:
        print(f"[ OK ] {name}: {fn()}")
        return True
    except Exception as e:  # noqa: BLE001
        print(f"[FAIL] {name}: {type(e).__name__}: {str(e)[:300]}")
        if "-v" in sys.argv:
            traceback.print_exc()
        return False


def keenable():
    from candorr.sources.keenable import KeenableSource
    from candorr.sources.base import Query
    s = KeenableSource()
    docs = s.search(Query(query="social listening tool for startups", lens="tech", entity="social listening"), 10)
    x = s.search(Query(query="brand monitoring AI", lens="tech", entity="x", platform="x"), 10)
    return f"keyed={s.keyed} web={len(docs)} x={len(x)} e.g. {docs[0].domain if docs else '-'} / {x[0].url if x else '-'}"


def contextdev():
    from candorr.sources.contextdev import ContextDevSource
    from candorr.sources.base import Query
    docs = ContextDevSource().search(Query(query="social listening tool for startups", lens="tech", entity="x"), 10)
    if not docs:
        raise RuntimeError("0 results (missing/invalid CONTEXT_DEV_API_KEY?)")
    return f"{len(docs)} results, e.g. {docs[0].url if docs else '-'}"


def gemini():
    from narrative.embedders import make_embedder
    e = make_embedder("gemini", "all-MiniLM-L6-v2", 64)
    v = e(["hello world", "narrative intelligence"])
    return f"shape={v.shape}"


def claude():
    from pydantic import BaseModel
    from candorr import llm

    class R(BaseModel):
        word: str

    r = llm.ask("Reply with the word 'pong'.", R)
    if r is None:
        raise RuntimeError("no parsed output")
    return f"{config.CLAUDE_MODEL} -> {r.word}"


if __name__ == "__main__":
    only = [a for a in sys.argv[1:] if not a.startswith("-")]
    for name, fn in [("keenable", keenable), ("contextdev", contextdev), ("gemini", gemini), ("claude", claude)]:
        if not only or name in only:
            check(name, fn)
