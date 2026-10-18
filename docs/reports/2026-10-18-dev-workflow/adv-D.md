# Advocate D: enforced gates (pipeline.md `## done` + verify record + push guard)

Thesis: methods (TDD/ATDD/DbC) are advice; the user's failure is skipped verification, not unknown method. Only D makes "done" mechanical. Format per agent-workflow report (2026-10-17-agent-workflow.html:84-100; D2 bank location, D3 markdown, D4 guard on push+PR; record by tree hash :139).

## pipeline.md `## done` (stage = `name: cmd`, exit code decides)
da-etl-catalogue-discovery (`~/bank/rules/<key>/pipeline.md`):
- parse: `dbt parse --target dev` (offline-ish: needs profile, no query)
- unit: `dbt test --select "test_type:unit" --target dev` (unit_tests mock rows; 1.8 still compiles against BQ, creds needed locally)
- build: `dbt build --select state:modified+ --target dev` (30m, creds)
- review: optional, other model vs AC
morpheus-jobs:
- render: `mdg generate -b <changed domain> -dry -d <changed domain>` (CI runs same: .github/workflows/dag_check.yml:134; needs Artifactory token)
- schema: `yamllint <domain>/dag.yaml` (offline fallback when token absent)
data-platform-pipelines:
- syntax: `opa check conftest/policies/ conftest/exceptions/` (CI does only this, conftest-check.yml:37; offline)
- policy: `terraform plan -out=p && terraform show -json p > p.json && conftest test p.json -p conftest/policies` (needs provider creds for plan; conftest step itself offline)
- tf: `terraform validate && terraform test` (offline with mocks 1.7+)
Global `## block`: `terraform apply *`, `dbt * --target prod`, `git push * main`.

## Tasks (guard fires at push/`gh pr create` if no pass record for current tree hash)
- T1: AC in plan ("unique item_id+date; latest by updated_at; contract on") -> write `unit_tests:` given/expect first -> model SQL -> `done`: parse, unit, build -> PR. Guard fires if agent skips unit/build.
- T2: AC "retries=2, start 2026-01-01, daily" -> edit dag.yaml -> `render` (token) + yamllint -> PR. Without token: render stage fails, record absent, PR blocked until user runs it or marks stage waived (see failure modes).
- T3: AC "SA has dataViewer on dataset X only; conftest passes" -> write .tf -> validate, plan, conftest on plan JSON -> PR. Guard fires on `terraform apply` (block) and on PR w/o policy pass. Strongest fit.
- T4: AC "recall@10 >= baseline" -> eval script emitting exit 1 if below -> add as `eval:` stage in a ml pipeline.md (DAG in ml_crosssell_evals is remote; local = script on a fixed eval set) -> PR. Promotion itself stays in the DAG/flux, not the guard.
- T5 ADR: nothing executable. Only gate is optional `review:` stage (critic vs AC) and a cheap `adr: test -f docs/adr/NNNN-*.md`. D adds ~0 value; T5 needs A/B/E.

## Cost to build
Needs agent-workflow decisions: D1 (shape A: host CLI + thin bank tool + hook), D2 (pipeline in bank), D3 (md sections), D4 (guard on push+PR), D7 (short block list), D11 (project key host/org/repo, else key collisions, :164). Not needed: D5, D6, D8, D9 (hand-edit pipeline.md meanwhile), D10, D12 (backlog; skip claim). Build: `bank verify` runner + record + `bank guard` hook, report step list :149-150, ~200-300 lines Node, two CLI wiring (Claude PreToolUse, opencode tool.execute.before; opencode blocking unverified, :165). Lazier subset: D1,D2,D3,D4,D11 only. Per task: ~0 agent tokens for the gate, +30s-30m wall clock for stages; writing pipeline.md once per repo (~15 min, user-owned).

## Can't do
- Gates needing creds: dbt build/unit (BQ), mdg render (Artifactory), tf plan. Local verify either runs with user's creds in-session or is skipped; D cannot fake it. CI is the real gate for these (dbt test.yml is commented out today).
- Cannot judge whether AC are right or tests meaningful: a green record on a vacuous unit test passes.
- T5, and anything pre-implementation (what to build).

## Failure modes
- Guard is text match: `make deploy`, `sh -c`, GitHub MCP bypass it (report :67). Mitigation: CI as second gate.
- Flaky/slow stage trains user to waive; waiver must be explicit and logged.
- Pipeline in bank is invisible to teammates; 70% of work is company repos (E covers that).
- Stale pipeline when repo layout changes (crewctl first failure: template wrong layout, :53).
- Opencode may not block; guard falls back to advice there.

## Combination
D enforces; it does not teach. D+A: A's paths-scoped playbooks tell the agent which test to write, D's stage proves it ran (best pair, A also covers T5). D+B: skill's AC->check table maps 1:1 to `## done` stage names. D+C: Spec Kit tasks feed it, but C adds per-repo files; low marginal gain. D+E: E holds same commands in repo CLAUDE.md for teammates; D personal enforcement. Minimal recommendation: A + D-lite (D1-4, D11) + E for command list; skip B/C.

## View on Q1 draft (per domain)
- dbt: agree on unit_tests+contracts; but 0 existing unit_tests and no CI, so the real gap is a gate, not method choice.
- Orchestration: agree; "property thinking" is unenforceable, drop it for a dry-run + yamllint gate.
- DevOps: agree; conftest on plan JSON is the one fully offline-checkable gate, make it first.
- MLOps: agree with eval-driven; add that threshold must be a script exit code or it is not a gate.
- Skips: agree (BDD, formal, type-driven); add that ADRs (T5) need no method, just a template.
