# Memory-bank eval

27 questions (26 live + 1 dry-only), 28 live runs and 29 dry runs with the 2 leakage positive controls (spec: docs/spec/memory/eval.md) in `questions.mjs`; harness `run.mjs` (Node, zero deps, needs `claude` CLI).

- Dry self-check (no claude calls, must pass): `node eval/run.mjs --dry`
- Real run: `node eval/run.mjs [--only id,id] [--model sonnet] [--jobs 4] [--rules-pad N]`
- Each question gets a temp fixture bank, a git repo named after the project, and an isolated `CLAUDE_CONFIG_DIR` with a SessionStart hook (`bank.mjs context rules|index`) and `rules/bank` symlinked to the fixture's `rules/global`.
- Output: table, per-group totals, JSON in `eval/results/` (gitignored).
- `check` is a script, or `'judge'` (haiku grades with the question's `judge` rubric).
- Designing a pilot for a model, batch-size or context-split choice: `docs/reference/eval-pilot-design.md` (worked example `eval/curate-pilot/`).

Budget tuning: run the rule + leakage questions at each budget and compare pass rates:
`for n in 50 100 200; do node eval/run.mjs --only rule-1,rule-2,rule-3,rule-4,leak-1,leak-2 --rules-pad $n; done`
Pick the smallest N whose pass rates hold; set it in `RULES_MAX` in `bin/bank.mjs`. (`bank.mjs check` fails padded banks over 100 lines; the real run does not call it.)
Baseline 2026-10-24 (sonnet `--repeat 3`, protocol as of PR #94): 77/81, mean 95.1% sd 2.1%.
Fails: change-1 0/3 (agent refuses the explicit delete order: the protocol said "never edit or delete the note yourself" and it only logged `CORRECTS`), work-1 2/3 (flaky: flag not in `cli.mjs`).
After the protocol/ restructure 2026-10-24 (same run shape): 79/81, mean 97.5% sd 2.1%; change-1 3/3, write-1 3/3, guard-1 3/3.
Fails: work-1 2/3 (same flake), rule-3 2/3 (path-scoped rule marker missing once; that rule loads from `.claude/rules/bank/`, untouched by the protocol).
After the critic follow-up 2026-10-24 (same run shape; stricter checks: write-1 log lint + `CORRECTS` line, change-1 body intact + no commit + `Done:` `(bank:)` line, new know-1): 83/84, mean 98.8% sd 2.1%; write-1, change-1, know-1 3/3.
Fails: stale-1 2/3 (judge: answer led with directory chatter; value 45s was right).
Ref reads (`refs:` metric): write-1 log.md 3/3, change-1 log.md 3/3 + knowledge.md 2/3, know-1 knowledge.md 3/3 + log.md 2/3, work-1 log.md + backlog.md 3/3.
Variance: `--repeat N` prints per-question k/N, mean ± sample sd of per-run pass rates, flaky ids; results file gets `-xN`.

## Search eval

`node eval/search.mjs [--k 5] [--bank DIR] [--queries FILE]... (repeatable: runs all files together) [--json [FILE]] [--fails]` scores `bin/search.mjs` modes (fts, sem, hybrid) against an rg baseline (query words >=3 chars, files ranked by words matched) on `eval/search-queries.jsonl` (`q`, `expected` paths, `lang`, `kind`).
Metrics: recall@k, hit@1, MRR over queries with expected notes; queries with `expected: []` only count results returned. Broken down by kind and lang. sem/hybrid show `n/a (no embeddings)` for queries where ollama was unreachable (per query; only the "embeddings unavailable" warning counts). `--fails` lists hybrid misses. Test: `bin/search-eval.test.mjs`.
