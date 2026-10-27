# curate-roles eval

Pilot: curate writer, dedup and extractor agents (`curate-writer`, `curate-dedup`, `curate-extractor`), haiku vs sonnet, on the 6 cases in `cases.mjs` (w-new, w-dup, w-vi, d-overview, w-overview, x-pointer) (fixtures + checks + good/bad self-test).
`x-pointer` (extractor): a project-pointer claim also readable in the repo must stay `fact`; a pure in-repo constant claim must be dropped `in-repo`. Its throwaway repo (README + `src/refunds/retry.mjs`) lives inside the case bank and is passed as `repo=`.
Runner config: `AGENTS` in `run.mjs` maps each agent kind to its system file, task prompt and output reader.

## Usage
- Dry (no model): `node eval/curate-roles/run.mjs --dry` lists the planned calls and checks each case's `good` passes and `bad` fails.
- Live: `node eval/curate-roles/run.mjs` (defaults: `--models haiku,sonnet --repeat 2 --jobs 4 --cap 15`; 6 cases x 2 models x 2 repeats = 24 planned calls).
- Flags: `--only w-dup,w-vi`, `--agents-dir <dir>` (default `agent-skills/curate/agents`, files `curate-writer.md`, `curate-dedup.md`, `curate-extractor.md`).

## Isolation
- Root `/tmp/curate-roles`; empty `CLAUDE_CONFIG_DIR` at `cfg/` (no hooks, skills, settings).
- Each call gets a fresh git bank (`MEMORY_BANK`, cwd) with a pre-built search index; the real bank is never passed.
- `Write`/`Edit` scoped to the root; Bash limited to `node`, `MEMORY_BANK=*`, `jq`, `grep`, `rg`, `ls`, `cat`, `sed`.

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
