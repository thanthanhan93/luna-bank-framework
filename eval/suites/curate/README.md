# curate-roles eval

Curate extractor and drafter agents (`curate-extractor`, `curate-drafter`), on the 10 cases in `cases.mjs` (x-do-not-capture, d-good, d-dup, d-skill-new, d-skill-edit, d-skill-system, d-quote, d-recur, d-do-not-capture, d-skill-loaded) (fixtures + checks + good/bad self-test).
`x-do-not-capture` (extractor): an unresolved failure with no working method yields no candidate, while the verified setup fix in Lessons yields one lesson candidate carrying the line's user quote. Its throwaway repo (README + `src/refunds/retry.mjs`) lives inside the case bank and is passed as `repo=`.
`d-skill-*` (drafter): `d-skill-new` two lessons on an unowned moment -> one new learned skill; `d-skill-edit` a lesson on a moment owned by a staged `bank:global` skill -> edit of that skill keeping its body; `d-skill-system` a lesson with an unrelated system skill entry -> a standalone learned skill without relying on the system skill; `d-skill-loaded` a lesson from a session with a loaded bank skill -> EDIT of that loaded skill over a new rule or new skill. Every skill a case cites is staged (bank skills committed in the case bank, system skills under `.cache/`).
Runner config: `AGENTS` in `run.mjs` maps each agent kind to its system file, task prompt and output reader.

## Usage
- Unified runner: `node eval/run.mjs curate [--dry] [--mode compare] [--only d-good,d-dup] [--repeat N] [--cap usd] [--jobs N]`.
- Dry (no model): `node eval/suites/curate/run.mjs --dry` lists the planned calls and checks each case's `good` passes and `bad` fails (10 cases x 2 models x 2 repeats = 40 planned calls).
- Live: `node eval/suites/curate/run.mjs` (defaults: `--models` = the sorted distinct `ROLES[*].model` aliases of `bin/feature/curate/runner.mjs` (now `haiku,sonnet`), `--repeat 2 --jobs 4 --cap 15`).
- Old vs new text: `--old --new` (or `--framework <checkout>`) builds the role slices (`bank context agent <role>`, appended to the task prompt as the driver does) and the agents dir from `origin/main` or another checkout.
- Flags: `--only d-good,d-dup`, `--agents-dir <dir>` (default `prompts/commands/curate/agents`, files `curate-extractor.md`, `curate-drafter.md`).

## Isolation
- Root `/tmp/curate-roles`; empty `CLAUDE_CONFIG_DIR` at `cfg/` (no hooks, skills, settings).
- Child env goes through `envAllowlist` (`eval/kit/sandbox.mjs`) (`ANTHROPIC_BASE_URL=$NINEROUTER_URL`, `ANTHROPIC_API_KEY=$NINEROUTER_KEY`, `BANK_BG=1`): same 9router path as the curate driver; unset 9router vars leave the keys absent. Needs `NINEROUTER_URL`/`NINEROUTER_KEY` for live runs.
- Each call gets a fresh git bank (`MEMORY_BANK`, cwd) with a pre-built search index; the real bank is never passed.
- `Write`/`Edit` scoped to the root (covers the drafter's staged files under the run's `draft/` dir; the drafter prompt carries `out=<drafts file>`); Bash limited to `node`, `MEMORY_BANK=*`, `jq`, `grep`, `rg`, `ls`, `cat`, `sed`.

## Output
`/tmp/curate-roles/runs/<yyyymmdd-hhmmss>/`: `results.jsonl` (one record per call), `raw/<model>-<case>-<rep>.jsonl` (stream-json), `banks/`, `summary.txt` (pass/n per case x model, per-model cost, time, tokens, first 2 problems of each failure).

## Cost
Cap `--cap` USD (default 15): once the running cost reaches it no new call starts (in-flight calls finish).
Calls are ordered case-major, both models alternating, so a cap stop leaves the models comparable.
