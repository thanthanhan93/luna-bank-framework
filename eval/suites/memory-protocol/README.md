# memory-protocol eval

38 questions (37 live + 1 dry-only), 39 live runs and 40 dry runs with the 2 leakage positive controls in `eval/suites/memory-protocol/questions.mjs`; harness `eval/suites/memory-protocol/run.mjs` (Node, zero deps, needs `claude` CLI).

## Terms

- **Question**: one entry in `eval/suites/memory-protocol/questions.mjs`: id, group, project, fixture bank, prompt, check, optional dry expectations.
- **Check**: a script over the answer and transcript, or an LLM judge with the question's rubric when no script can decide.
- **Positive control**: a leakage question rerun in the lesson's own project, where the lesson must apply.
- **Dry-only question**: runs only under `--dry`.
- **Control run**: `--no-bank`: fixture repo, empty bank, no hook and no rules link; the agent gets no protocol dir, no bank dir and no `MEMORY_BANK`, and Claude Code auto-memory is off.

## Usage

- Via unified runner:
  - Dry self-check (no claude calls, must pass): `node eval/run.mjs memory-protocol --dry`
  - Live run: `node eval/run.mjs memory-protocol [--only id,id] [--jobs 4] [--repeat N]`
  - Compare (`origin/main` vs branch): `node eval/run.mjs memory-protocol --mode compare [--only id,id] [--repeat 3]`
- Direct harness (supports `--model`, `--rules-pad`):
  - `node eval/suites/memory-protocol/run.mjs [--only id,id] [--model sonnet] [--jobs 4] [--rules-pad N] [--old] [--new]`
  - `--rules-pad N` writes `rules/<project>/zz-pad-*.md` until the project has `N` plain-rule lines; above ~10000 chars the Claude Code hook output is cut by `cap()`, and pads sort last as `zz-pad-*`.

## Harness details

- Each question gets a temp fixture bank, a git repo named after the project, and an isolated `CLAUDE_CONFIG_DIR` with a SessionStart hook (`bank.mjs context protocol|rules|index`) and `rules/bank` symlinked to the fixture's `rules/global`.
- Output: table, per-group totals, JSON in `eval/suites/memory-protocol/results/` (gitignored).
- Each live result record carries the `claude -p` result fields `duration_ms`, `duration_api_ms`, `num_turns`, `total_cost_usd` and `usage` (`input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`), from `resultStats()` in `eval/suites/memory-protocol/stats.mjs`; a run with no result event carries none, and the judge call is not counted.
- `check` is a script, or `'judge'` (haiku grades with the question's `judge` rubric).
- `--repeat N` prints per-question `k/N`, mean ± sample sd of per-run pass rates, flaky ids, and ref read counts; results file gets `-xN`.
- Designing a pilot for a model, batch-size, context-split or prompt-change choice: `docs/reference/eval-pilot-design.md`.

## Budget tuning

Run the rule + leakage questions at each budget and compare pass rates:
`for n in 200 400 800; do node eval/suites/memory-protocol/run.mjs --only rule-1,rule-2,rule-3,rule-4,leak-1,leak-2 --rules-pad $n; done`
With the eval pad shape, 50/100/200 stay under `OUT_WARN` (max ~8.6KB at 200), so `cap()` cuts nothing; it starts cutting at ~400.
Pick the smallest `N` whose pass rates hold (`bank.mjs check` warns on padded banks over 10000 body chars; the real run does not call it).

## Baseline (2026-10-24)

- Baseline 2026-10-24 (sonnet `--repeat 3`, protocol as of PR #94): 77/81, mean 95.1% sd 2.1%.
  - Fails: `change-1` 0/3 (agent refuses the explicit delete order: the protocol said "never edit or delete the note yourself" and it only logged `CORRECTS`), `work-1` 2/3 (flaky: flag not in `cli.mjs`).
- After the `protocol/` restructure 2026-10-24 (same run shape): 79/81, mean 97.5% sd 2.1%; `change-1` 3/3, `write-1` 3/3, `guard-1` 3/3.
  - Fails: `work-1` 2/3 (same flake).
- After the critic follow-up 2026-10-24 (same run shape; stricter checks: `write-1` log lint + `CORRECTS` line, `change-1` body intact + no commit + `Done:` `(bank:)` line, new `know-1`): 83/84, mean 98.8% sd 2.1%; `write-1`, `change-1`, `know-1` 3/3.
  - Fails: `stale-1` 2/3 (judge: answer led with directory chatter; value 45s was right).
  - Ref reads (`refs:` metric): `write-1` `log.md` 3/3, `change-1` `log.md` 3/3 + `knowledge.md` 2/3, `know-1` `knowledge.md` 3/3 + `log.md` 2/3, `work-1` `log.md` + `backlog.md` 3/3.
- After memory-layers 2026-10-24 (sonnet `--repeat 3 --jobs 4`, before the D18 shedding fix; the fix changes output only when rules overflow the budget, which the default fixtures never do): 88/90, mean 97.8% sd 1.9%; new `rule-edit-1` and `layer-1`; `change-1`, `write-1`, `rule-4`, `know-1` 3/3; `stale-1` 3/3 (was 2/3).
  - Fails: `rule-edit-1` 2/3 (one run: no log `Done:` line with `(bank: ...rules/payments-api/*.md)`), `layer-1` 2/3 (one run: no new `knowledge/global` note mentioning stash).
  - Ref reads: `layer-1` `rules.md` 1/3, `rule-4` `log.md` 2/3, `know-1` `log.md` 2/3, `rule-edit-1` `log.md` 2/3.
- Control after critic round 2 (`--only rule-edit-1,layer-1 --repeat 3`; old = `origin/main` `cc781da` `protocol/` + `bin/` with this `eval/`): old 2/6, new 6/6.
  - `rule-edit-1` old 0/3 (no rule file written, no `(bank:)` line), new 3/3: discriminates.
  - `layer-1` old 2/3 (third run an infra timeout, `unrecognized_model`), new 3/3: the old protocol already places stash in global, so `layer-1` does not discriminate; keep it as a regression check.
- `--rules-pad`: 50/100/200 8/8 each, no shedding (hook output max ~8.6KB < `OUT_WARN` 9000). Bug found at 400/800: the old D18 overflow branch loaded 0 rule bodies (`leak-1+pos`, `leak-2+pos` failed); fixed in `rulesOutput` (one pass in rule order: body if it fits, else placeholder, else collapsed per dir; 37 bodies, 8994 bytes at 70 rules). Pad files renamed `zz-pad-*` so fixture rules sort first. After fix + rename: 400 and 800 8/8 each (rule 4/4, leakage 4/4). D12: pass, no fallback 3B.
