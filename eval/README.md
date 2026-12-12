# Eval

Single entry: `node eval/run.mjs <suite|--changed> [--mode baseline|compare|fails-on] [--cli agy|claude|opencode] [--model name] [--effort low|medium|high|xhigh|max] [--only ids] [--repeat N] [--cap usd] [--jobs N] [--dry]`.
`--model` and `--effort` apply only to a suite whose `suite.mjs` exports `acceptsModelEffort = true` (`roles`, `agents`) run with `--cli claude`; every other suite or CLI rejects them with exit 2. `roles` and `agents` accept `--cli agy` (default) and `--cli claude`.
Static prompt checks run in CI outside `eval/` via `node tools/check-prompts/check-prompts.mjs origin/main`.

## Suites

| Suite | What it tests | Method | Default CLI | Command |
|---|---|---|---|---|
| `memory-protocol` | Session recall, rules, leakage, writes (34 questions) | wrapped runner (`eval/suites/memory-protocol/run.mjs`) | `claude` | `node eval/run.mjs memory-protocol` |
| `search` | Search ranking (`fts`, `sem`, `hybrid`) vs `rg` baseline | `rank` (`eval/suites/search/search.mjs`) | model-free | `node eval/run.mjs search` |
| `curate` | Curate extractor, writer, and drafter roles (18 cases) | wrapped runner (`eval/suites/curate/run.mjs`) | `claude` | `node eval/run.mjs curate` |
| `roles` | Lead, dispatcher, and brainstormer invariant scenarios | `scenario` (`eval/methods/scenario/scenario.mjs`) | `agy` (or `claude`) | `node eval/run.mjs roles` |
| `agents` | Reviewer and implementer role invariants (scope discipline, report format, verdict format) | `scenario` (`eval/methods/scenario/scenario.mjs`) | `agy` (or `claude`) | `node eval/run.mjs agents` |
| `skills/evaluate-prompt-change` | Skill `description` trigger and policy probe cases | `trigger` + `probe` | `claude` | `node eval/run.mjs skills/evaluate-prompt-change` |

Per-suite purpose, case details, direct harness flags, and baselines live in each suite's `README.md` under `eval/suites/<suite>/`.

## Methods

| Method | Runner | What it does |
|---|---|---|
| `probe` | `eval/methods/probe/probe.mjs` | Feeds one owner prompt slice + question; checks answer and quoted sentence |
| `trigger` | `eval/methods/trigger/trigger.mjs` | Checks whether a skill `description` loads on cue prompts and stays unloaded on near misses |
| `scenario` | `eval/methods/scenario/scenario.mjs` | Runs a role prompt against a scripted fixture and PATH stubs; checks logged calls, edits, and invariants |
| `rank` | `eval/suites/search/search.mjs` | Computes `recall@k`, `hit@1`, and `MRR` against `rg` without a model |
| wrapped runners | `eval/suites/memory-protocol/run.mjs`, `eval/suites/curate/run.mjs` | Existing suite-specific harnesses wrapped behind `suite.mjs` manifests in this phase |

## Modes

- **Dry** (no model calls): `node eval/run.mjs memory-protocol --dry`
- **Baseline** (current checkout): `node eval/run.mjs skills/evaluate-prompt-change --only q1 --repeat 3`
- **Compare** (`origin/main` vs branch): `node eval/run.mjs curate --mode compare --only w-dup`
- **Fails-on** (must fail on `failsOn` SHA): `node eval/run.mjs <suite> --mode fails-on`
- **Changed** (lists suites whose `owns` matches `git diff --name-only origin/main...HEAD`; never runs them): `node eval/run.mjs --changed`

No eval runs by default (Probe included): an item that changes a prompt names its eval in a Todo line, or the owner requests it.
