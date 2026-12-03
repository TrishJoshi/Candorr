"""Candor Pro via CREEM: paid users get more search prompts and more insights on future reports.

Flow: /api/pro/checkout creates a CREEM checkout for the Pro subscription -> the buyer pays on
CREEM -> CREEM redirects to /api/pro/return?checkout_id=... -> we re-fetch that checkout from
CREEM and, if completed, issue an opaque Pro token the browser keeps in localStorage and sends
as X-Candor-Pro. Reports check the token (and, hourly, that the subscription is still active).

A keyless 7-day CREEM test sandbox is created on first use (POST /v1/sandboxes) unless
CREEM_API_KEY is set. State lives in data/billing.json.
"""
from __future__ import annotations

import json
import logging
import secrets
import threading
import time
import uuid
from datetime import datetime, timezone

import httpx

from candorr import config

logger = logging.getLogger(__name__)
BASE = config.env("CREEM_API_BASE", "https://test-api.creem.io/v1")
STATE = config.DATA / "billing.json"
PRICE_CENTS = int(config.env("CREEM_PRO_PRICE_CENTS", "1900"))
TIERS = {
    "free": {"queries": int(config.env("TIER_FREE_QUERIES", "15")), "insights": int(config.env("TIER_FREE_INSIGHTS", "3"))},
    "pro": {"queries": int(config.env("TIER_PRO_QUERIES", "40")), "insights": int(config.env("TIER_PRO_INSIGHTS", "10"))},
}
_lock = threading.Lock()
_active_cache: dict[str, tuple[float, bool]] = {}


def _state() -> dict:
    return json.loads(STATE.read_text()) if STATE.exists() else {"tokens": {}}


def _save(s: dict) -> None:
    STATE.parent.mkdir(parents=True, exist_ok=True)
    tmp = STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(s, indent=1))
    tmp.replace(STATE)


def _headers(key: str | None = None) -> dict:
    h = {"User-Agent": config.USER_AGENT, "Content-Type": "application/json"}
    if key:
        h["x-api-key"] = key
    return h


def _api_key() -> str:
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
        s.pop("product_id", None)  # products belong to the old sandbox
        _save(s)
        logger.info("Created CREEM sandbox %s", s["sandbox"].get("storeId"))
        return s["sandbox"]["apiKey"]


def _product_id() -> str:
    key = _api_key()
    with _lock:
        if pid := _state().get("product_id"):
            return pid
    body = {"name": "Candor Pro", "price": PRICE_CENTS, "currency": "USD", "billing_type": "recurring",
            "billing_period": "every-month", "tax_category": "saas",
            "description": (f"More on every future report: {TIERS['pro']['queries']} search prompts "
                            f"(vs {TIERS['free']['queries']}) and up to {TIERS['pro']['insights']} insights "
                            f"(vs {TIERS['free']['insights']}).")}
    r = httpx.post(f"{BASE}/products", headers=_headers(key), json=body, timeout=60)
    if r.status_code >= 400:
        raise RuntimeError(f"CREEM product: {r.status_code} {r.text[:300]}")
    with _lock:
        s = _state()
        s["product_id"] = r.json()["id"]
        _save(s)
        return s["product_id"]


def create_checkout(success_url: str) -> str:
    """Returns the CREEM-hosted checkout URL for Candor Pro."""
    body = {"product_id": _product_id(), "request_id": uuid.uuid4().hex, "success_url": success_url,
            "metadata": {"plan": "pro"}}
    r = httpx.post(f"{BASE}/checkouts", headers=_headers(_api_key()), json=body, timeout=60)
    if r.status_code >= 400:
        raise RuntimeError(f"CREEM checkout: {r.status_code} {r.text[:300]}")
    return r.json()["checkout_url"]


def _id(v) -> str | None:
    return v.get("id") if isinstance(v, dict) else v


def redeem(checkout_id: str) -> str | None:
    """Verify a completed checkout with CREEM and return its Pro token (same token if repeated)."""
    with _lock:
        for tok, t in _state()["tokens"].items():
            if t["checkout_id"] == checkout_id:
                return tok
    r = httpx.get(f"{BASE}/checkouts", headers=_headers(_api_key()), params={"checkout_id": checkout_id}, timeout=60)
    if r.status_code >= 400:
        return None
    c = r.json()
    if c.get("status") != "completed":
        return None
    tok = secrets.token_urlsafe(24)
    with _lock:
        s = _state()
        s["tokens"][tok] = {"checkout_id": checkout_id, "customer_id": _id(c.get("customer")),
                            "subscription_id": _id(c.get("subscription")), "at": time.time()}
        _save(s)
    return tok


def _subscription_active(sub_id: str | None) -> bool:
    if not sub_id:
        return True
    hit = _active_cache.get(sub_id)
    if hit and time.time() - hit[0] < 3600:
        return hit[1]
    try:
        r = httpx.get(f"{BASE}/subscriptions", headers=_headers(_api_key()),
                      params={"subscription_id": sub_id}, timeout=30)
        ok = r.status_code >= 400 or r.json().get("status") in ("active", "trialing", "paid", "scheduled_cancel")
    except httpx.HTTPError:
        ok = True  # don't downgrade paying users because CREEM is unreachable
    _active_cache[sub_id] = (time.time(), ok)
    return ok


def tier_of(token: str | None) -> str:
    if not token:
        return "free"
    t = _state()["tokens"].get(token)
    return "pro" if t and _subscription_active(t.get("subscription_id")) else "free"


def plan_info(token: str | None) -> dict:
    tier = tier_of(token)
    return {"tier": tier, "limits": TIERS[tier], "tiers": TIERS, "price_cents": PRICE_CENTS, "currency": "USD"}
