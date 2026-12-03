"""Web sources. ``get_source()`` picks the provider from SOURCE_PROVIDER."""
from __future__ import annotations

from candorr import config
from candorr.sources.base import Doc, Query, Source


def get_source(name: str | None = None) -> Source:
    name = (name or config.SOURCE_PROVIDER).lower()
    if name == "keenable":
        from candorr.sources.keenable import KeenableSource
        return KeenableSource()
    if name in ("contextdev", "context.dev", "context"):
        from candorr.sources.contextdev import ContextDevSource
        return ContextDevSource()
    raise ValueError(f"Unknown SOURCE_PROVIDER {name!r}")


__all__ = ["Doc", "Query", "Source", "get_source"]
