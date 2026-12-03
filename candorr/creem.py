"""CREEM demand smoke-tests: opportunity -> sandbox product -> checkouts -> verified paid count.

A keyless 7-day test sandbox is created on first use (POST /v1/sandboxes) and cached in
data/creem.json, unless CREEM_API_KEY is set. Payments are verified by fetching the checkout
(GET /v1/checkouts?checkout_id=) when the buyer is redirected back, so no public webhook URL is
needed locally; /api/creem/webhook also accepts signed webhooks when deployed.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import logging
import threading
import uuid
from datetime import datetime, timezone

import httpx

from candorr import config

logger = logging.getLogger(__name__)
BASE = config.env("CREEM_API_BASE", "https://test-api.creem.io/v1")
STATE = config.DATA / "creem.json"
_lock = threading.Lock()


def _state() -> dict:
    return json.loads(STATE.read_text()) if STATE.exists() else {"products": {}, "paid": {}}


def _save(s: dict) -> None:
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(s, indent=1))


def _headers(key: str | None = None) -> dict:
    h = {"User-Agent": config.USER_AGENT, "Content-Type": "application/json"}
    if key:
        h["x-api-key"] = key
    return h


def api_key() -> str:
    if k := config.env("CREEM_API_KEY"):
        return k
    with _lock:
        s = _state()
        exp = s.get("sandbox", {}).get("expiresAt")
        if exp and datetime.fromisoformat(exp.replace("Z", "+00:00")) > datetime.now(timezone.utc):
            return s["sandbox"]["apiKey"]
        r = httpx.post(f"{BASE}/sandboxes", headers=_headers(), json={}, timeout=60)
        r.raise_for_status()
        s["sandbox"] = r.json()
        s["products"] = {}  # products belong to the old sandbox
        _save(s)
        logger.info("Created CREEM sandbox %s", s["sandbox"].get("storeId"))
        return s["sandbox"]["apiKey"]


def _key(report_id: str, opp_id: int) -> str:
    return f"{report_id}:{opp_id}"


def ensure_product(report_id: str, opp: dict) -> str:
    """Create (once) the CREEM product for an opportunity's smoke test; returns product id."""
    k = _key(report_id, opp["id"])
    key = api_key()
    with _lock:
        s = _state()
        if k in s["products"]:
            return s["products"][k]
    st = opp["smoke_test"]
    body = {"name": st["product_name"][:100], "description": st["description"][:500],
            "price": max(100, int(st["price_cents"])), "currency": st["currency"],
            "billing_type": st["billing_type"], "tax_category": "saas"}
    if st["billing_type"] == "recurring":
        body["billing_period"] = "every-month"
    r = httpx.post(f"{BASE}/products", headers=_headers(key), json=body, timeout=60)
    if r.status_code >= 400:
        raise RuntimeError(f"CREEM product: {r.status_code} {r.text[:300]}")
    pid = r.json()["id"]
    with _lock:
        s = _state()
        s["products"][k] = pid
        _save(s)
    return pid


def create_checkout(report_id: str, opp: dict, success_url: str) -> dict:
    pid = ensure_product(report_id, opp)
    body = {"product_id": pid, "request_id": uuid.uuid4().hex, "success_url": success_url,
            "metadata": {"report_id": report_id, "opportunity_id": str(opp["id"])}}
    r = httpx.post(f"{BASE}/checkouts", headers=_headers(api_key()), json=body, timeout=60)
    if r.status_code >= 400:
        raise RuntimeError(f"CREEM checkout: {r.status_code} {r.text[:300]}")
    return r.json()


def verify_checkout(checkout_id: str) -> dict | None:
    """Fetch the checkout from CREEM; record it if completed. Returns {report_id, opportunity_id}."""
    r = httpx.get(f"{BASE}/checkouts", headers=_headers(api_key()), params={"checkout_id": checkout_id}, timeout=60)
    if r.status_code >= 400:
        return None
    c = r.json()
    meta = c.get("metadata") or {}
    if c.get("status") == "completed" and meta.get("report_id"):
        _record(meta["report_id"], meta["opportunity_id"], checkout_id, c.get("order", {}))
    return meta | {"status": c.get("status")}


def _record(report_id: str, opp_id: str, checkout_id: str, order) -> None:
    k = _key(report_id, int(opp_id))
    with _lock:
        s = _state()
        paid = s["paid"].setdefault(k, {})
        if checkout_id not in paid:
            amount = order.get("amount") if isinstance(order, dict) else None
            paid[checkout_id] = {"at": datetime.now(timezone.utc).isoformat(), "amount": amount}
            _save(s)


def handle_webhook(raw: bytes, signature: str | None) -> bool:
    secret = config.env("CREEM_WEBHOOK_SECRET")
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, signature):
        return False
    ev = json.loads(raw)
    if ev.get("eventType") == "checkout.completed":
        obj = ev.get("object", {})
        meta = obj.get("metadata") or {}
        if meta.get("report_id"):
            _record(meta["report_id"], meta["opportunity_id"], obj.get("id", ev.get("id")), obj.get("order", {}))
    return True


def validation_status(report_id: str) -> dict[int, dict]:
    s = _state()
    out = {}
    for k, pid in s["products"].items():
        rid, oid = k.rsplit(":", 1)
        if rid == report_id:
            paid = s["paid"].get(k, {})
            out[int(oid)] = {"product_id": pid, "paid": len(paid)}
    for k, paid in s["paid"].items():
        rid, oid = k.rsplit(":", 1)
        if rid == report_id and int(oid) not in out:
            out[int(oid)] = {"product_id": None, "paid": len(paid)}
    return out
