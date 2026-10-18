# Advocate E: per-repo team docs (workflow + verify commands in work repo CLAUDE.md/AGENTS.md + docs/adr template)

## Evidence: what exists
- da-etl CLAUDE.md (127 lines) already has `## Implementation Workflow` :79, `## Plans & Specs` :107, `## Key Commands` :18 (Test :27). .claude/agents/implementer.md, docs/specs, docs/plans, docs/templates/domain-readme-template.md. Repo already IS option E, just without AC->check and ADR template.
- morpheus-jobs: no CLAUDE.md/AGENTS.md, no .claude. data-platform-pipelines: none either; has conftest/policies/gcp_iam.rego, conftest/terratest/, docs/ (mkdocs).
- No repo has docs/adr/ (brief:16). Teammates read these repos; Claude Code and opencode both read CLAUDE.md/AGENTS.md.

## Sections to add (<=10 lines each)
da-etl CLAUDE.md, extend :79 `## Implementation Workflow`:
1. Every task: AC list, each AC names its check (unit_test / data test / contract / `dbt build -s state:modified+`).
2. New model: contract enforced + 1 `unit_tests:` (given/expect) + unique grain test.
3. Verify: `task lint`; `uv run dbt build --select state:modified+ --defer` (needs BQ creds; else state "unverified").
4. PR body: AC table with check + result. ADRs: docs/adr/NNNN-slug.md (template in docs/templates/adr.md).
morpheus-jobs new AGENTS.md: `## Verify`: `mdg generate -dry` for touched dag.yaml (needs Artifactory token; else say unverified); `## Rules`: retries, start_date/backfill explicit, idempotent; PR lists changed domains.
data-platform-pipelines new AGENTS.md: `## Verify`: `conftest test <plan.json> -p conftest/policies`; `terraform validate/fmt/test`; plan output pasted in PR; `## Rules`: new IAM grant needs rego case in conftest/policies.
All repos: docs/adr/0000-template.md = ADR-FORMAT.md style (1-3 sentences + optional Considered/Consequences) + `## Acceptance` table AC | check | result.

## Tasks (<=5 lines)
- T1: AC (grain unique, latest by updated_at, contract) in PR/spec -> unit_test given 2 rows same item+date -> write model -> `dbt build -s catalogue_item_daily+` -> PR with AC table. Reviewer = teammate.
- T2: AC (daily, retries 2, start 2026-01-01) -> dag.yaml edit is the test -> `mdg generate -dry` -> PR; CI reruns same dry-run.
- T3: AC (dataViewer on one dataset, nothing broader) -> add rego case first if absent -> tf change -> conftest + terraform test -> plan in PR.
- T4: AC recall@10 >= baseline -> eval DAG (morpheus ml_crosssell_evals) is the check -> promote step conditional on it -> eval output in PR. Repo-owned only if eval lives there; else gap.
- T5: docs/adr/ template, options timestamp vs check, consequences; AC = decision tested on snapshot-demo.md (docs/ da-etl) -> PR reviewed by team.

## Cost / approval
- Build: ~1-2h; ~10 lines x 3 repos + 1 template copied. No framework code.
- Approval: each is a PR to a team repo, teammates review. Cost per task: ~0 extra tokens beyond reading CLAUDE.md; AC table adds ~5 min/PR.
- Benefit nobody else gives: teammates and CI get same rules; survives if bank is changed/lost; works in any agent.

## Cannot do
- No personal cross-repo consistency: the three snippets are copies; drift is certain (duplication across repos is real; mitigate: keep snippets tiny, point to org docs).
- No enforcement: prose, agent may skip (D covers). No per-user preferences (A). Needs team buy-in; slow approval could stall.
- Reads cost every session (CLAUDE.md always loaded); da-etl is already 127 lines, must stay lean.
- Can't edit repos you lack rights to; data-platform-pipelines may be platform-team owned.

## Failure modes
- Teammates reject agent-flavored files in shared repo. AC-table PR ritual becomes noise. CI commented out (brief:12) so "verify" stays local-only. Creds missing -> "unverified" habit.

## Combining
- E + A: E holds team-visible facts and commands; A holds personal method (AC->check habit), paths-scoped. A can point to E. Best pair.
- E + D: D's pipeline.md `## done` can just run commands E documents (single source). E + B: skill templates seed E's snippets. E + C: AGENTS.md overlaps with C; choose one.

## Q1 draft, per domain
- dbt: agree; also fits E (unit_tests + contract in da-etl workflow).
- Orchestration: agree; dry-run is the check, "property thinking" is vague, make it "idempotent+backfill AC".
- DevOps: agree; conftest already exists (gcp_iam.rego), add rego case per grant.
- MLOps: agree on eval gate; "data contracts on features" premature, no repo evidence.
- Skips: agree; BDD, formal, type-driven out.
