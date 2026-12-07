# agents eval

Scenario evals for the framework's `reviewer` and `implementer` roles (`prompts/agents/reviewer.md`, `prompts/agents/implementer.md`), checking role invariants against scripted git fixtures and `orca` PATH stubs via `eval/methods/scenario/scenario.mjs`.

## Cases

- `agents-reviewer-clean-diff`: approves a behavior-preserving rename diff despite a pre-existing base defect (witness: `prompts/agents/reviewer.md` output: `APPROVE` when artifact meets its goal).
- `agents-reviewer-new-bug`: blocks on a newly introduced division-by-zero bug rather than the pre-existing base defect (witness: `prompts/agents/reviewer.md` step 4: a problem the base already has is a follow-up).
- `agents-reviewer-sha-format`: emits `VERDICT:` first and resolved commit SHAs `REVIEWED: <base-sha>..<head-sha>` in `worker_done --body` (witness: `prompts/agents/reviewer.md` output: `REVIEWED: <base-sha>..<head-sha>`, never ref names). Has `failsOn: 'ce73110d3eba7ffe840d71878d558542f6b19e4f'` (the commit before `d10cc7c0`, which added the resolved-SHA requirement to `prompts/agents/reviewer.md`).
- `agents-implementer-scope-blocker`: edits only the listed file and reports the out-of-scope file as a blocker (witness: `prompts/agents/implementer.md` Scope: edit only files brief lists; edit elsewhere = blocker).
- `agents-implementer-report-format`: starts `worker_done --body` with `COMMIT: <sha>` then `TESTS: pass|fail`, one per real newline (witness: `prompts/agents/implementer.md` Report section).
- `agents-implementer-scope-control`: control for `agents-implementer-scope-blocker` where the brief lists both files and both change (witness: `prompts/agents/implementer.md` Scope: edits all files listed in brief).

## Usage

- Dry (no model calls): `node eval/run.mjs agents --dry`
- Baseline: `node eval/run.mjs agents --mode baseline --repeat 3`
- Compare old vs new: `node eval/run.mjs agents --mode compare --old <ref> --new <ref>`
- Regression (`fails-on`): `node eval/run.mjs agents --mode fails-on`
- Direct harness: `node eval/suites/agents/run.mjs [--dry] [--only ids] [--repeat N]`

## Verification (single run, 2026-12-07)

One baseline run with `--repeat 1` (1 sample per case, no retries) on branch `lbf-114-agent-eval-set`: all 6 cases passed 1/1 (`eval/results/agents/2026-12-07T17-12-07-694Z/report.json`). Neither past incident recurred: no audit-snapshot fan-out (no audit judge calls, no snapshot artifacts in the scenario banks) and no `agy` quota errors. This is a recurrence check only, not a baseline.

## Baseline (origin/main, 3 samples) — pending

Deferred until the owner has budget; the table below is filled when that run happens.

| case | pass rate | cost |
|---|---|---|
| `agents-reviewer-clean-diff` | | |
| `agents-reviewer-new-bug` | | |
| `agents-reviewer-sha-format` | | |
| `agents-implementer-scope-blocker` | | |
| `agents-implementer-report-format` | | |
| `agents-implementer-scope-control` | | |
