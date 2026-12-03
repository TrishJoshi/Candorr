"""Loads .env (real environment variables win) and exposes settings."""
from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"


def _load_env() -> None:
    p = ROOT / ".env"
    if not p.exists():
        return
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.removeprefix("export ").split("=", 1)
            v = v.strip().strip("'\"")
            if v:
                os.environ.setdefault(k.strip(), v)


_load_env()


def env(name: str, default: str = "") -> str:
    return os.environ.get(name, default)


SOURCE_PROVIDER = env("SOURCE_PROVIDER", "keenable")
EMBEDDING_BACKEND = env("EMBEDDING_BACKEND", "gemini")
CLAUDE_MODEL = env("CLAUDE_MODEL", "claude-opus-5-5")
# Send the "find all posts related to this idea" prompt as Keenable's search objective
SEARCH_OBJECTIVE = env("SEARCH_OBJECTIVE", "1") == "1"
# Fetch every result with the column-spec prompt (body, engagement, date, location)
EXTRACT_PAGES = env("EXTRACT_PAGES", "1") == "1"
USER_AGENT = "candorr/0.1 (hackathon prototype)"
# Platforms Keenable doesn't index well; excluded from searches.
EXCLUDE_DOMAINS = ["reddit.com", "facebook.com", "linkedin.com"]
