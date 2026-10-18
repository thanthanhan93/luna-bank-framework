# Brief: development workflow for a data engineer (shared by all advocates and critics)

## Problem, user's words (2026-10-18, Vietnamese, voice-typed)
"tôi làm bên data engineer, và nhận task, viết adr. tôi muốn đi theo hướng development workflow. tìm hiểu xem với công việc của tôi DBT, orchestration, devops, mlops thì nên theo hướng nào" + list of 9 methods (SDD/Spec Kit/Kiro/EARS, TDD, BDD, ATDD, Design by Contract, property-based, type-driven, formal methods, eval-driven). "làm sao integrate với hệ thống này" (= luna-bank-framework + bank).
Then: "explore, brainstorm vs subagent và critic, đưa ra các hướng phù hợp với tôi và thực hiện ... tạo PR riêng biệt ... cần tìm hiểu nhiều solution và critic để chọn và đánh giá có nên đưa vào hệ thống ko".
So two questions: Q1 which method(s) per domain; Q2 how (and whether) to integrate into the bank system.

## The user
Data Engineer + ML Engineer. Receives tasks (Jira/backlog), writes ADRs, works with Claude Code / opencode agents. Voice-dictates.

## Work repos (survey 2026-10-18)
- da-etl-catalogue-discovery: dbt Core 1.11 (uv.lock:434; pyproject >=1.8.2) on BigQuery. Has generic data tests + dbt_expectations, `+contract: {enforced: true}` (dbt_project.yml:90), 0 `unit_tests:`. CI test.yml commented out. Has docs/specs/ (prose: Purpose/Design/Verification/Constraints), docs/plans/, CLAUDE.md with plan → implementer agent → reviewer flow. dbt needs BigQuery creds (no offline run).
- morpheus-jobs: declarative Airflow DAGs as `dag.yaml` (70+ domains), CI dry-run `mdg generate -dry`, DQ configs. Local dry-run needs internal Artifactory token.
- data-platform-pipelines: reusable GitHub Actions, Terraform + Helm, Conftest/OPA Rego policies (conftest/policies/gcp_iam.rego), terratest template.
- flux-operator (bank knowledge): k8s operator for ML pipelines/models/endpoints. ML eval DAGs exist (morpheus-jobs catalogue_discovery/ml_crosssell_evals).
- No repo has docs/adr/. ADRs today follow ~/.claude/skills/domain-modeling/ADR-FORMAT.md (1-3 sentence ADR, optional sections).

## The bank system (luna-bank-framework, this repo)
- Bank data at ~/bank: rules/global/*.md and rules/<project>/*.md load at session start (budget 100 lines, bin/bank.mjs:9). Rules with `paths: [globs]` load only when the agent reads a matching file, outside the budget (docs/spec/memory/README.md:72). knowledge/<project|global>/*.md = facts, indexed by summary. Agents never edit rules/ (user/curate only).
- Framework ships skills in agent-skills/<name>/SKILL.md (curate, handoff, visual-doc; 22-103 lines; installed by symlink), agents/critic.md, hooks (session-start context, context-guard, log-stub). Zero deps Node ESM.
- Planned, blocked on user decisions: agent-workflow (worktree .worktrees/agent-workflow): task → claim → worktree → code → `bank verify` gates from `pipeline.md` sections `## done / ## block / ## deliver` (stored in ~/bank/rules/<proj>/pipeline.md) → guard blocks push/PR without a pass record → PR → curate.

## Research (draft, being fact-checked; treat tool facts as unverified unless you fetched them)
- dbt: unit_tests (1.8+, given/expect mock rows), model contracts, data tests, dbt-expectations, `state:modified+` slim CI.
- Orchestration: Airflow DagBag import test, dag.test(); Dagster asset checks; here: morpheus dag.yaml + mdg dry-run.
- IaC: `terraform test` (1.6+, mocks 1.7+), variable validation, pre/postconditions, check blocks; conftest/OPA, checkov; helm unittest.
- MLOps: eval set + threshold gate (mlflow evaluate), pandera/GE/Soda, Hypothesis for feature transforms.
- Cross: data contracts (datacontract.com, ODCS). SDD tools: Spec Kit (constitution/spec/plan/tasks, agent-agnostic), OpenSpec (proposal + spec deltas + tasks, AGENTS.md), Kiro (EARS requirements, IDE-bound), BMAD (heavy). None ship DE guidance. ADR → fitness functions (Evolutionary Architecture).

## Draft answer to Q1 (critics: challenge it)
One spine, domain-native checks: spec-lite (ADR/spec with numbered acceptance criteria, each AC names the executable check that proves it) = ATDD where the acceptance test is the domain's own tool.
- dbt: TDD with `unit_tests` (given/expect rows are also the ATDD artifact agreed with the analyst) + contracts (DbC) + data tests.
- Orchestration: DbC/schema + dry-run render + DAG integrity; property thinking for idempotency/backfill.
- DevOps/IaC: DbC (validation, pre/postconditions) + policy-as-code (conftest) + `terraform test`; plan as reviewed artifact.
- MLOps: eval-driven (eval set + promotion threshold) + data contracts on features.
- Skip: BDD/Gherkin (no non-coder readers), formal methods (no concurrency design), type-driven (SQL/YAML).

## Shared task set (every advocate walks all five, task → spec/AC → test → implement → verify → PR)
- T1 dbt: add model catalogue_item_daily, grain item_id+date, latest row by updated_at, contract enforced.
- T2 orchestration: schedule it daily in morpheus-jobs dag.yaml, retries 2, backfill from 2026-01-01.
- T3 devops: grant a service account roles/bigquery.dataViewer on one dataset via Terraform; conftest must pass.
- T4 MLOps: retrain cross-sell model; promote only if recall@10 ≥ current baseline.
- T5 ADR: decide dbt snapshot strategy (timestamp vs check) for item history.

## Integration options (each has one advocate)
- A bank rules: domain playbooks as `paths:`-scoped rules in ~/bank/rules/global (e.g. `**/dbt_project.yml`, `**/*.sql`, `**/*.tf`, `**/dag.yaml`), loaded only when relevant; zero framework code.
- B framework skill: agent-skills/<name>/ (one SKILL.md + per-domain reference files + ADR/spec template with AC → check table), shipped in this repo, invoked per task.
- C external SDD tool: Spec Kit or OpenSpec per work repo, plus a data-engineering constitution/AGENTS.md.
- D enforced gates: unblock agent-workflow's pipeline.md `## done` gates per project + verify record + push guard.
- E per-repo team docs: workflow + verification commands in each work repo's CLAUDE.md/AGENTS.md and a docs/adr template (team-shared, not personal).
Options may be combined; say so explicitly with cost.
