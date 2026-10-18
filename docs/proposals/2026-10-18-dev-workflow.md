# Proposal: development workflow for data-engineering tasks

- **Status:** proposed; bank rule pending user approval (agents never edit `~/bank/rules`)
- **Date:** 2026-10-18
- **Source:** user 2026-10-18; research in [../reports/2026-10-18-dev-workflow/](../reports/2026-10-18-dev-workflow/) (brief, adv-A..E)
- **PRs:** see section 5

## 1. Problem
User (voice, Vietnamese): "tôi làm bên data engineer, và nhận task, viết adr. tôi muốn đi theo hướng development workflow. tìm hiểu xem với công việc của tôi DBT, orchestration, devops, mlops thì nên theo hướng nào" and "làm sao integrate với hệ thống này".

## 2. Q1: method per domain
Corrected after 2 critics + fact-check (12/13 tool claims confirmed from docs; Airflow DagBag/`dag.test()` wording fixed).
- **Spine:** spec-lite = numbered ACs, each names its executable check; test-first where the tool allows. No "ATDD" label in artifacts.
- **dbt:** TDD with `unit_tests` (dbt >=1.8; parents must exist in warehouse, so `--empty` run; needs BigQuery dev creds) + enforced contract (already on in da-etl) + grain/data tests. Offline: parse + lint only, rest `unverified`.
- **Orchestration** (morpheus `dag.yaml`, no Python DAGs, so DagBag/`dag.test()` do not apply): ACs on `schedule`/`retries`/top-level `start_date` (43 dag.yaml use it, e.g. psapg_offers_uplift/dag.yaml:5)/dbt `test_config`; no `catchup` key, so backfill intent goes in the PR; check = CI's `mdg generate -dry` (needs Artifactory token). Idempotency is the dbt model's key, not the DAG.
- **DevOps/IaC:** DbC (variable validation, pre/postconditions) + policy-as-code (conftest on plan JSON) in the infra repo. data-platform-pipelines holds policies only (0 .tf files, verified). `terraform test` only for module authors.
- **MLOps:** eval-driven: eval set + threshold against a pinned/versioned baseline; eval task exits non-zero below it. Feature data contracts: later.
- **Skip:** BDD/Gherkin (no non-coder readers), formal methods (no concurrency design), type-driven (SQL/YAML), property-based (only for Python transforms, if any appear).
- **ADR task:** domain-modeling ADR-FORMAT, 1-3 sentences, no AC table. Home: `<work repo>/docs/adr/NNNN-slug.md`, created with the first ADR. An ADR's checkable consequences become the ACs of the follow-up task (fitness-function idea).

## 3. Q2: integration options
Scores 1-5 (higher better; build cost: 5 = cheap): helps / build cost / per-task / enforcement / team visibility / bank fit.

| Option | sonnet reviewer | opus red-team |
|---|---|---|
| none | - | 2/5/5/1/3/3 |
| A bank `paths` rules | 4/5/5/1/1/5 | 2/5/5/1/1/2 |
| B framework skill | 3/3/3/1/2/4 | 3/4/3/1/1/1 |
| C OpenSpec / Spec Kit | 2/2/2/2/4/2 | 2/2/1/1/4/1 |
| D enforced gates | 4/1/3/5/3/5 | 2/1/3/3/1/4 |
| E per-repo team docs | 4/4/4/1/5/2 | 4/4/5/2/5/3 |

- A: loads only on Read, so Jira-started tasks get nothing; a playbook has no evidence `source`.
- B: duplicates existing tdd/implement-spec skills; wrong repo.
- C: second ADR/spec system, plus Node and commands per task.
- D: nearly every DE gate needs creds, so no pass record, so users waive; still blocked on agent-workflow D1-D11.
- E: opus top (sum 23); sonnet A/D 21, E 20. Chosen for team visibility (5/5 both) and real-task help; A's and D's sonnet lead rests on bank fit/enforcement that opus showed does not hold here (Read-only trigger; gates need creds).
- Critic outputs: [critic-sonnet.md](../reports/2026-10-18-dev-workflow/critic-sonnet.md), [critic-opus.md](../reports/2026-10-18-dev-workflow/critic-opus.md).

## 4. Decision: E + one plain global bank rule
Into the bank system: partly.
- Framework: no code (this proposal only).
- `~/bank`: one 9-line plain rule (cross-repo habit; loads at session start, so Jira-started tasks are covered). Budget: global 77→86/100 lines; `bank check` passes on a temp copy. Lazier: keep only the `unverified` line, or no rule at all (the work-repo CLAUDE.md already says it).
- Work repos: all commands and domain detail (one home per fact, team-visible).

Proposed `~/bank/rules/global/spec-lite.md` (user approves/commits):
```
---
source: user 2026-10-18 "tôi muốn đi theo hướng dvelopment workflow"
created: 2026-10-18
summary: Task spec: numbered ACs, each names its check; unrun checks say unverified
---
# Spec-lite: AC → check
- Data tasks that change behaviour (dbt, dag.yaml, Terraform, ML eval/promotion): before code, list numbered ACs, each naming the command that proves it; test first where the tool allows. Skip for ADR-only, docs, one-line fixes.
- A check you could not run (no creds/token) is reported `unverified: <cmd>`, never as passed; when ACs exist, the PR body lists each as pass/unverified.
- Commands and conventions live in the work repo's CLAUDE.md, not here.
```

## 5. PRs this session
- morpheus-jobs: `catalogue_discovery/CLAUDE.md`, draft https://github.je-labs.com/data-platforms-users/morpheus-jobs/pull/3736.
- da-etl-catalogue-discovery: CLAUDE.md AC/verification subsection, commit ready on branch `dev-workflow-verification`, unpushed: the remote rejects branches without a Jira key ("branch must contain a ticket").
- luna-bank-framework: this proposal + research.

## 6. Deferred, with triggers
- Infra repo CLAUDE.md: on first IAM/Terraform task.
- Skill extraction (an-agents-skill): when the same text is copied to a 3rd repo.
- D gates: >=3 logged false "pass" claims and dbt CI exists (feeds agent-workflow).
- OpenSpec: only if the team asks for a shared spec format.
- A `paths` rules: only if the same domain miss repeats in a repo with no team docs.

## 7. Risks
- Advice only: a human reads the AC table in each PR.
- Unit tests written but never run without creds: the rule forces `unverified`.
- Team PRs may stall; the subfolder CLAUDE.md load-on-read assumption for morpheus is not verified in a live session.
