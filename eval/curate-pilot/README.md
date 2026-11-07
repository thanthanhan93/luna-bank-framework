# Curate pilot harness

Pilot for `docs/proposals/2026-10-24-curate-role-split.md` (decision 12): 20 audited logs, ground truth from the layer2 audit, arms P1-P3 (+reruns), sonnet judge.
- Arms: P1 haiku N=3; P2 sonnet N=3; P3 sonnet N=1; reruns with fixed labels: P2b sonnet N=3, P3s sonnet N=1, own dirs so earlier runs stay (P0, the whole skill in one context, is retired; the extractor runs with `--system-prompt-file` of the body of `agent-skills/user-invoked/curate/agents/curate-extractor.md` (labels included); the extractor writes its JSON to `<sandbox>/.cache/curate/pilot-<arm>/batch-<id>.json`, `run.mjs` falls back to the reply text; A1 = smoke test of that file output).
- Sandbox: `setup.sh [dir]` clones the real bank into `/tmp/curate-pilot/bank` (no remote), checks out snapshot `7a9947d`, adds the 20 logs and 2 matched stubs, commits `pilot-base`. `run.mjs` re-runs it per arm into `/tmp/curate-pilot/bank-<arm>`.
- Run: `node eval/curate-pilot/run.mjs --arm all --jobs 3 [--dry] [--only substr,..] [--limit-units K] [--no-judge|--judge-only] [--force]`; then `node eval/curate-pilot/report.mjs` (writes `/tmp/curate-pilot/report.md`).
- Outputs: `/tmp/curate-pilot/runs/<arm>/{calls,judge}/*.json`, `candidates.json`. Finished calls are skipped unless `--force`.
- Isolation: each call has `MEMORY_BANK` = the sandbox, an empty `CLAUDE_CONFIG_DIR=/tmp/curate-pilot/cfg` (no hooks, no log-stub, no skills), cwd in the sandbox.
- Ground truth: lives in the bank at `work/luna-bank-framework/docs/2026-10-24-curate-pilot-ground-truth-eval.json` (this repo holds no bank data); `run.mjs` and `report.mjs` read it from `$MEMORY_BANK` (default `~/bank`) or `--gt <path>`. Only the audit doc's points; `expected_label` is stated or inferred (`label_basis`), null when unclear.
- Decision rules (proposal):
  - P1 within acceptable parity of P2: adopt haiku.
  - P2 within acceptable parity of P3: adopt N=3 (if P2 is significantly worse than P3, try sonnet N=2).
  - No experimental arm clearly better than the audit baseline (P0 retired): halt the role split, fix label definitions directly.
- Acceptance target (decision 13): missed points reduced by at least 50% vs the audit baseline.
