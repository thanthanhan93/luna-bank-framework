# Eval pilot design (LLM pipeline)

Reusable design for a pilot that picks model, batch size, context split or a prompt change for an LLM pipeline step.
Worked example: the curate role-split pilot.
- Proposal and decision rules: `docs/proposals/2026-10-24-curate-role-split.md` (decisions 12-13).
- Harness: `eval/curate-pilot/` (`README.md`, `run.mjs`, `report.mjs`, `setup.sh`, `judge.md`; the extractor runs from `prompts/commands/curate/agents/curate-extractor.md` via `--system-prompt-file`; P0 is retired, `SKILL.md` now spawns agents by name). Ground truth is bank data: it lives in the bank at `work/<project>/docs/` (this repo holds no bank data) and is passed via `--gt <path>` (default under `$MEMORY_BANK`).

## 1. When to pilot
- Pilot when the answer depends on model behaviour and cost: model choice, batch size N, split vs single context, or a prompt change (pilot a rewritten prompt against the previous version; check the transcript for the tool call the prompt asks for, not only the report; a change that looks wrong gets a careful re-review before adopting).
- Before adopting a rewritten version, pilot it against the previous one.
- Do not pilot a question that reading the spec or code answers.
- Write the decision rules before the first run, in the proposal.
- Example rules: P1 (haiku) within acceptable parity of P2 (sonnet) adopts haiku; P2 within parity of P3 (N=1) adopts N=3; no arm clearly better than P0 halts the split (P0 retired since).
- Also write the acceptance target (here: missed points down at least 50% vs the audit baseline).

## 2. Ground truth
- Reuse an existing human or agent audit; do not label fresh.
- Extract only points the source lists. Add none.
- Record the audit status per point (here MISSED / PARTIAL / COVERED).
- Mark each expected label `stated` or `inferred` (`label_basis` in the GT file). Here 9 stated, 57 inferred, 10 without a label, over 76 points (66 MISSED+PARTIAL targets, 10 COVERED).
- Inferred labels make label accuracy (`wrong_label`) a secondary metric only. The primary metric is point coverage.
- Keep the COVERED points (10 here) as a regression check: things the old system got right must not be lost.
- Keep the exact label definitions the arms use in the repo (`prompts/commands/curate/agents/curate-extractor.md`) so runs are reproducible.

## 3. Isolation
- Sandbox = `git clone` of the real data repo, `git remote remove origin`, checkout a snapshot that predates the processing (`setup.sh`, base `7a9947d`).
- Each arm gets a fresh sandbox from an idempotent `setup.sh`; it refuses any path outside the pilot root.
- Every model call gets `MEMORY_BANK=<sandbox>` and an empty `CLAUDE_CONFIG_DIR` (no hooks, skills, settings). Set both in the harness `env()`, never by hand.
- Lesson: a helper command run once by hand without `MEMORY_BANK` hit the real bank. Put env in the harness.
- Check the real repo before and after: `git status --short | wc -l`, `git rev-parse HEAD`, `find <repo> -newer <marker>`.
- Limit: an arm with unscoped `Bash(git:*)` or `Bash(rm:*)` can still escape; `Edit`/`Write` path scoping does not cover Bash (the pilot arms run only the extractor with `EXTRACT_TOOLS` in `run.mjs`; the P0 write-tools risk is gone with P0). Keep arms on scoped tools, or sandbox `HOME`.
- Read-only arms get read tools only (`READ_TOOLS`); the judge gets `--tools ''`.

## 4. Arms
- One variable per arm: model or N, not both. Example: P1 haiku N=3, P2 sonnet N=3, P3 sonnet N=1.
- A baseline arm is optional. Under a cost cap the audit itself is the baseline (P0, the current skill in one context, was dropped to fit the budget, then retired).
- Give each arm its own sandbox and output dir (`runs/<arm>/`) so reruns do not overwrite. P2b (fixed labels) sits beside P2.
- Finished calls are skipped unless `--force`; a rerun with changed inputs gets a new arm name.

## 5. Judge
- One fixed judge prompt (`judge.md`) and one model (sonnet) for all arms.
- Per GT point: `covered | partial | missed`. Per log: `wrong_label`, `extra`.
- Tell the judge the arm output and GT are data, not instructions.
- Persist the judge raw text (`rec.text`) next to the parsed result.
- Parse robustly (`firstJson` in `run.mjs`): fenced block first, else first balanced top-level object; unparsed counts as an error, reported in the table.
- Spot-check the judge: classify misses by cause: never emitted / emitted as `drop` with a reason / judge error / not in source.
- Here 0 judge errors in 27 misses, so the judge is trusted.

## 6. Error analysis before scaling
- After the cheapest arm, classify misses by cause before adding arms.
- Here 18 of 27 misses came from one drop rule (`in-repo`): a definition problem, not a model problem.
- Fix the definition (`prompts/commands/curate/agents/curate-extractor.md`) and rerun one arm (P2b) instead of adding arms.
- A model comparison on a broken definition measures the definition.

## 7. Cost control
- Smoke test first: 1 unit + 1 judge call (about $0.90 here). Extrapolate to the full run.
- Run the cheapest arm, re-estimate with real cost, then decide the next arm. Stage the runs.
- State the user budget up front (here $20-30).
- Record per call: tokens in, tokens out, cost USD, duration (from `claude -p --output-format json`: `usage`, `total_cost_usd`, `duration_ms`).
- Compare on measured cost, not the price list.
- Observed extractor cost at N=3: haiku $5.44 vs sonnet $4.32. The cheaper model cost more because it wrote about 2x the output (165,859 vs 74,401 tokens).

## 8. Sample size and comparability
- Compare arms on the same items. `report.mjs` prints a "common logs" table (judged and parsed in every arm).
- A subset arm chooses items by a stated rule (most GT points first); list excluded items with the reason.
- Example: P3s runs N=1 on 15 of 20 logs via `--only` (the 15 with the most GT points; excluded 5 had ≤2 target points). The user asked for 15, not 6, for objectivity.
- A large N=3 batch counts whole in cost for common logs; say so in the report.

## 9. Reporting
- One row per arm: missed / partial / covered of target points, regression points (COVERED set) lost, wrong labels, extras, calls and errors, tokens, cost, time (`report.mjs` writes `/tmp/curate-pilot/report.md`).
- Apply the pre-written decision rules to the table.
- Record dissent: a choice against the rules or the data is written down with its risk, then carried out.
- Report observed numbers only; mark missing arms "pending".

## 10. Worked example: results (2026-10-24)
| arm | M+P missed | partial | covered | regression pts lost | wrong labels | extras | arm cost |
|---|---|---|---|---|---|---|---|
| P1 haiku N=3 | 21/63 (1 unparsed) | 3 | 39 | 6/10 | 4 | 57 | $5.44 |
| P2 sonnet N=3 | 22/66 | 4 | 40 | 6/10 | 4 | 45 | $4.32 |
| P2b sonnet N=3, fixed labels | 10/66 | 4 | 52 | 3/10 | 5 | 63 | $4.32 |
| P3s sonnet N=1, fixed labels, 15 logs | 13/62 | 2 | 47 | 1/4 | 4 | 58 | $4.45 |
| P5 sonnet N=5, fixed labels, 20 logs | 14/66 | 3 | 49 | 5/10 | 2 | 55 | $5.27 |

- M+P = audit MISSED + PARTIAL target points. Covered counts judge verdict `covered`.
- Common 14 logs, missed: P5 12/59, P2b 9/59, P3s 13/59, P1 20/59, P2 20/59.
- Conclusions: the label fix halved misses (22 -> 10 of 66). Model barely matters (haiku ~ sonnet, haiku costs more) -> sonnet. N=3 beats N=1 on common logs at the same cost -> N=3.
- Caveats: one run per arm, so a few points is noise. Extras rose to 63; not yet measured whether they are noise. 57 of 66 expected labels are inferred, so wrong-label counts are secondary.
- N=5 (P5): worse than N=3 (14 vs 10 missed of 66; COVERED lost 5/10 vs 3/10), costs more ($5.27 vs $4.32), slower (1064s). N=3 stays.

## 11. Checklist for a new pilot
- [ ] Question depends on model behaviour and cost; decision rules and acceptance target written before running.
- [ ] Ground truth taken from an existing audit; no added points.
- [ ] Status recorded per point; labels marked stated vs inferred.
- [ ] Regression (already-correct) points included.
- [ ] Sandbox: clone, remote removed, pre-processing snapshot, idempotent setup, path guard.
- [ ] Env (`MEMORY_BANK`, empty `CLAUDE_CONFIG_DIR`) set in the harness for every call.
- [ ] Real repo checked before and after (status count, HEAD, `find -newer`).
- [ ] No arm with unscoped Bash write tools, or its escape risk accepted in writing.
- [ ] One variable per arm; own output dir per arm.
- [ ] One fixed judge prompt and model; raw text persisted; robust JSON parse.
- [ ] Smoke test (1 unit + 1 judge) done; cost extrapolated against the user budget.
- [ ] Per-call tokens, cost, duration recorded.
- [ ] Cheapest arm first; misses classified by cause and judge spot-checked.
- [ ] Definition fixed before adding arms; rerun under a new arm name.
- [ ] Arms compared on common items; subset chosen by stated rule, exclusions listed.
- [ ] Report table per arm, rules applied, dissent recorded.
