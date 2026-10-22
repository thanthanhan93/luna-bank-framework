# Memory-bank eval

29 questions, 31 runs with leakage positive controls (spec: docs/spec/memory/eval.md) in `questions.mjs`; harness `run.mjs` (Node, zero deps, needs `claude` CLI).

- Dry self-check (no claude calls, must pass): `node eval/run.mjs --dry`
- Real run: `node eval/run.mjs [--only id,id] [--model sonnet] [--jobs 4] [--rules-pad N]`
- Each question gets a temp fixture bank, a git repo named after the project, and an isolated `CLAUDE_CONFIG_DIR` with a SessionStart hook (`bank.mjs context rules|index`) and `rules/bank` symlinked to the fixture's `rules/global`.
- Output: table, per-group totals, JSON in `eval/results/` (gitignored).
- `check` is a script, or `'judge'` (haiku grades with the question's `judge` rubric).

Budget tuning: run the rule + leakage questions at each budget and compare pass rates:
`for n in 50 100 200; do node eval/run.mjs --only rule-1,rule-2,rule-3,rule-4,leak-1,leak-2 --rules-pad $n; done`
Pick the smallest N whose pass rates hold; set it in `RULES_MAX` in `bin/bank.mjs`. (`bank.mjs check` fails padded banks over 100 lines; the real run does not call it.)
Variance: `--repeat N` prints per-question k/N, mean ± sample sd of per-run pass rates, flaky ids; results file gets `-xN`.
