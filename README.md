<h1 align="center">Candor</h1>

<p align="center"><b>Know what the market is saying about you, your competitors and your tech.</b></p>

<p align="center">
  <a href="https://86.38.182.55.compute.verda.run"><b>Live app</b></a> ·
  <a href="https://86.38.182.55.compute.verda.run/?report=candor-demo#results">Sample report</a> ·
  <a href="#technical-implementation">How it works</a>
</p>

<p align="center"><img src="docs/screenshots/results-insights.png" alt="A Candor report: the big picture, evidence-backed insights and KPIs" width="900"></p>

## What Candor does

Early-stage founders make their biggest decisions (what to build next, who to sell to, when to pivot) with almost no view of the market conversation. They read a few tweets, a competitor's changelog and whatever an investor forwarded. Enterprise listening tools cost tens of thousands of dollars a year, and their main output is a dashboard of mention counts.

**Candor turns the open web into a market briefing in two to four minutes:**

1. **Tell it who you are.** Paste your website. Candor reads it and fills in your one-liner, customers, competitors and the technologies you build on; you can edit any of them. Or switch to **Any topic** to map a debate such as "AI coding agents" or "heat pumps".
2. **It finds the conversation.** Hundreds to over a thousand posts and pages from X, Instagram, news sites, blogs, forums and review sites about you, your competitors and your market, each with its date, engagement and location.
3. **It finds the narratives.** Our clustering algorithm groups what people say *by meaning*, not keywords. The result is 30–40 narratives such as *"Sprout Social's per-seat pricing is expensive"* or *"ChatGPT replaces competitor-research tools"*, each with size, momentum, stance, engagement and where it started.
4. **It tells you what it means.** Claude reads the narratives and writes the big picture plus specific, evidence-linked insights: what people want, what they complain about, how competitors are perceived, rising trends and risks.

Every number on the page is clickable, and every insight links to its narratives and the posts behind them. Nothing is a black box.

**Pricing (through CREEM).** The free plan runs 15 search prompts and returns 3 insights per report. **Candor Pro** ($19/month) runs 40 search prompts and returns up to 10 insights on every future report. That means more of the conversation found and a deeper briefing.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/start.png" alt="Start screen: paste your startup or a topic"></td>
<td width="50%"><img src="docs/screenshots/narratives.png" alt="Narrative growth over time and the narrative ranking"></td>
</tr>
<tr>
<td align="center"><sub>Paste your website, or switch to any topic</sub></td>
<td align="center"><sub>Narratives over time; click one to see its spread path, locations and top posts</sub></td>
</tr>
</table>

---

## Technical implementation

```mermaid
flowchart LR
    U([Founder: URL or topic]) --> P[Profile inference<br/><i>Keenable fetch + Claude</i>]
    P --> Q[Search plan<br/><i>Claude: you / competitors / market</i>]
    Q --> S[Keenable Search<br/><i>prompted objective, site filters</i>]
    S --> F[Keenable Fetch<br/><i>per-page extraction prompt</i>]
    F --> M[Mentions<br/><i>body, engagement, date, location</i>]
    M --> A{{Narrative engine<br/>embed → UMAP → HDBSCAN<br/>→ topics → c-TF-IDF}}
    A --> E[Enrichment<br/><i>momentum, stance, lens, spread</i>]
    E --> C[Claude insights<br/><i>big picture + takeaways</i>]
    C --> R([Interactive report])
    style A fill:#ffe600,stroke:#191919,color:#191919
```

### 1. Keenable: the open web as structured rows

Clustering is only as good as its input, so the hard part is collecting **many short, opinionated, dated items**, not long marketing pages. Keenable lets us ask for exactly that in two calls. We built a provider layer (`candorr/sources/`) on top of it.

**a. Search with intent, not just keywords.** Claude turns the startup profile into about 15 (free) or 40 (Pro) queries across three lenses: **self** (your brand), **competitor** (complaints, pricing, "switched from…") and **market** (pain points, "wish there was…", trends). Each query goes to `POST /v1/search` with:

| Parameter | Why |
|---|---|
| `objective` | Our "find all individual posts and pages across social media and independent websites related to this idea… do not deduplicate or group" prompt, with the startup filled in. It steers ranking toward individual posts instead of vendor landing pages. The full prompt is sent when it fits Keenable's 1,000-character limit; otherwise we send its search-relevant part. |
| `site: x.com` + `mode: realtime` | Opinion-phrased variants of each query, so we get fresh tweets rather than profiles. |
| `site: instagram.com` | Brand-level queries for you and your competitors. |
| `exclude_domains` | Drops platforms Keenable doesn't index well, so they don't dilute the sample. |

Results are deduplicated by canonical URL, and X marketing subdomains and profile pages are filtered out (`candorr/collect.py`).

**b. Fetch every result as a structured row.** Each URL then goes through `POST /v1/fetch` with our column specification as the extraction `prompt` (`candorr/prompts.py`). Keenable returns per-page JSON:

```json
{ "title": "This free tool shows what ChatGPT tells people about your business…",
  "body": "…It checks how ChatGPT, Claude, Gemini and Perplexity talk about you…",
  "engagement": { "likes": 25, "comments": 4, "views": 3291, "shares": 5 },
  "platform": "X", "published_at": "2026-12-02T16:57:03Z", "location": "N/A", "url": "https://x.com/…" }
```

This is what makes the algorithm work. Each row has **clean body text to embed** (not navigation or boilerplate), a **date** for momentum and growth charts, **engagement** to weight narratives and rank sources, and a **location** for "where" in each narrative. Batches of 10 run in parallel, and results are matched back by position because Keenable normalises URLs.

**Measured.** Same startup, same 47 queries, plain keyword search versus our prompted search and extraction. Claude blind-graded 60 random sources from each run:

| | Keyword search + snippets | **Prompted search + extraction** |
|---|---|---|
| Useful sources (specific opinion, complaint, experience or data point) | 33% | **40%** |
| Off-topic or boilerplate | 20% | **13%** |
| Sources with engagement counts | 0 | **97** |
| Sources with a location | 0 | **122** |
| Sources with a publish date | 788 | **851** |

**Built to be swapped.** `Source` is a protocol. `SOURCE_PROVIDER=contextdev` switches collection to context.dev with no change downstream, and `SEARCH_OBJECTIVE=0` / `EXTRACT_PAGES=0` turn each Keenable feature off for comparisons.

### 2. The narrative engine

A narrative is a claim many people make in different words. Keyword grouping can't find it: "Sprout is a rip-off per seat" and "we left Sprout because every new teammate cost $249" share almost no words. We find narratives geometrically.

```mermaid
flowchart TB
    subgraph Embed["1 · Meaning as vectors"]
      T[~1,000 mention texts] --> V[Sentence embeddings<br/>MiniLM-L6 384-d, or Gemini 768-d<br/>L2-normalised]
    end
    subgraph Reduce["2 · Make density visible"]
      V --> UM[UMAP → 5-d, cosine<br/>n_neighbors ≈ n/20, min_dist 0]
    end
    subgraph Cluster["3 · Narratives"]
      UM --> HD[HDBSCAN, leaf selection<br/>min_cluster_size ≈ n/100]
      HD --> N1[Narrative 1]
      HD --> N2[Narrative 2]
      HD --> Nk[…]
      HD --> NO[Noise: no narrative]
    end
    subgraph Group["4 · Narrative groups"]
      N1 & N2 & Nk --> CE[Centroids] --> AG[Agglomerative, average linkage<br/>cosine distance ≤ 0.45]
    end
    subgraph Describe["5 · Describe"]
      AG --> KW[c-TF-IDF keywords per cluster]
      AG --> REP[8 representatives nearest the centroid,<br/>near-duplicates skipped]
      KW & REP --> CL[Claude: label · summary · stance · signal type]
    end
```

1. **Embed.** Each mention's body becomes a unit vector, so cosine similarity measures shared meaning.
2. **Reduce.** UMAP keeps local neighbourhoods and drops to 5 dimensions, where density-based clustering works well. (HDBSCAN struggles in 384 dimensions.)
3. **Cluster.** HDBSCAN finds dense regions of any shape and labels outliers as noise instead of forcing them into a cluster. A lone off-topic post can't create a fake narrative, and typically only 14–21% of sources are left unclustered. Parameters scale with corpus size; leaf selection favours fine-grained narratives.
4. **Group.** Narrative centroids are clustered again with average linkage into 5–10 groups, which become the series on the growth chart. We tried DBSCAN here, but its single linkage chain-merged unrelated narratives into one giant topic.
5. **Describe.** c-TF-IDF (the BERTopic idea of TF-IDF over whole classes) gives each cluster its distinctive words. The 8 mentions nearest its centroid, with near-duplicates skipped so copy-pasted text can't dominate, go to Claude with the keywords. Claude returns a label, a two-sentence summary, the stance (positive, negative, mixed or neutral) and the signal type (demand, complaint, praise, trend, comparison or news) as schema-validated JSON.

**Enrichment** turns clusters into decisions (`candorr/analyze.py`):

- **Momentum.** A narrative's share of mentions from the last 30 days is compared with the whole corpus's share. Above 1.3× is *rising*, below 0.6× is *fading*. Comparing against the corpus corrects for search engines' bias toward recent pages.
- **Lens mix.** How much of a narrative is about *you*, your *competitors* or the *market*, plus which companies it names.
- **Engagement and locations,** summed from the extracted rows.
- **Spread path.** The date the narrative first appeared on each platform, for example "first seen on Forums & reviews, then X 12 days later."

### 3. Claude: from narratives to insights

Claude (`claude-opus-5-5`, Anthropic SDK) is used at four points. Every call uses **structured outputs** (a JSON schema generated from Pydantic models), so there's no free-text parsing:

| Step | Effort | Output |
|---|---|---|
| Profile inference | low | name, one-liner, customers, competitors, technologies |
| Search plan | low | lensed queries, flagged for social phrasing |
| Narrative cards (parallel) | low | label, summary, stance, signal |
| Insights | high | big picture + 3 (free) or up to 10 (Pro) takeaways, each citing narrative ids and source URLs |

The insights prompt tells Claude to weigh size, engagement and momentum, and to *describe what the evidence shows*, without inventing products or prices. Calls stream (insights can be long), retry on dropped connections, and use Anthropic's server-side refusal fallback. If a narrative card fails, it falls back to its c-TF-IDF keywords, so one failed call can't sink a report.

### 4. Payments: CREEM

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as Candor API
    participant C as CREEM
    B->>A: GET /api/pro/checkout
    A->>C: create checkout (Candor Pro, $19/mo)
    A-->>B: 303 → CREEM-hosted checkout
    B->>C: pays
    C-->>B: redirect /api/pro/return?checkout_id=…
    B->>A: GET /api/pro/return
    A->>C: GET /v1/checkouts (verify completed)
    A-->>B: Pro token → localStorage
    B->>A: POST /api/reports + X-Candor-Pro
    A->>C: subscription still active? (cached 1h)
    A-->>B: Pro report: 40 prompts, up to 10 insights
```

We never trust the redirect alone: the checkout is re-fetched from CREEM before Pro is granted, and active subscriptions are re-checked hourly. In test mode the app creates its own CREEM sandbox on first use, so it needs no keys or dashboard. Price and limits are environment variables.

### 5. The interface

A single static page (Chart.js, no build step) served by the API:

- **Search screen:** profile inference with editable fields, live progress for each pipeline step, and your past searches, which stay in your browser (`localStorage`) and never on our server.
- **Report:** the headline is Claude's big picture, followed by insight cards linked to their narratives, KPIs, a growth chart you can drag to filter dates, a narrative panel (spread path, locations, key terms, narratives in the group, top posts by engagement), and a searchable, sortable reference table with every source.
- Every view cross-filters (narrative × platform × date range), with light and dark themes and a phone layout.

<p align="center"><img src="docs/screenshots/references.png" alt="References: every source behind the numbers, sorted by engagement" width="820"></p>

---

## Engineering notes

- **Resumable pipeline.** Each step (queries, collected docs, embeddings, report) is cached per report in `data/reports/<id>/`, so a rerun skips finished steps. That made it cheap to A/B test the Keenable integration on identical inputs.
- **Honest numbers.** Charts are labelled as *sources found*, not "mentions tracked". The sample is what search returned, not total volume. Unavailable metrics show as N/A instead of 0.
- **Privacy.** Search history stays in the browser, and the API can't list other users' reports.
- **Tests.** `pytest` covers the clustering engine and the insights step offline, using fake embedders and labelers, so no network or API keys are needed.
- **Deployment you can audit.**
  - Production runs exactly what is on GitHub `main`. `deploy/deploy.sh` refuses to run with uncommitted or unpushed changes, then pulls on the server, installs dependencies, restarts and health-checks.
  - The systemd unit and nginx sites are *linked from the repo*. Certbot runs in webroot mode, so it never edits configuration. The only file written by hand is `.env`.
  - HTTPS is served by Let's Encrypt with automatic renewal, and HTTP redirects to it.
  - SSH accepts a single key, with passwords disabled.

### Stack

| Layer | Tools |
|---|---|
| Web data | **Keenable** Search + Fetch (prompted search and extraction); context.dev as a drop-in fallback |
| Embeddings | sentence-transformers MiniLM-L6 (CPU), or Google Gemini embeddings |
| Clustering | UMAP · HDBSCAN · agglomerative clustering · c-TF-IDF (scikit-learn) |
| Language model | **Claude** (Anthropic API, structured outputs) |
| Payments | **CREEM** (checkout, subscription verification) |
| Backend | Python 3.12, FastAPI, Pydantic |
| Frontend | Static HTML + Chart.js |
| Hosting | Verda VM, nginx, systemd, Let's Encrypt |

### Run it locally

```bash
uv venv -p 3.12 .venv
uv pip install -p .venv torch --index-url https://download.pytorch.org/whl/cpu
uv pip install -p .venv -r requirements.txt
cp .env.example .env            # ANTHROPIC_API_KEY, KEENABLE_API_KEY (optional: keyless works, rate-limited)
PYTHONPATH=. .venv/bin/uvicorn candorr.api:app --port 8000   # → http://localhost:8000
```

- One report from the command line: `PYTHONPATH=. .venv/bin/python -m candorr.cli --name "Acme" --competitors "A,B" --tech "x,y"`. Add `--no-objective --no-extract` for the plain keyword-search pipeline.
- Provider health check: `PYTHONPATH=. .venv/bin/python -m candorr.smoke`
- Tests: `PYTHONPATH=. .venv/bin/python -m pytest`
- Deploy: `deploy/deploy.sh` (add `--env` to send `.env`). First-time server setup is `deploy/setup.sh`, then `deploy/https.sh`.

### Repository map

| Path | What |
|---|---|
| `candorr/sources/` | Keenable and context.dev providers behind one `Source` protocol |
| `candorr/prompts.py` | The Keenable search objective and the per-page extraction prompt |
| `candorr/queries.py` | Profile inference and the lensed search plan |
| `candorr/collect.py`, `enrich.py`, `mentions.py` | Collection, extraction into rows, mentions |
| `narrative/` | The narrative engine: embeddings, UMAP, HDBSCAN, topic grouping, c-TF-IDF |
| `candorr/analyze.py` | Orchestration, enrichment (momentum, lens, spread, engagement), report assembly |
| `candorr/insights.py`, `llm.py` | Claude insights and the structured-output wrapper |
| `candorr/billing.py`, `api.py` | CREEM Pro plan and the FastAPI app |
| `web/` | The interface (`build.py` assembles `index.html`) |
| `deploy/` | Setup, update, HTTPS, nginx and systemd, all run from the checkout |
| `demo/` | A cached report, so the sample works even with every API offline |

The narrative engine in `narrative/` is adapted from **Candor**, our earlier Reddit narrative tool. For this hackathon we rebuilt everything around it: open-web collection through Keenable, the extraction step, enrichment, Claude insights, CREEM payments, the interface and the deployment.
