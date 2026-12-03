"""Keenable prompts: the search objective and the per-page extraction spec."""
from __future__ import annotations

SEARCH_OBJECTIVE = (
    "Find all individual posts and pages across all social media platforms and independent websites "
    "that are related to this idea: {idea}\n\n"
    "Do not deduplicate or group posts—return each post or page as its own separate row. Focus on post "
    "metadata rather than post details, and return a table with these exact columns: Title (post "
    "headline, title, or opening text snippet if untitled), post body, Engagement count (explicit counts "
    "for likes, comments, views, and shares where available; note unavailable metrics as N/A) Platform/ "
    "domain (social platform name or website domain) Date & Timestamp published (exact publication date "
    "and time/timezone if shown, otherwise best available date) Location (most specific location "
    "possible—city, region, country—inferred from the publisher's established location or the poster's "
    "profile/context) Source link (direct URL to the post or page). Output as JSON."
)

OBJECTIVE_MAX = 1000  # Keenable rejects longer objectives
SEARCH_OBJECTIVE_SHORT = (
    "Find all individual posts and pages across all social media platforms and independent websites "
    "that are related to this idea: {idea}\n\nDo not deduplicate or group posts; return each post or "
    "page as its own result. Prefer posts with a title, body, engagement counts, a publication date and "
    "a direct link."
)


def objective_for(idea: str) -> str:
    """The full prompt when it fits Keenable's limit; else its search-relevant part (columns go to EXTRACT)."""
    full = SEARCH_OBJECTIVE.format(idea=idea)
    if len(full) <= OBJECTIVE_MAX:
        return full
    room = OBJECTIVE_MAX - len(SEARCH_OBJECTIVE_SHORT.format(idea=""))
    return SEARCH_OBJECTIVE_SHORT.format(idea=idea[:room].rstrip())


# Same columns, phrased for one page at a time (Keenable /v1/fetch content.prompt).
EXTRACT = (
    "Return JSON for this post or page with these exact keys: title (post headline, title, or opening "
    "text snippet if untitled), body (post body; for long articles the passages that express opinions, "
    "claims or experiences, max 1200 characters), engagement (object with likes, comments, views, shares "
    "as integers where explicitly shown, otherwise \"N/A\"), platform (social platform name or website "
    "domain), published_at (exact publication date and time/timezone if shown, otherwise best available "
    "date, ISO 8601), location (most specific location possible - city, region, country - inferred from "
    "the publisher's established location or the poster's profile/context, else \"N/A\"), url (direct "
    "link). Output only JSON."
)


def idea_of(profile) -> str:
    """The <INPUT> for the search objective, from a startup or topic profile."""
    if profile.mode == "topic":
        return profile.name + (f" ({profile.one_liner})" if profile.one_liner else "")
    parts = [f"{profile.name}: {profile.one_liner}" if profile.one_liner else profile.name]
    if profile.competitors:
        parts.append("competitors " + ", ".join(profile.competitors))
    if profile.tech:
        parts.append("built on " + ", ".join(profile.tech))
    return "; ".join(parts)
