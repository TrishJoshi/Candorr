"""FastAPI: start a report in the background, poll it, fetch it.

    uvicorn candorr.api:app --port 8000 --workers 1
"""
from __future__ import annotations

import json
import logging
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from candorr import config, creem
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


@app.get("/api/reports/{rid}/status")
def status(rid: str) -> dict:
    if rid in _jobs:
        return _jobs[rid]
    if (config.DATA / "reports" / rid / "report.json").exists():
        return {"id": rid, "status": "done", "progress": 1.0}
    raise HTTPException(404, "unknown report")


@app.get("/api/reports/{rid}")
def report(rid: str) -> dict:
    p = config.DATA / "reports" / rid / "report.json"
    if not p.exists():
        raise HTTPException(404, "report not ready")
    return json.loads(p.read_text(encoding="utf-8"))


@app.get("/api/reports")
def list_reports() -> list[dict]:
    out = []
    for d in sorted((config.DATA / "reports").glob("*/report.json"), key=lambda p: -p.stat().st_mtime):
        r = json.loads(d.read_text(encoding="utf-8"))
        out.append({"id": r["id"], "company": r["company"]["name"], "generated_at": r["generated_at"],
                    "stats": r["stats"]})
    return out


class _Infer(BaseModel):
    input: str


@app.post("/api/profile")
def profile(body: _Infer) -> dict:
    """Startup URL or name -> editable profile (name, one-liner, competitors, tech)."""
    if not body.input.strip():
        raise HTTPException(400, "empty input")
    return infer_profile(body.input).model_dump()


def _opp(rid: str, oid: int) -> dict:
    rep = report(rid)
    for o in rep.get("opportunities", []):
        if o["id"] == oid:
            return o
    raise HTTPException(404, "unknown opportunity")


@app.post("/api/reports/{rid}/opportunities/{oid}/validate")
def validate(rid: str, oid: int, request: Request) -> dict:
    """Create the CREEM sandbox product for this opportunity; returns a shareable pre-order link."""
    o = _opp(rid, oid)
    try:
        pid = creem.ensure_product(rid, o)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"CREEM: {e}")
    link = str(request.url_for("checkout", rid=rid, oid=oid))
    return {"product_id": pid, "share_url": link, "paid": creem.validation_status(rid).get(oid, {}).get("paid", 0)}


@app.get("/api/reports/{rid}/opportunities/{oid}/checkout", name="checkout")
def checkout(rid: str, oid: int, request: Request):
    """Shareable link: each visit opens a fresh CREEM checkout for the smoke-test product."""
    o = _opp(rid, oid)
    back = str(request.url_for("creem_return")) + f"?rid={rid}&oid={oid}"
    try:
        c = creem.create_checkout(rid, o, back)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"CREEM: {e}")
    return RedirectResponse(c["checkout_url"], status_code=303)


@app.get("/api/creem/return", name="creem_return")
def creem_return(rid: str, oid: int, checkout_id: str | None = None):
    """CREEM redirects buyers here; the checkout is re-fetched from CREEM before it counts."""
    ok = "0"
    if checkout_id:
        meta = creem.verify_checkout(checkout_id) or {}
        ok = "1" if meta.get("status") == "completed" else "0"
    return RedirectResponse(f"/?paid={ok}&report={rid}&opp={oid}#results", status_code=303)


@app.post("/api/creem/webhook")
async def creem_webhook(request: Request) -> dict:
    raw = await request.body()
    if not creem.handle_webhook(raw, request.headers.get("creem-signature")):
        raise HTTPException(401, "bad signature")
    return {"ok": True}


@app.get("/api/reports/{rid}/validation")
def validation(rid: str) -> dict:
    return {str(k): v for k, v in creem.validation_status(rid).items()}


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "provider": config.SOURCE_PROVIDER, "embedding": config.EMBEDDING_BACKEND}


app.mount("/", StaticFiles(directory=config.ROOT / "web", html=True), name="web")
