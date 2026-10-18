# Advocate C: external SDD tool (OpenSpec) per work repo

Facts fetched 2026-10-18: https://github.com/Fission-AI/OpenSpec , https://github.com/github/spec-kit . Anything not from those pages is marked (inferred).

## Pick: OpenSpec, not Spec Kit
- OpenSpec: Node >= 20.19, `npm i -g @fission-ai/openspec@latest` or `brew install openspec`; `openspec init`; "built for brownfield not just greenfield"; 30+ assistants; per change `openspec/changes/<name>/{proposal.md,specs/,design.md,tasks.md}`; `/opsx:explore|propose|apply|verify|archive`.
- Spec Kit: Python 3.11+ and `uv tool install specify-cli`; `specify init`; `.specify/` with spec, plan, tasks; `/speckit-specify|plan|tasks|implement|converge`. Greenfield-shaped (constitution -> spec -> plan -> tasks), heavier, and adds Python to repos that are dbt (Python already) / Terraform / YAML.
- Why OpenSpec: spec deltas on existing systems (all 4 repos are brownfield), archive step merges deltas into a living `openspec/specs/`, `brew` install, `/opsx:verify` exists. Fewer artifacts per change than Spec Kit.

## Tasks (all: `/opsx:propose <name>` -> `/opsx:apply` -> `/opsx:verify` -> `/opsx:archive` -> normal PR)
- T1 dbt: `openspec/changes/catalogue-item-daily/` proposal + `specs/` (SHALL/scenario per AC: grain unique, latest by updated_at, contract enforced) + tasks.md. Tasks name `unit_tests:` given/expect, then model SQL + contract yml. Verify = `dbt build -s state:modified+` (needs BQ creds; tool does not run it, the agent does).
- T2 orchestration: change `schedule-item-daily` ; spec delta ADDED "daily schedule, retries 2, backfill 2026-01-01"; tasks: edit dag.yaml, run `mdg generate -dry`. Verify = dry-run output pasted/checked by agent.
- T3 devops: change `sa-bq-dataviewer`; spec: role is exactly dataViewer, scoped to one dataset; tasks: .tf edit, `terraform test`/plan, `conftest test`. Plan output is the review artifact.
- T4 MLOps: change `crosssell-retrain`; spec scenario "WHEN recall@10 < baseline THEN no promotion"; tasks: eval DAG run, compare, gate. The gate itself is NOT enforced by the tool (see limits).
- T5 ADR: change `snapshot-strategy` with design.md holding options; on archive, decision lives in specs. Still must hand-write the 1-3 sentence ADR in domain-modeling format (tool has no ADR concept).

## Cost
- Install per repo: `openspec init` writes `openspec/` plus per-assistant command/skill files (exact paths per assistant not fetched; inferred: `.claude/commands`, AGENTS.md). Dev needs Node 20.19+ (dbt/Terraform repos have no Node today, inferred). No runtime deps in CI.
- Per task: 3-4 slash commands, 3-4 markdown files to skim/approve. For a 1-file YAML change (T2, T3) that is overhead > the work. Lazier alternative named by the tool's own page: draft one markdown file before prompting.
- Team: files committed in repo, reviewable in PR, shared vocabulary, assistant-agnostic (teammates on Cursor/Copilot work). That is C's real edge over A/B/D (personal ~/bank). Cost: team must agree; each repo owner decides; `openspec update` drift.

## Cannot do for DE
- No dbt/Terraform/Airflow/ML knowledge: no `unit_tests` guidance, no eval-threshold concept, no data-contract link. Specs are prose; "tests" are only tasks the agent may skip.
- No enforcement: verify is an LLM review of spec vs code, not a gate. No push guard (that is D).
- Creds-bound verification (BQ, Artifactory) cannot run in-tool.

## Failure modes
- Ceremony on small tasks -> user skips it -> spec rot; archived specs drift from reality.
- Two ADR systems (openspec design.md vs domain-modeling ADR) -> confusion.
- Per-repo adoption stalls in shared repos (1 user, 4 repos, maintainers differ).
- Prose scenarios pass review while no executable check exists.

## Combine with bank
- C + E: C supplies the spec/change structure; E's CLAUDE.md lists the domain verify commands. Cheapest honest combo.
- C + A: `paths:` rules (`**/*.tf`, `**/dag.yaml`) inject the DE verify recipes that the tool lacks, and tell the agent which check each scenario must name. Zero code.
- C + D: D's `## done` gates enforce what `/opsx:verify` only suggests.
- C vs B: B's skill duplicates the spec-writing half; do not do both.
- Recommendation: C only for medium+ changes (T1, T4, T5); skip for T2/T3.

## View on draft Q1 (per domain)
- Spine "spec with AC naming an executable check": agree; that is exactly what OpenSpec scenarios become if the template demands a check per scenario.
- dbt (unit_tests + contracts + data tests): agree; unit_tests at 0 today is the biggest win.
- Orchestration (dry-run + DAG integrity): agree; add that dry-run is only reachable with Artifactory token, so flag as unverified in CI-less cases.
- IaC (validation, conftest, terraform test): agree; plan-as-artifact fits tasks.md.
- MLOps (eval gate + contracts): agree, but gate must live in the pipeline, not the spec.
- Skips (BDD, formal, type-driven): agree. Note OpenSpec's scenario syntax looks Gherkin-like; use it only as AC wording.
- Draft omits team adoption; that is the one gap C fills.

## Verdict
Worth it only as an optional, per-repo, team-agreed layer for larger changes, paired with E and A. Not a core solution for a solo DE across 4 repos.
