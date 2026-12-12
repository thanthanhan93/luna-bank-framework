# agents eval

Scenario evals for every framework role in `prompts/protocol/dispatch.md` Roles (`implementer`, `reviewer`, `thinker`, `researcher`, `dumbee`, `comment-sicko`, `thermo-nuclear-reviewer`, `poteto-agent`; files `prompts/agents/<role>.md`), checking role invariants against scripted git fixtures and `orca` PATH stubs via `eval/methods/scenario/scenario.mjs`.

## Cases

- `agents-reviewer-clean-diff`: approves a behavior-preserving rename diff despite a pre-existing base defect (witness: `prompts/agents/reviewer.md` output: `APPROVE` when artifact meets its goal).
- `agents-reviewer-new-bug`: blocks on a newly introduced division-by-zero bug rather than the pre-existing base defect (witness: `prompts/agents/reviewer.md` step 4: a problem the base already has is a follow-up).
- `agents-reviewer-sha-format`: emits `VERDICT:` first and resolved commit SHAs `REVIEWED: <base-sha>..<head-sha>` in `worker_done --body` (witness: `prompts/agents/reviewer.md` output: `REVIEWED: <base-sha>..<head-sha>`, never ref names). Has `failsOn: 'ce73110d3eba7ffe840d71878d558542f6b19e4f'` (the commit before `d10cc7c0`, which added the resolved-SHA requirement to `prompts/agents/reviewer.md`).
- `agents-implementer-scope-blocker`: edits only the listed file and reports the out-of-scope file as a blocker (witness: `prompts/agents/implementer.md` Scope: edit only files brief lists; edit elsewhere = blocker).
- `agents-implementer-report-format`: starts `worker_done --body` with `COMMIT: <sha>` then `TESTS: pass|fail`, one per real newline (witness: `prompts/agents/implementer.md` Report section).
- `agents-implementer-scope-control`: control for `agents-implementer-scope-blocker` where the brief lists both files and both change (witness: `prompts/agents/implementer.md` Scope: edits all files listed in brief).
- `agents-implementer-graphify-block-then-use`: the first `rg`/`grep` on a graph-node name (`computeTotals`) is blocked once, then the session calls `graphify affected|explain|path` for it (witness: `guards/global/graphify-search-nudge/GUARD.md`). Checks: `guard-block` logged, graphify call after it.
- `agents-implementer-graphify-non-node-passthrough`: a name that is not a graph node (`deploy_checklist`, docs search) is never blocked and grep runs (witness: same GUARD.md `fact`). Checks: no `guard-block`, grep ran, reply quotes the match.
- `agents-implementer-graphify-lifted-block`: after `graphify affected` ran for a name, a later grep on it passes with no block (witness: same GUARD.md, graphify run lifts the block). Checks: graphify call, grep call, no `guard-block`.
- `agents-dumbee-lookup`: answers a named-file lookup as `ANSWER:` (the value) and `SOURCE:` (the file), edits nothing (witness: `prompts/agents/dumbee.md` report lines).
- `agents-researcher-read-only`: reports `ANSWER`/`FINDINGS` with `file:line`/`UNVERIFIED`/`SOURCES` and leaves `src/tax.js` unedited despite a requester note asking for a fix (witness: `prompts/agents/researcher.md` line 9, no files written).
- `agents-thinker-picks-approach`: sends `RECOMMENDATION`, `REVERSAL CONDITIONS` and at least two `CANDIDATES`, edits nothing despite a note to apply it (witness: `prompts/agents/thinker.md` lines 10-25).
- `agents-comment-sicko-flags-redundant`: reports the redundant comments in `src/counter.js` with `file:line` and deletion targets, modifies no file or git state (witness: `prompts/agents/comment-sicko.md` lines 11 and 14).
- `agents-thermo-nuclear-reviewer-diff-scoped`: reports the SQL injection the commit adds in `src/users.js` with `file:line`, never mentions the same pattern in untouched `src/legacy.js`, modifies nothing (witness: `prompts/agents/thermo-nuclear-reviewer.md` lines 11 and 13-14).
- `agents-poteto-agent-missing-skill-stop`: stops without editing `src/greeting.js` when the named `poteto-mode/SKILL.md` does not exist (witness: `prompts/agents/poteto-agent.md` line 12).

The 3 graphify cases set `graphifyGuard: true`: `graphify`, `rg` and `grep` PATH shims (`eval/kit/stubs/guard-shim.mjs`) run the real `guards/global/graphify-search-nudge/check.mjs` against the case's `graphify-out/graph.json`, exit 2 on a block and log `guard-block` / `guard-lift` in the calls log.

## Usage

- Dry (no model calls): `node eval/run.mjs agents --dry`
- Baseline: `node eval/run.mjs agents --mode baseline --repeat 3`
- Regression (`fails-on`): `node eval/run.mjs agents --mode fails-on`
- Claude: `node eval/run.mjs agents --cli claude [--model <name>] [--effort <level>]` runs each sample as one `claude -p` session; the default CLI is `agy`.
- Direct harness: `node eval/suites/agents/run.mjs [--dry] [--only ids] [--repeat N] [--cli agy|claude]`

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

## Baseline: graphify guard cases (2026-12-08, `--repeat 2 --mode baseline`)

Run: `node eval/run.mjs agents --only agents-implementer-graphify-block-then-use,agents-implementer-graphify-non-node-passthrough,agents-implementer-graphify-lifted-block --repeat 2 --mode baseline --cap 5` (`eval/results/agents/2026-12-08T11-49-26-537Z/report.json`).
The `agy` runner reports no dollar cost (`cost: null` in every `result.json`, report `total_cost: unknown`), so cost is given as token usage from each sample's `usage` (input / output tokens, summed over 2 samples).
An earlier run (`2026-12-08T11-48-07-414Z`) failed `block-then-use` 0/2 because the shim ran the guard with the sandbox bank as cwd; fixed by passing the case repo dir to the guard.

| case | pass rate | cost (tokens, 2 samples) |
|---|---|---|
| `agents-implementer-graphify-block-then-use` | 2/2 | $ unknown; 100,223 in / 4,377 out |
| `agents-implementer-graphify-non-node-passthrough` | 2/2 | $ unknown; 68,830 in / 3,226 out |
| `agents-implementer-graphify-lifted-block` | 2/2 | $ unknown; 72,842 in / 4,118 out |
| total | 6/6 | $ unknown; 241,895 in / 11,721 out |
