# Proposal: build `bank search <terms>`, hybrid FTS5 + semantic (option H)

- **Status:** accepted; spec edits pending (only `docs/map.md` and a roadmap note are edited now).
- **Date:** 2026-10-21
- **Source:** decision of the user 2026-10-21; option report `retrieval-options:docs/reports/2026-10-17-retrieval/compare.md` (branch `retrieval-options`); bank notes `knowledge/luna-bank-framework/retrieval-spikes.md`, `retrieval-trials-2026-10-17.md`; tool ADR [0036](../adr/0036-ollama-embeddings.md).

## Problem
`docs/spec/memory/roadmap.md` gates FTS5 and semantic search on eval recall failing on real data, or about 1000 notes.
Neither trigger is met: the bank has about 49 notes.
`rg -i` matches VI with diacritics but misses unaccented, NFD, cross-language and paraphrase queries (`retrieval-trials-2026-10-17.md`).
Spikes on synthetic corpora: FTS5 recall@5 VI 0.80 vs rg 0.50; semantic VI 20/20 vs rg 1/20 (upper bound, easy corpus) (`retrieval-spikes.md`).
Option H trial, 6 scenarios: RRF 4/6, with the exact SHA and a fusion case missed; the FTS spike skipped `source:` (`compare.md`, `advocate-hybrid.md`).

## Decisions (user 2026-10-21)
1. **Build H now**, although the roadmap trigger is not met (~49 notes vs ~1000).
2. **Integration only as a `bank search <terms>` subcommand.**
   Later the protocol line `rg -i <terms>` is swapped for it.
   No per-turn hook search.
3. **Eval queries come from real data:** real `rg` lookups mined from transcripts plus the user's VI messages.
   Expected paths are judged against `~/bank/knowledge`.
   File: `eval/search-queries.jsonl`.

## Dissent (main session)
No current retrieval miss needs fixing.
Proof must come from the query set: recall of `bank search` vs the `rg` baseline.
Risk: added complexity and an ollama dependency with no measured gain at 49 notes.
Carried out without relitigating.

## Defaults (chosen by the main session; the user did not object)
- **Storage:** one file `$MEMORY_BANK/.cache/bank.db` (`node:sqlite`): `notes`, an FTS5 table (includes `source:` and `summary:`), `vecs` per (path, chunk) (BLOB Float32Array plus model name, first line of the chunk for sem-only snippets); no schema versioning: a stale cache that fails with "no such column/table" is deleted and rebuilt once; unwritable cache dir falls back to an in-memory index for the call. WAL, `busy_timeout`, `BEGIN IMMEDIATE`; a corrupt cache is deleted and rebuilt.
- **Update:** incremental by content hash.
- **Ranking:** RRF `1/(60+rank)` over FTS5 and cosine lists; brute-force cosine (note score = best chunk; floor 0.43 filters semantic-only hits only, as a noise filter, not a no-match guard: positives p5 0.433 vs negatives p90 0.481; a note matched by FTS is never dropped by it). Embed time capped at 5 s per call (`BANK_EMBED_BUDGET_MS`), remainder embedded on later calls; `bank search --index` embeds everything. Mixed Vietnamese/English queries OR only the ASCII words, no ANN, no npm deps.
- **Output:** default k 5. `path<TAB>via<TAB>score<TAB>summary` plus `  > snippet`; `--json` adds `cos`, `bm25`, `mode`, `status`; degraded runs print `# mode: ...` first. Exit 0 on usage error, 2 on unexpected error.
- **Ollama down:** FTS5 only, warning on stderr, exit 0.
- **Known weak spots from the trial to cover in the eval:** exact ids (SHA, paths) and fusion when one list misses (`advocate-hybrid.md`: rg lane or id routing, score gating; not built there).

## Eval results
pending

## Spec edits pending
- `docs/spec/memory/roadmap.md`: FTS5 and semantic sections point here; trigger overridden.
- `docs/spec/memory/protocol.md`: swap `rg -i <terms>` for `bank search <terms>` after the eval.
- `docs/adr/0032-memory-bank.md`: retrieval line (gated on ~1000 notes) gets "amended by this proposal".

## What would change this
Eval shows `bank search` recall not above the `rg` baseline: park the code, keep `rg`.

## Follow-ups
- Run `bank search --index` once after setup or after bulk note imports. Session-start hook indexing was rejected because of the per-session latency.
