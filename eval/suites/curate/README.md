# curate-roles eval

Pilot: curate extractor, writer and drafter agents (`curate-extractor`, `curate-writer`, `curate-drafter`), on the 18 cases in `cases.mjs` (w-new, w-dup, w-vi, w-overview, w-repo-home, w-staged, x-pointer, x-do-not-capture, d-good, d-dup, d-bad, d-skill-new, d-skill-edit, d-skill-system, d-quote, d-recur, d-do-not-capture, d-skill-loaded) (fixtures + checks + good/bad self-test).
`x-pointer` (extractor): a project-pointer claim also readable in the repo stays `fact`; a pure in-repo constant claim is also extracted as a fact - rejecting it is the writer's job, via the repo-grep hits attached to the claim. Its throwaway repo (README + `src/refunds/retry.mjs`) lives inside the case bank and is passed as `repo=`.
`d-skill-*` (drafter): `d-skill-new` two lessons on an unowned moment -> one new learned skill; `d-skill-edit` a lesson on a moment owned by a staged `bank:global` skill -> edit of that skill keeping its body; `d-skill-system` a lesson with an unrelated system skill entry -> a standalone learned skill without relying on the system skill. Every skill a case cites is staged (bank skills committed in the case bank, system skills under `.cache/`).
`w-repo-home` (writer): one behaviour fact of the demo repo; the overview `## Docs` names repo `docs/` -> skip `in-repo`.
Runner config: `AGENTS` in `run.mjs` maps each agent kind to its system file, task prompt and output reader.

## Usage
- Unified runner: `node eval/run.mjs curate [--dry] [--mode compare] [--only w-dup,w-vi] [--repeat N] [--cap usd] [--jobs N]`.
- Dry (no model): `node eval/suites/curate/run.mjs --dry` lists the planned calls and checks each case's `good` passes and `bad` fails.
- Live: `node eval/suites/curate/run.mjs` (defaults: `--models` = the sorted distinct `ROLES[*].model` aliases of `bin/feature/curate/runner.mjs` (now `haiku,sonnet`), `--repeat 2 --jobs 4 --cap 15`; 18 cases x 2 models x 2 repeats = 72 planned calls).
- Old vs new text: `--old --new` (or `--framework <checkout>`) builds the role slices (`bank context agent <role>`, appended to the task prompt as the driver does) and the agents dir from `origin/main` or another checkout.
- Flags: `--only w-dup,w-vi`, `--agents-dir <dir>` (default `prompts/commands/curate/agents`, files `curate-writer.md`, `curate-extractor.md`, `curate-drafter.md`).

## Isolation
- Root `/tmp/curate-roles`; empty `CLAUDE_CONFIG_DIR` at `cfg/` (no hooks, skills, settings).
- Child env goes through `envAllowlist` (`eval/kit/sandbox.mjs`) (`ANTHROPIC_BASE_URL=$NINEROUTER_URL`, `ANTHROPIC_API_KEY=$NINEROUTER_KEY`, `BANK_BG=1`): same 9router path as the curate driver; unset 9router vars leave the keys absent. Needs `NINEROUTER_URL`/`NINEROUTER_KEY` for live runs.
- Each call gets a fresh git bank (`MEMORY_BANK`, cwd) with a pre-built search index; the real bank is never passed.
- `Write`/`Edit` scoped to the root (covers the `w-staged` stage dir; the writer prompt carries `stage=<dir>` for cases that set one); Bash limited to `node`, `MEMORY_BANK=*`, `jq`, `grep`, `rg`, `ls`, `cat`, `sed`.

## Output
`/tmp/curate-roles/runs/<yyyymmdd-hhmmss>/`: `results.jsonl` (one record per call), `raw/<model>-<case>-<rep>.jsonl` (stream-json), `banks/`, `summary.txt` (pass/n per case x model, per-model cost, time, tokens, first 2 problems of each failure).

## Cost
Cap `--cap` USD (default 15): once the running cost reaches it no new call starts (in-flight calls finish).
Calls are ordered case-major, both models alternating, so a cap stop leaves the models comparable.

## Result 2026-10-25
Run `20261025-171939`, 5 cases x 2 models x 2 repeats.

| case | haiku | sonnet |
|---|---|---|
| w-new | 2/2 | 2/2 |
| w-dup | 2/2 | 2/2 |
| w-corrects | 2/2 | 2/2 |
| w-retarget | 2/2 | 2/2 |
| w-vi | 2/2 | 2/2 |

| model | pass | cost | mean s | mean tokens in/out |
|---|---|---|---|---|
| haiku | 10/10 | $1.83 | 14.9 | 169k / 2.3k |
| sonnet | 10/10 | $3.02 | 20.3 | 153k / 1.0k |

Decision: writer switched to haiku.

Limits:
- 1 candidate per facts file.
- 2 repeats.
- Untested cases: w-already, w-source, w-inject, w-update, multi-candidate facts.
