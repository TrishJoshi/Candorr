"""Insights step: the requested count reaches the prompt and caps the output (Claude faked)."""
from candorr import insights as ins
from candorr.queries import Profile


def _report():
    nar = {"id": 0, "label": "x", "summary": "s", "stance": "mixed", "signal": "trend", "size": 5,
           "engagement": 10, "lens_mix": {"tech": 1.0}, "momentum": "rising",
           "entities": [{"name": "e", "count": 1}], "locations": [], "quotes": [{"text": "q", "url": "u"}]}
    return {"narratives": [nar, dict(nar, id=1)]}


def test_insight_count_is_respected(monkeypatch):
    seen = {}

    def fake_ask(prompt, schema, **kw):
        seen["prompt"] = prompt
        item = ins.Insight(kind="trend", title="t", detail="d", narrative_ids=[0], evidence_urls=["u"], confidence="low")
        return schema(big_picture="bp", insights=[item] * 6)

    monkeypatch.setattr(ins.llm, "ask", fake_ask)
    rep = _report()
    out = ins.insights(Profile(name="X"), rep, 3)
    assert len(out) == 3 and "exactly 3" in seen["prompt"] and rep["big_picture"] == "bp"
    assert len(ins.insights(Profile(name="X"), _report(), 10)) == 6 and "8-10" in seen["prompt"]
