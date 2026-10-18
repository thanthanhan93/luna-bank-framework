# Advocate A: `paths:`-scoped bank rules as domain playbooks

## Thesis
The spine (spec-lite: numbered AC, each AC names its executable check) is ~5 lines of judgment per domain. That is what rules are for: tiny, loaded only when the agent touches the file type, outside the 100-line budget (README.md:72, bin/bank.mjs:230-236 `pathsOutput`, also `bank context paths <file>` for opencode). No new code, no new dependency, works in every repo because rules are keyed on file globs, not repo (global scope).
Constraint found: lessons need `source` = external evidence, not a url (bin/bank.mjs:391-392). Use `source: user 2026-10-18 "<quote from brief>"`. Agents never write rules/ (user/curate only) so the user commits these by hand: fine, it is 5 files.

## Files (cost to build)
~/bank/rules/global/: `dev-dbt.md` (paths `**/dbt_project.yml`, `**/models/**/*.sql`, `**/models/**/*.yml`), `dev-orchestration.md` (`**/dag.yaml`), `dev-iac.md` (`**/*.tf`, `**/*.rego`), `dev-mlops.md` (`**/*eval*/**`, `**/flux/**`), `dev-adr.md` (`**/docs/adr/**`, `**/docs/specs/**`). ~12-15 lines each, ~70 lines total. Build: ~1 hour. Check: `node bin/bank.mjs check`.
Shared body skeleton: 1) write AC list first, each `AC1: <behavior> -> <check cmd>`; 2) write the check, see it fail; 3) implement; 4) run checks, paste output in PR; 5) domain gotchas.

## Walk T1-T5 (agent sees the playbook when it Reads/Edits the matching file)
- T1 dbt: agent opens `models/.../x.yml` or `dbt_project.yml` -> `dev-dbt.md` loads: "AC per rule; AC -> `unit_tests:` given/expect (grain item_id+date, two rows same key, latest updated_at wins); contract enforced + data tests unique(item_id,date); run `dbt build -s +model --defer --state` ; no creds -> say `unverified: dbt build`, do not claim pass". PR body = AC table.
- T2 dag.yaml: edit `**/dag.yaml` -> `dev-orchestration.md`: "AC: schedule daily, retries 2, start 2026-01-01, catchup/backfill; check `mdg generate -dry`; idempotency: rerun same date gives same rows (name the model's delete+insert/merge key)". No token -> report unverified.
- T3 IaC: edit `*.tf` -> `dev-iac.md`: "AC: only roles/bigquery.dataViewer, one dataset (dataset-level binding, not project); checks `terraform validate`, `terraform test` if tests dir exists, `conftest test` on plan json; attach plan summary to PR".
- T4 MLOps: touch eval dir/flux manifest -> `dev-mlops.md`: "AC: promote iff recall@10 >= baseline; baseline read from registry not hardcoded; same eval set + seed for candidate and baseline; gate is a script exit code; log both numbers".
- T5 ADR: create under `docs/adr/` -> `dev-adr.md`: "1-3 sentences (ADR-FORMAT); decision + consequence; for snapshot strategy state the check that would falsify it (e.g. test source with late-arriving updated_at -> timestamp strategy misses)". No spec/test/PR code path; AC only if it changes code.
Honest gap: the playbook triggers on file touch, so "task -> spec" happens when the agent first reads a file, not at task receipt. Acceptable: spec-lite is written in the PR/plan right after.

## Cost per task for the user
Zero ceremony: no command to invoke, no template to fill. Maintenance: edit a playbook after a miss (curate can propose lessons from logs). Review cost: read the AC table in the PR.

## Cannot do
- No enforcement: a rule is advice; agent can skip it (that is D).
- No templates/scaffolds, no multi-step state (task -> claim -> verify record), no cross-file reference docs (rules are short; budget pressure per rule).
- Not team-shared: lives in ~/bank, teammates and CI never see it (that is E).
- Glob trigger is file-touch only; a pure Jira-ticket discussion loads nothing. Globs use experimental `matchesGlob` (bin/bank.mjs:229 ponytail) and may diverge from Claude Code's matcher on opencode.
- Cannot run dbt/mdg offline; playbook can only tell the agent to label that honestly.

## Failure modes
1. Overlap: editing `models/x.sql` + `dag.yaml` loads two playbooks (fine, small). 2. Glob too broad (`**/*.sql`) loads dbt rules in non-dbt repos: scope to `models/**`. 3. Stale commands rot silently: add `invalid_at`. 4. Agent reads rules but ignores them: measure with eval (eval/run.mjs live vs `--no-bank`) before trusting. 5. `source` rule forces a quote; vague playbooks tempt padding past 15 lines.

## Combination
- A + D: rule text names the checks; D later reads the same check commands into `pipeline.md ## done`. A is the zero-code first step and a spec for D.
- A + E: copy same 5 playbooks into work repo CLAUDE.md when a team wants them. A is the personal draft.
- A + B: B adds a template + reference files for T5/AC table; A still triggers it ("see skill dev-spec"). Skip C: it brings heavy per-repo scaffolding for no DE content.
Recommended: A now (1 hour), measure, then D only if agents skip checks.

## View on draft Q1 (agree/disagree)
- dbt: agree; add that unit_tests need 1.8+ (repo is 1.8, ok) and mark creds-less runs unverified.
- Orchestration: agree; "property thinking" should become one concrete AC (rerun same date = same output), not a method name.
- DevOps: agree; add that plan summary in the PR is the verify artifact. conftest on plan JSON, not only source.
- MLOps: agree; eval gate fine, but "data contracts on features" is speculative: drop until a feature table exists.
- Skips (BDD, formal, type-driven): agree.
- Spine "ATDD" label: disagree on the name only; it is spec-lite with AC->check, keep the label out of playbooks (agents need commands, not method names).
