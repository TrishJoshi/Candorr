"""FastAPI: start a report in the background, poll it, fetch it.

    uvicorn candorr.api:app --port 8000 --workers 1
"""
from __future__ import annotations

import json
import logging
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import RedirectResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from candorr import billing, config
from candorr.analyze import run
from candorr.queries import Profile, infer_profile

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
for _n in ("httpx", "httpx2"):
    logging.getLogger(_n).setLevel(logging.WARNING)

app = FastAPI(title="Candorr")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
_jobs: dict[str, dict] = {}
_pool = ThreadPoolExecutor(2)
_lock = threading.Lock()


def _job(rid: str, p: Profile, tier: str) -> None:
    def progress(msg: str, frac: float) -> None:
        _jobs[rid].update(message=msg, progress=frac)
    try:
        lim = billing.TIERS[tier]
        run(p, rid, progress=progress, n_queries=lim["queries"], n_insights=lim["insights"], tier=tier)
        _jobs[rid]["status"] = "done"
    except Exception as e:  # noqa: BLE001
        logging.exception("report %s failed", rid)
        _jobs[rid].update(status="failed", error=str(e))


@app.post("/api/reports")
def create(p: Profile, x_candor_pro: str | None = Header(default=None)) -> dict:
    tier = billing.tier_of(x_candor_pro)
    rid = uuid.uuid4().hex[:10]
    _jobs[rid] = {"id": rid, "status": "running", "progress": 0.0, "message": "Queued", "tier": tier}
    _pool.submit(_job, rid, p, tier)
    return _jobs[rid]


def _report_path(rid: str):
    """data/reports/<id>/report.json, or the committed snapshot in demo/<id>.json."""
    if not rid.replace("-", "").isalnum():
        raise HTTPException(404, "unknown report")
    p = config.DATA / "reports" / rid / "report.json"
    if p.exists():
        return p
    d = config.ROOT / "demo" / f"{rid}.json"
    return d if d.exists() else None


@app.get("/api/reports/{rid}/status")
def status(rid: str) -> dict:
    if rid in _jobs:
        return _jobs[rid]
    if _report_path(rid):
        return {"id": rid, "status": "done", "progress": 1.0}
    raise HTTPException(404, "unknown report")


@app.get("/api/reports/{rid}")
def report(rid: str) -> dict:
    p = _report_path(rid)
    if not p:
        raise HTTPException(404, "report not ready")
    return json.loads(p.read_text(encoding="utf-8"))


class _Infer(BaseModel):
    input: str


@app.post("/api/profile")
def profile(body: _Infer) -> dict:
    """Startup URL or name -> editable profile (name, one-liner, competitors, tech)."""
    if not body.input.strip():
        raise HTTPException(400, "empty input")
    return infer_profile(body.input).model_dump()


@app.get("/api/pro")
def pro_status(x_candor_pro: str | None = Header(default=None)) -> dict:
    """The caller's plan and the limits of each plan."""
    return billing.plan_info(x_candor_pro)


@app.get("/api/pro/checkout")
def pro_checkout(request: Request):
    """Redirects to a CREEM checkout for Candor Pro."""
    try:
        url = billing.create_checkout(str(request.url_for("pro_return")))
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"CREEM: {e}")
    return RedirectResponse(url, status_code=303)


@app.get("/api/pro/return", name="pro_return")
def pro_return(checkout_id: str | None = None):
    """CREEM sends the buyer here; the checkout is re-fetched from CREEM before Pro is granted."""
    tok = billing.redeem(checkout_id) if checkout_id else None
    return RedirectResponse(f"/?pro={tok}" if tok else "/?pro=failed", status_code=303)


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "provider": config.SOURCE_PROVIDER, "embedding": config.EMBEDDING_BACKEND}


app.mount("/", StaticFiles(directory=config.ROOT / "web", html=True), name="web")
