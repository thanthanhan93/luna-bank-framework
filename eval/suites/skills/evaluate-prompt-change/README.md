# skills/evaluate-prompt-change eval

Tests `prompts/skills/evaluation/evaluate-prompt-change/` using both `trigger` and `probe` methods.

## Usage

- Dry check: `node eval/run.mjs skills/evaluate-prompt-change --dry`
- Baseline: `node eval/run.mjs skills/evaluate-prompt-change [--only ids] [--repeat N] [--cap usd] [--jobs N]`
- Compare (`origin/main` vs branch): `node eval/run.mjs skills/evaluate-prompt-change --mode compare [--only ids] [--repeat N]`

## Cases

- `trigger.jsonl` (6 cases: `t1`-`t6`): `t1`-`t3` (`should_load: true`) verify the skill `description` loads on prompt-evaluation cues; `t4`-`t6` (`should_load: false`) verify near misses stay unloaded.
- `probe.jsonl` (7 cases: `q1`-`q7`): checks that an agent reading only the owner slice (`docs/policies/prompt-standards.md#Testing prompt changes` or `prompts/skills/evaluation/evaluate-prompt-change/SKILL.md`) answers accurately on no-eval-by-default, method selection (`Live smoke`, `probe`, `trigger`), fail classification (`infra` -> rerun), and waiting for owner go-ahead before running a named eval.

## Baseline

No baseline recorded yet.
