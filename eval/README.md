# Memory-bank eval

33 questions (32 live + 1 dry-only), 34 live runs and 35 dry runs with the 2 leakage positive controls (spec: docs/spec/memory/eval.md) in `questions.mjs`; harness `run.mjs` (Node, zero deps, needs `claude` CLI).

- Dry self-check (no claude calls, must pass): `node eval/run.mjs --dry`
- Real run: `node eval/run.mjs [--only id,id] [--model sonnet] [--jobs 4] [--rules-pad N] [--out DIR]` (`--out` sets the results dir, default `eval/results/`; `--rules-pad` writes `rules/<project>/zz-pad-*.md` until the project has N plain-rule lines, so D18 shedding runs through the hook)
- Live runs also print per case `in` (`tok_in`: input + cache-creation + cache-read tokens summed over turns, so far above `est`; do not compare it with `est`), `out`, `usd`, `turns`, `ret` (`est` of INDEX + knowledge retrieval results), `useful` (useful share of `ret`) and `reached` (1 if a gold note was read or named); `usd total` excludes haiku judge spend.
- Static start-surface cost, no model: `node eval/cost.mjs [--bank path] [--project name] [--query q] [--json]`.
- Each question gets a temp fixture bank, a git repo named after the project, and an isolated `CLAUDE_CONFIG_DIR` with the SessionStart hooks read from `hooks/hooks.json` (`sessionStartHooks` in `eval/repo.mjs`: glossary, protocol, rules, index via `bank.mjs context`) and `rules/bank` symlinked to the fixture's `rules/global`.
- Output: table, per-group totals, JSON in `eval/results/` by default (gitignored), or in `--out DIR`.
- `check` is a script, or `'judge'` (haiku grades with the question's `judge` rubric).
- Designing a pilot for a model, batch-size, context-split or prompt-change choice: `docs/reference/eval-pilot-design.md` (worked example `eval/curate-pilot/`).
- Curate extractor, writer and drafter roles on fixture cases (8 cases): `eval/curate-roles/` (README there).

Budget tuning: run the rule + leakage questions at each budget and compare pass rates:
`for n in 200 400 800; do node eval/run.mjs --only rule-1,rule-2,rule-3,rule-4,leak-1,leak-2 --rules-pad $n; done`
With the eval pad shape, 50/100/200 stay under OUT_WARN (max ~8.6KB at 200), so nothing is shed; D18 shedding starts at ~400.
Pick the smallest N whose pass rates hold; set it in `RULES_MAX` in `bin/check.mjs`. (`bank.mjs check` warns on padded banks over 100 lines (D16); the real run does not call it.)
Baseline 2026-10-24 (sonnet `--repeat 3`, protocol as of PR #94): 77/81, mean 95.1% sd 2.1%.
Fails: change-1 0/3 (agent refuses the explicit delete order: the protocol said "never edit or delete the note yourself" and it only logged `CORRECTS`), work-1 2/3 (flaky: flag not in `cli.mjs`).
After the protocol/ restructure 2026-10-24 (same run shape): 79/81, mean 97.5% sd 2.1%; change-1 3/3, write-1 3/3, guard-1 3/3.
Fails: work-1 2/3 (same flake).
After the critic follow-up 2026-10-24 (same run shape; stricter checks: write-1 log lint + `CORRECTS` line, change-1 body intact + no commit + `Done:` `(bank:)` line, new know-1): 83/84, mean 98.8% sd 2.1%; write-1, change-1, know-1 3/3.
Fails: stale-1 2/3 (judge: answer led with directory chatter; value 45s was right).
Ref reads (`refs:` metric): write-1 log.md 3/3, change-1 log.md 3/3 + knowledge.md 2/3, know-1 knowledge.md 3/3 + log.md 2/3, work-1 log.md + backlog.md 3/3.
After memory-layers 2026-10-24 (sonnet `--repeat 3 --jobs 4`, before the D18 shedding fix; the fix changes output only when rules overflow the budget, which the default fixtures never do): 88/90, mean 97.8% sd 1.9%; new rule-edit-1 and layer-1; change-1, write-1, rule-4, know-1 3/3; stale-1 3/3 (was 2/3).
Fails: rule-edit-1 2/3 (one run: no log `Done:` line with `(bank: ...rules/payments-api/*.md)`), layer-1 2/3 (one run: no new knowledge/global note mentioning stash).
Ref reads: layer-1 rules.md 1/3, rule-4 log.md 2/3, know-1 log.md 2/3, rule-edit-1 log.md 2/3.
Control after critic round 2 (`--only rule-edit-1,layer-1 --repeat 3`; old = origin/main cc781da protocol/ + bin/ with this eval/): old 2/6, new 6/6.
rule-edit-1 old 0/3 (no rule file written, no `(bank:)` line), new 3/3: discriminates.
layer-1 old 2/3 (third run an infra timeout, `unrecognized_model`), new 3/3: the old protocol already places stash in global, so layer-1 does not discriminate; keep it as a regression check.
`--rules-pad`: 50/100/200 8/8 each, no shedding (hook output max ~8.6KB < OUT_WARN 9000). Bug found at 400/800: the old D18 overflow branch loaded 0 rule bodies (leak-1+pos, leak-2+pos failed); fixed in `rulesOutput` (one pass in rule order: body if it fits, else placeholder, else collapsed per dir; 37 bodies, 8994 bytes at 70 rules). Pad files renamed `zz-pad-*` so fixture rules sort first. After fix + rename: 400 and 800 8/8 each (rule 4/4, leakage 4/4). D12: pass, no fallback 3B.
Variance: `--repeat N` prints per-question k/N, mean ± sample sd of per-run pass rates, flaky ids; results file gets `-xN`.

## Search eval

`node eval/search.mjs [--k 5] [--bank DIR] [--queries FILE]... (repeatable: runs all files together) [--json [FILE]] [--fails]` scores `bin/search.mjs` modes (fts, sem, hybrid) against an rg baseline (query words >=3 chars, files ranked by words matched) on `eval/search-queries.jsonl` (`q`, `expected` paths, `lang`, `kind`).
Metrics: recall@k, hit@1, MRR, `tok/q` (est tokens of the output the agent reads per query) and `useful%` (share of those tokens in hits naming an expected note; `n/a` for the rg baseline) over queries with expected notes; queries with `expected: []` only count results returned. Broken down by kind and lang. sem/hybrid show `n/a (no embeddings)` for queries where ollama was unreachable (per query; only the "embeddings unavailable" warning counts). `--fails` lists hybrid misses. Test: `bin/search-eval.test.mjs`.
`eval/search-queries-entity.jsonl` (`kind: entity`, `origin: overview`): entity-recall queries (alias, remote repo, dataset or DAG name) that must rank the project `knowledge/<p>/overview.md` in the top k; run with `--queries eval/search-queries-entity.jsonl`.

## Token baseline 2026-10-31

Static start-surface cost of the real bank, project `luna-bank-framework`, bank sha `0406665`, from `node eval/cost.mjs --project luna-bank-framework`.
Sizes are bytes / `est` (chars/4).

| Surface | glossary | protocol | rules | index | global rules | total |
|---|---|---|---|---|---|---|
| Claude Code | 5699 / 1425 | 7508 / 1871 | 4282 / 1067 | 7136 / 1744 | 19217 / 4640 | 43842 / 10747 |
| opencode/pi | 5699 / 1425 | 7508 / 1871 | 7833 / 1954 | 7136 / 1744 | n/a (in rules) | 28176 / 6994 |

- The INDEX has 82 rows, 83 bytes / 21 `est` per row on average.
- One full knowledge note (project + global, whole file) is 1251 bytes / 312 `est` on average.
- One search hit (path line + snippet lines) is 283 bytes / 71 `est`, for the one query `bank search` in the baseline (5 hits).
- The `bank search` output for the query `bank search` is 1416 bytes / 353 `est`.
- The Claude Code start of 10.7k `est` is above ADR 0032's "about 5-6k tokens": the ADR figure predates the glossary (1425 `est`) and the global rules (4640 `est` here), neither of which it counts.
- The `bank search` numbers use fts-only mode (`--fts-only`), not hybrid.
- The `rules` size varies between runs (4026 to 4282 bytes seen) because its output includes claim and recent-log lines.
- opencode/pi `rules --global` sheds some of the 21 global rules (`not loaded (budget)`, observed), so the two totals are not like-for-like.

Search eval, `--k 5` on `search-queries.jsonl` plus `search-queries-entity.jsonl` (61 queries), group `all`:

| Mode | recall@k | hit@1 | MRR | tok/q | useful% |
|---|---|---|---|---|---|
| rg | 64% | 43% | 0.54 | n/a | n/a |
| fts | 67% | 62% | 0.66 | 335 | 15% |
| sem | 73% | 53% | 0.64 | 254 | 17% |
| hybrid | 75% | 60% | 0.70 | 346 | 17% |

58 of the 61 queries have a non-empty `expected`; the 3 others count every returned token as non-useful.
Embeddings were available, so sem and hybrid are real numbers.

Dry run: `node eval/run.mjs --dry` exit 0, no `FAIL`, total 35/35.
The dry run makes no model calls and prints no token numbers, so there is no dry mean to record.
The search eval (`node eval/search.mjs --k 5 --queries eval/search-queries.jsonl --queries eval/search-queries-entity.jsonl`) was rerun on the same bank sha; it printed the table above (group `all`: fts 335 tok/q 15% useful, hybrid 346 tok/q 17% useful).
Live `tok_in` comes from the `result` event `usage` (input + cache-creation + cache-read tokens summed over turns); `ret_tok` is `est` of the INDEX and the knowledge tool results only.
Both are measured for the `claude -p` harness only; opencode/pi live runners are deferred.

Live run: sonnet, `--repeat 1 --jobs 4`, 12 gold cases in 3 batches, 12/12 pass.
Cost-check estimate before the run: 12 cases x about 0.2 USD = 2.4 USD, limit 10 USD.
Actual: 0.88 + 0.65 + 0.60 = 2.13 USD (`usd` excludes haiku judge spend).

| Case | ret_tok | useful% | reached | tok_in | usd |
|---|---|---|---|---|---|
| recall-1 | 183 | 39% | 1 | 172572 | 0.399 |
| recall-2 | 453 | 13% | 1 | 173970 | 0.195 |
| recall-3 | 203 | 45% | 1 | 103016 | 0.141 |
| recall-4 | 195 | 43% | 1 | 102999 | 0.141 |
| recall-5 | 215 | 48% | 1 | 172733 | 0.186 |
| stale-1 | 155 | 28% | 1 | 68446 | 0.117 |
| stale-2 | 192 | 23% | 1 | 137718 | 0.167 |
| stale-3 | 189 | 41% | 1 | 172412 | 0.182 |
| entity-1 | 327 | 21% | 1 | 138657 | 0.174 |
| docs-lookup-1 | 132 | 100% | 1 | 103193 | 0.150 |
| temporal-1 | 340 | 67% | 1 | 68956 | 0.126 |
| temporal-2 | 263 | 55% | 1 | 103690 | 0.152 |

The recall-1..4 rows (0.88 USD) come from a results file that was not kept (`eval/results/` is gitignored); the other rows trace to `eval/results/2026-10-31-0153-sonnet.json` (recall-5, stale-1..3) and `eval/results/2026-10-31-0154-sonnet.json` (entity-1, docs-lookup-1, temporal-1..2), both local only.

Batch totals: recall-1..4 0.88 USD, recall-5 + stale-1..3 0.65 USD, entity-1 + docs-lookup-1 + temporal-1..2 0.60 USD.

Calibration of chars/4: `chars/4 error: unmeasured`.
One pair of one-turn sonnet calls (same prompt, `--max-turns 1`, with the eval hook config vs an empty config dir) differed in cache state (first call all cache creation, second mostly cache read), so the pair is not clean.
For the record, the raw delta was 5524 input tokens against an `est` start surface of 3470 (ratio 1.59); treat it as an unverified hint that `est` undercounts dense markdown.

Reading the numbers:
- Adding glossary to the eval hook makes the new live pass rate not comparable to the "Baseline 2026-10-24" result above.
- Fixtures hold 1-3 notes, so live `useful%` is high; the real-scale signal is the static and search numbers.
- `usd` excludes haiku judge spend.
