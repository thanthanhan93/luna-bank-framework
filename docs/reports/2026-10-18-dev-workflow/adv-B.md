# Advocate B: framework skill `de-workflow`

Evidence base: skill frontmatter format agent-skills/handoff/SKILL.md:1-5 (name, description, argument-hint, disable-model-invocation); existing skills 22-103 lines; ADR format ~/.claude/skills/domain-modeling/ADR-FORMAT.md (1-3 sentence ADR, lazily creates docs/adr/). Repo-level claims about work repos are from the brief, not re-verified.

## Design
```
agent-skills/de-workflow/
  SKILL.md        ~50 lines: loop + domain router
  spec-template.md  ~25 lines: AC table
  dbt.md  orchestration.md  iac.md  mlops.md   ~20 lines each
```
SKILL.md description (model-invocable, NOT disable-model-invocation): "Use when starting a task or writing an ADR/spec in a data-engineering repo (dbt, Airflow/morpheus dag.yaml, Terraform/conftest, ML retrain/eval). Writes numbered acceptance criteria, each naming its executable check, then test-first, verify, PR."
Loop (same for all domains): 1 detect domain from files (dbt_project.yml, dag.yaml, *.tf, flux/mlflow) and read ONLY that reference; 2 write spec: `AC# | statement | check (command/file) | status`; 3 write the check first, see it fail; 4 implement; 5 run every check, paste output in PR body; 6 PR. ADR tasks: 1-3 sentence ADR, linked from spec if decision-bearing.
Spec template: `Goal(1 line) / AC table / Out of scope / Unverifiable (no creds): list + who runs it`. The "Unverifiable" row handles dbt/morpheus needing creds (brief:12-14): agent states what it could not run instead of claiming green.

## Walk T1-T5 (agent sees skill -> reads one reference)
- T1 dbt: dbt.md says: AC per grain/dedup/contract; check = `unit_tests:` given/expect (2 rows same item_id, assert latest updated_at wins) + `unique` on (item_id,date) + contract columns. `dbt build -s state:modified+` needs BQ: mark as user-run; `dbt parse`/`compile` offline as partial gate.
- T2 orchestration: orchestration.md: AC = schedule daily, retries 2, start 2026-01-01, catchup/backfill; check = `mdg generate -dry` (needs Artifactory token: Unverifiable if absent) plus grep-assert on rendered YAML. Idempotency AC: rerun same date = same rows.
- T3 iac: iac.md: AC = binding exists for exact role+dataset, no project-wide grant; check = `conftest test` against plan JSON (gcp_iam.rego) + `terraform validate`; `terraform plan` output attached to PR as reviewed artifact.
- T4 mlops: mlops.md: AC = recall@10(candidate) >= baseline read from registry, else no promote; check = eval script exiting nonzero on regression; test the gate with a fake worse candidate (near-miss: equal passes, epsilon below fails).
- T5 ADR: skill routes to ADR path: options table (timestamp vs check_cols), AC-like "decision holds if": updated_at reliable and non-null (checkable by a data test). 1-3 sentence ADR in docs/adr/, no spec.

## Cost to build
6 files, ~170 lines markdown, zero code, one PR; installs by existing symlink path (same as curate/handoff). Maintenance: reference files go stale as tool versions change (terraform test, dbt 1.8 specifics); refresh when a task hits a wrong instruction.
Cost per task for user: zero if auto-triggers; else type `/de-workflow` (voice-friendly, one word). Spec review is the real cost: 1 table to read, 2-5 minutes.

## Can't do
- Cannot enforce: agent may skip verify or claim green (that is D). Cannot reach work repos for teammates (that is E/C). Not loaded in repos where skills dir is not installed or in opencode unless symlinked. Does not remember project-specific commands (that is A/bank rules).

## Failure modes
1. Not triggered: description too generic; mitigate with explicit `/de-workflow` and a short trigger list; test with 5 prompts (T1-T5) via skill-creator before merge.
2. Triggered on non-DE repos (this repo): mitigate with "data-engineering repo" in description and a first-step domain detect that exits when none matches.
3. Reference drift/hallucinated flags: each reference lists commands as verified-once with date.
4. Skill loaded in full each time: router design keeps it to SKILL.md + one 20-line file (~90 lines).

## Combination
- B+A: B holds generic loop + templates (portable, versioned in git); A holds project facts (exact dbt target, morpheus token path) as `paths:` rules. Cheapest strong pair.
- B+D: D's `pipeline.md ## done` gates can be generated from AC tables; B is the authoring half, D the enforcement half. Build B first; D only if skipping verify is observed.
- B+E: copy spec-template.md into repo docs for teammates later.
- B vs C: C heavy per repo and agent-agnostic; B is ~170 lines and same idea (spec -> tasks).

## View on draft Q1 (per domain)
- dbt: agree; unit_tests are the AC artifact. Add: mark creds-needed checks Unverifiable.
- Orchestration: agree on dry-run; "property thinking" is vague, make idempotency/backfill an explicit AC line in orchestration.md.
- DevOps: agree; conftest against plan JSON is the strongest check; `terraform test` only for modules, optional.
- MLOps: agree; add that the gate itself needs a test (near-miss, equality).
- Skip list: agree on BDD/formal/type-driven. ADR (T5) gets its own light path, not full spec.

## Verdict
Best default first step: small, reversible, matches how user already works (skills, ADRs). Honest limit: advisory only.
