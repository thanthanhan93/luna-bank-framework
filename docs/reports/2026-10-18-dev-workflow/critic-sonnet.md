# Critic: sonnet, stance reviewer (2026-10-18)
VERDICT: CHANGES (apply Q1 corrections; drop B and C this session).
Refs re-read and held: bin/bank.mjs:9 RULES_MAX=100; :229 matchesGlob ponytail; :230-236 pathsOutput; :391-392 url source banned; README.md:72 paths outside budget; da-etl CLAUDE.md:83-100 plan/implementer/reviewer flow; dbt_project.yml contract enforced (line 91, not 90).
Q1: drop "ATDD" label; dbt unit_tests fit T1 logic, contracts only check schema; no offline dbt (BigQuery creds) so parse/compile is the cheap gate; mdg dry-run needs Artifactory token; MLOps baseline must be pinned/versioned. Skip BDD/formal/type-driven: fine.
Scores (helps/build/per-task/enforcement/team/bank fit, 5=best): A 4/5/5/1/1/5 · B 3/3/3/1/2/4 · C 2/2/2/2/4/2 (heavy for T2/T3, adv-C.md:38) · D 4/1/3/5/3/5 (only enforcement; blocked on agent-workflow decisions) · E 4/4/4/1/5/2.
Into the bank: partly. ~/bank: paths: playbooks (A); framework: only if D unblocks; work repos: ADR template + verification commands (E).
Recommended now: PR1 ~/bank de-* paths rules; PR2 da-etl docs/adr + unit_tests example + verification section; PR3 optional paths smoke test. Defer D (agent-workflow), C (team asks), B (advice repeats >2x).
Risks: paths: is file-touch only (Jira-only discussion loads nothing; matchesGlob experimental); no enforcement; RULES_MAX bloat.
