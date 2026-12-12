# search eval

Scores `bin/feature/search.mjs` modes (`fts`, `sem`, `hybrid`) against an `rg` baseline (query words >=3 chars, files ranked by words matched) without a model.

## Usage

- Via unified runner:
  - Baseline: `node eval/run.mjs search`
  - Compare (`origin/main` vs branch): `node eval/run.mjs search --mode compare`
- Direct harness:
  - `node eval/suites/search/search.mjs [--k 5] [--bank DIR] [--queries FILE]... [--json [FILE]] [--fails] [--old] [--new]`
  - Without `--queries`, runs every query file listed in `suite.mjs` (`queryFileNames`, 101 queries); `--queries` is repeatable, replaces that default and runs all given files together.
  - `--fails` lists hybrid misses.

## Query files

- `search-queries.jsonl` (25 queries): general queries (`q`, `expected` paths, `lang`, `kind`, `origin`).
- `search-queries-entity.jsonl` (16 queries): `kind: entity`, `origin: overview` — entity-recall queries (alias, remote repo, dataset or DAG name) that must rank the project `knowledge/<p>/overview.md` in the top `k`.
- `search-queries-holdout.jsonl` (17 queries): holdout queries (`mixed`, etc.) sourced from transcripts.
- `search-queries-xlang.jsonl` (14 queries): `kind: cross-lang` — Vietnamese queries targeting English notes.

## Metrics and tests

- Metrics: `recall@k`, `hit@1`, `MRR` over queries with expected notes; queries with `expected: []` only count results returned. Broken down by `kind` and `lang`.
- `sem` and `hybrid` show `n/a (no embeddings)` for queries where ollama was unreachable (per query; only the `"embeddings unavailable"` warning counts).
- Unit test: `eval/suites/search/search-eval.test.mjs`.

## Baseline

No baseline recorded yet.
