"""Claude calls: structured JSON outputs and the engine's Labeler.

Every call uses ``output_config.format`` (JSON schema from a Pydantic model) and
the server-side refusal fallback (``fallbacks: "default"``); if the beta is
rejected the call is retried without it.
"""
from __future__ import annotations

import json
import logging
import threading
from typing import Sequence, TypeVar

import anthropic
from pydantic import BaseModel

from candorr import config

logger = logging.getLogger(__name__)
T = TypeVar("T", bound=BaseModel)

_client: anthropic.Anthropic | None = None
_lock = threading.Lock()
_use_fallbacks = True
FALLBACK_BETA = "server-side-fallback-2026-07-01"


def client() -> anthropic.Anthropic:
    global _client
    with _lock:
        if _client is None:
            _client = anthropic.Anthropic(max_retries=4)
        return _client


def _strict(schema: dict) -> dict:
    """Structured outputs need additionalProperties: false and every property required."""
    if isinstance(schema, dict):
        if schema.get("type") == "object" and "properties" in schema:
            schema["additionalProperties"] = False
            schema["required"] = list(schema["properties"])
        # drop schema metadata, but never a *property* that happens to be named "title"
        if isinstance(schema.get("title"), str):
            schema.pop("title")
        schema.pop("default", None)
        for v in schema.values():
            if isinstance(v, dict):
                _strict(v)
            elif isinstance(v, list):
                for x in v:
                    _strict(x)
    return schema


def ask(prompt: str, schema: type[T], *, effort: str = "low", system: str | None = None,
        max_tokens: int = 16000, attempts: int = 3) -> T | None:
    """One structured call, retried on dropped streams. Returns None on refusal/failure."""
    import time
    for i in range(attempts):
        try:
            return _ask(prompt, schema, effort=effort, system=system, max_tokens=max_tokens)
        except (anthropic.APIConnectionError, *httpx_errors()) as e:
            logger.warning("Claude stream failed (attempt %d/%d): %s", i + 1, attempts, e)
            time.sleep(2 * (i + 1))
    return None


def httpx_errors():
    import httpx
    try:
        import httpx2  # the SDK may vendor its own transport
        return (httpx.HTTPError, httpx2.HTTPError)
    except Exception:  # noqa: BLE001
        return (httpx.HTTPError,)


def _ask(prompt: str, schema: type[T], *, effort: str, system: str | None, max_tokens: int) -> T | None:
    global _use_fallbacks
    fmt = {"type": "json_schema", "schema": _strict(schema.model_json_schema())}
    kwargs = dict(
        model=config.CLAUDE_MODEL,
        max_tokens=max_tokens,
        messages=[{"role": "user", "content": prompt}],
        output_config={"effort": effort, "format": fmt},
    )
    if system:
        kwargs["system"] = system
    c = client()
    try:
        if _use_fallbacks:
            try:
                with c.beta.messages.stream(betas=[FALLBACK_BETA], fallbacks="default", **kwargs) as st:
                    resp = st.get_final_message()
            except anthropic.BadRequestError as e:
                if "fallback" not in str(e).lower():
                    raise
                logger.warning("Server-side fallbacks rejected; continuing without: %s", e)
                _use_fallbacks = False
                with c.messages.stream(**kwargs) as st:
                    resp = st.get_final_message()
        else:
            with c.messages.stream(**kwargs) as st:
                resp = st.get_final_message()
    except anthropic.APIStatusError as e:
        logger.error("Claude call failed: %s", e)
        return None
    if resp.stop_reason == "refusal":
        logger.warning("Claude refused: %s", getattr(resp, "stop_details", None))
        return None
    text = "".join(b.text for b in resp.content if getattr(b, "type", "") == "text")
    try:
        return schema.model_validate(json.loads(text))
    except Exception as e:  # truncated / invalid
        logger.error("Unparseable Claude output (%s): %.200s", e, text)
        return None


class _Label(BaseModel):
    label: str


class ClaudeLabeler:
    """Labeler protocol for narrative.spatial_engine (short labels only)."""

    def label_narrative(self, texts: Sequence[str]) -> str | None:
        joined = "\n".join(f"- {t[:400]}" for t in texts)
        r = ask(
            "These web/social mentions were clustered together because they express the same "
            "narrative. Give the shared opinion or claim as a 3-6 word label (e.g. 'Pricing too "
            f"steep for startups').\n\n{joined}", _Label)
        return r.label if r else None

    def label_topic(self, narrative_labels: Sequence[str]) -> str | None:
        r = ask(
            "These narratives belong to one market topic: "
            f"{'; '.join(narrative_labels)}. Name the overarching topic in 1-3 words.", _Label)
        return r.label if r else None
