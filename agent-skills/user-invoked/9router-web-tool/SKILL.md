---
name: 9router-web-tool
description: Unified web search and URL fetch via 9Router. Dispatches web search to 9router-web-search and URL extraction or page reading to 9router-web-fetch.
---

# 9router-web-tool

Entry point for web operations via 9Router (`POST $NINEROUTER_URL`).

## Routing

- **Search queries** (find pages, discover articles, search public posts): dispatch to `9router-web-search`.
- **Fetch URLs** (extract content, convert URL to markdown, scrape article text): dispatch to `9router-web-fetch`.

## Fallback Combos

9Router provides preconfigured provider chains (`owned_by: "combo"`) with automatic fallback:

| Task | Endpoint | Default model / combo |
|---|---|---|
| Search | `POST $NINEROUTER_URL/v1/search` | `search-combo` (chains Tavily, Exa, Brave, Serper, etc.) |
| Fetch | `POST $NINEROUTER_URL/v1/web/fetch` | `fetch-combo` (chains Firecrawl, Jina Reader, Tavily Extract, Exa) |

## Search-then-fetch workflow

1. Call `9router-web-search` with `model: "search-combo"` and query.
2. Pick relevant result URLs.
3. Call `9router-web-fetch` with `model: "fetch-combo"` and `url` to extract full page markdown.
