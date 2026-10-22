# 0036: Ollama as an optional external tool for note embeddings

- **Status:** accepted 2026-10-21
- **Date:** 2026-10-21
- **Source:** decision of the user 2026-10-21; [proposal](../proposals/2026-10-21-bank-search.md); report `retrieval-options:docs/reports/2026-10-17-retrieval/` (`compare.md`, `external.md`, `advocate-hybrid.md`); `CLAUDE.md` ("external tools the bank uses are an ADR decision")

## Context
`bank search` (hybrid FTS5 + semantic) needs a text embedding model.
Only semantic search fixes cross-language queries (VI query, EN note); FTS5 helps via stemming and diacritics only (`retrieval-spikes.md`).
Local ollama already has `bge-m3` (`retrieval-trials-2026-10-17.md`).

## Decision
- Use ollama running on localhost, endpoint `/api/embed`.
- Model `bge-m3` by default; override with `BANK_EMBED_MODEL`.
- Host from `OLLAMA_HOST`; enforced in code: a non-loopback host (not localhost, 127.0.0.0/8, ::1) gets no request and search falls back to FTS (`# mode: fts-only (OLLAMA_HOST not loopback)`).
- Optional: ollama absent or down means FTS5 only, a stderr warning, exit 0.
- No npm dependency is added; the bank calls ollama over HTTP.

## Consequences
- Setup: the user installs ollama and pulls the model; `bank setup` does not.
- Size: `bge-m3` is 1.2 GB (`retrieval-spikes.md`).
- Latency: ~25 ms query embed, 80-110 ms per RRF query warm; cold index of 1010 notes took 15 s, incremental after (`advocate-hybrid.md`). First call after idle loads the model (seconds).
- Network: localhost only; note text never leaves the machine.
- Changing the model re-embeds all notes; vectors store the model name to detect it.
- Notes are chunked by markdown heading (fallback 2000-char windows); tiny sections merge into the previous one; each chunk is embedded whole and a note scores as its best chunk.
- Semantic-only hits below cosine 0.43 are dropped (`MIN_COS`); a note matched by FTS is never dropped by it. This is a noise filter, not a no-match guard: its calibration does not separate negatives (positives p5 0.433, negatives p90 0.481), so nonsense queries can still return hits. Embedding time is capped per call (5 s, `BANK_EMBED_BUDGET_MS`); the rest is embedded on later calls.
- Each hit carries provenance (`via` fts|sem|fts+sem, raw `cos`, raw `bm25`, snippet). Degraded runs (FTS fallback, partial index) print `# mode: ...` first (fallback line `# mode: fts-only (embeddings unavailable: <reason>)`) on stdout. `bank search --index` builds the full index with no embed budget.
- Zero-npm-deps rule holds; ollama is a soft runtime dependency (`advocate-hybrid.md`).

Sessions with different `BANK_EMBED_MODEL` re-embed each other's vectors (the last writer wins), so one model per bank is the expected setup.

## Alternatives considered
- **FTS5 only, no embeddings:** no setup, but no cross-language match (VI 0.80 vs rg 0.50 recall@5 on the synthetic spike).
- **qmd (external hybrid CLI):** 6/6 in its trial, 1-3 s per query, cold start 94 s, 2.3 GB models, MIT, one maintainer, VI untested (`compare.md`, `external.md`). Adds an npm dependency and a second model stack.
- **LLM retriever (haiku over summaries):** 6/6, 11-56 s per lookup, only sees `summary:` (`compare.md`).
- Cloud embedding API and in-process ONNX: not covered by the report; not evaluated.
