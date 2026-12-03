"""FastAPI: start a report in the background, poll it, fetch it.

    uvicorn candorr.api:app --port 8000 --workers 1
"""
from __future__ import annotations

import json
import logging
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from candorr import config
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


def _job(rid: str, p: Profile) -> None:
    def progress(msg: str, frac: float) -> None:
        _jobs[rid].update(message=msg, progress=frac)
    try:
        run(p, rid, progress=progress)
        _jobs[rid]["status"] = "done"
    except Exception as e:  # noqa: BLE001
        logging.exception("report %s failed", rid)
        _jobs[rid].update(status="failed", error=str(e))


@app.post("/api/reports")
def create(p: Profile) -> dict:
    rid = uuid.uuid4().hex[:10]
    _jobs[rid] = {"id": rid, "status": "running", "progress": 0.0, "message": "Queued"}
    _pool.submit(_job, rid, p)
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


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "provider": config.SOURCE_PROVIDER, "embedding": config.EMBEDDING_BACKEND}


app.mount("/", StaticFiles(directory=config.ROOT / "web", html=True), name="web")
