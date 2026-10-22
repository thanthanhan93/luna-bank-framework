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
- **Ranking:** RRF `1/(60+rank)` over FTS5 and cosine lists; brute-force cosine (note score = best chunk; floor 0.43 filters semantic-only hits only, as a noise filter, not a no-match guard: positives p5 0.433 vs negatives p90 0.481; a note matched by FTS is never dropped by it). Embed time capped at 5 s per call (`BANK_EMBED_BUDGET_MS`), remainder embedded on later calls; `bank search --index` embeds everything. In a query with accented words, a lowercase ASCII word shaped like a Vietnamese syllable counts as Vietnamese and is dropped from FTS unless it is on a small tech-word allowlist (git ui map api tag log app bot cli bin top pin hit chat sem); a pure-Vietnamese query skips the FTS list in hybrid. No ANN, no npm deps.
- **Output:** default k 5. `path<TAB>via<TAB>strength<TAB>summary` (strength `cos=` when via includes sem, `bm25=` when via is fts; `# no matches` when empty) plus `  > snippet`; `--json` adds `cos`, `bm25`, `mode`, `status`; degraded runs print `# mode: ...` first. Exit 0 on usage error, 2 on unexpected error.
- **Ollama down:** FTS5 only, warning on stderr, exit 0.
- **Known weak spots from the trial to cover in the eval:** exact ids (SHA, paths) and fusion when one list misses (`advocate-hybrid.md`: rg lane or id routing, score gating; not built there).

## Eval results
Live run on `~/bank`, k 5, ollama bge-m3.
Reproduce: `node eval/search.mjs --queries eval/<set>.jsonl`.

Tuning set, 45 queries (42 with an answer):

| mode | recall@5 | hit@1 | MRR |
|---|---|---|---|
| rg | 75% | 50% | 0.62 |
| fts | 90% | 74% | 0.83 |
| sem | 87% | 79% | 0.85 |
| hybrid | 93% | 86% | 0.90 |

Holdout set, 25 queries (22 with an answer):

| mode | recall@5 | hit@1 | MRR |
|---|---|---|---|
| rg | 89% | 68% | 0.77 |
| fts | 91% | 86% | 0.88 |
| sem | 86% | 82% | 0.84 |
| hybrid | 93% | 82% | 0.88 |

Xlang set, 25 true cross-language queries (22 with an answer):

| mode | recall@5 | hit@1 | MRR |
|---|---|---|---|
| rg | 5% | 5% | 0.05 |
| fts | 14% | 0% | 0.04 |
| sem | 82% | 64% | 0.72 |
| hybrid | 82% | 64% | 0.72 |

Caveats:
- The tuning set was seen while tuning (the syllable rule, MIN_COS 0.43, the ASCII rule), so only the holdout and xlang sets are blind.
- On the holdout set, the recall gain over rg is small (about 93 vs 89), and fts alone ties or beats hybrid on hit@1, so the embeddings mostly pay off on Vietnamese queries.
- On xlang, rg and fts are near 0 and hybrid equals sem.
- n is small (22-42 queries with an answer per set), so one query is 2.4-4.5 points.
- Known tradeoff: lowercase English words shaped like Vietnamese syllables and not on the allowlist are dropped from FTS in accented queries.
- With no answer in the bank, hybrid still returns sem hits; the agent must judge them by `via` and strength.

Agent-lookup check: phrase-style `rg -il` returned 0 files on 4 of 5 realistic lookups, while `bank search` returned relevant notes.

Gate verdict: the proposal's own gate is "recall not above rg: park".
Recall is above rg on all 3 sets, so the gate passes.
Next spec step: swap `rg -i` in the protocol / INDEX header for `bank search`, pending user review.

## Spec edits pending
- `docs/spec/memory/roadmap.md`: FTS5 and semantic sections point here; trigger overridden.
- `docs/spec/memory/protocol.md`: swap `rg -i <terms>` for `bank search <terms>` after the eval.
- `docs/adr/0032-memory-bank.md`: retrieval line (gated on ~1000 notes) gets "amended by this proposal".

## What would change this
Eval shows `bank search` recall not above the `rg` baseline: park the code, keep `rg`.

## Follow-ups
- Run `bank search --index` once after setup or after bulk note imports. Session-start hook indexing was rejected because of the per-session latency.
