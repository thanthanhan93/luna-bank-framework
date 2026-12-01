# Orchestrate audit fixes: scope options

Goal (user's words): "làm task này orchestrate-fixes-from-oct-31-audit-severity-threshold-revi phân tich và cải thiện hệ thống" - done when "bao h có pr".
Backlog intent: each candidate fix (severity-threshold stop, telemetry channel, PreCompact log gate, flaky-timeout root fix) has a merged PR or a recorded rejection with its reason.

Source: `~/bank/docs/luna-bank-framework/reports/2026-10-31-overnight-session-audit.md` (candidate fixes L321-356, L424-432; tradeoffs L452-471; lessons L434-450) and criteria `docs/proposals/2026-10-31-session-audit-criteria-spec.md`.
Editable targets in this repo: `agent-skills/orchestrate/SKILL.md`, `agents/critic.md`, hooks under `hooks/`, `bin/`.
Fix 2 (flaky timeout) landed in PR #204.

## Candidate fixes (evidence from the audit)

| # | Fix | Evidence | Target |
|---|---|---|---|
| 9, 18 | brief lists exact file set and edge cases | both audits; strongest | orchestrate SKILL step 3 brief rule |
| 10 | critic runs and quotes a verification command each round | sonnet critic ran 0/9, opus 9/9 | agents/critic.md |
| 15 | orchestrator quotes command output for its own claims (PR body, report) | both audits | orchestrate SKILL steps 4, 6 |
| 14 | stacked PR: sync bottom-up | seen once, 2.76M tokens | orchestrate SKILL step 6 |
| 16 | worktree path rule | seen once; may duplicate rule worktree-from-origin | orchestrate SKILL step 2 |
| 12 | auto-mode push/PR allowlist or queue | one session, ~45 min; security tradeoff | auto-mode skill / settings |
| 17 | cap general-purpose audit agents | seen once | orchestrate SKILL models |
| 1 | severity-threshold stop | ~10 rounds overnight; none at current scope | SKILL step 5, critic.md |
| 3 / 11 | cap plan agents / enforce plan review (conflict) | 4.3M now; late HIGH only without plan review | SKILL step 2 |
| 5, 6, 7 | PreCompact gate, stub/log match, per-round log line | classes not seen in Nov 1 pass | hooks, wrapper |
| 8, 13 | telemetry JSONL incl. handback channel | audit costs ~15 min/54k tokens; "a direction" | new module + hooks |
| 4 | merge docs-fix into code-fix call | class 4 already improved | SKILL |

## Decision

Chosen: option A narrowed. Both critics ranked A first; their M and L findings are applied.
Option A: one PR shipping the fixes seen in both audits as SKILL.md text edits, every other fix recorded rejected-for-now with its reason.

Shipped, in `agent-skills/orchestrate/SKILL.md`:
- Fix 9/18: edge-case gap only (step 3). The file-list part is already in step 3 and the global `implementer-brief` skill.
- Fix 10: target moved from `agents/critic.md` to step 5. The audit's 0/9 case was `code-review`'s Standards axis (audit L295), a skill outside this repo; `critic.md` already says Run and is not live on merge.
- Fix 15: shipped narrower than audit L429: PR body and final report (step 6), not logs.

Rejected for now (audit file `~/bank/docs/luna-bank-framework/reports/2026-10-31-overnight-session-audit.md` line refs):
- **14 stacked-PR**: step 6's Stacked PR rule covers retargeting only, not sync direction; rejected for now because seen once (audit L448 waits for a second occurrence).
- **16, 17, 12**: seen once, L448. Fix 12 also widens the security surface, L459.
- **1 severity-threshold stop**: value low at current scope, L438, L463. Step 5 already treats only `[high]` as blocking and caps rounds.
- **3 and 11**: they conflict, decide together, L465. Plan review runs in step 2 only when a plan is newly written; a plan found via `Plan:` is not reviewed, so 11 is partly met. Rejected for now because it conflicts with 3.
- **5, 6, 7**: classes 5-7 not seen in the Nov 1 pass, L379-381, L466-467.
- **8, 13 telemetry**: a direction, not decided, L337, L450.
- **4**: class 4 already improved, L469.
