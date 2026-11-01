# Orchestrate audit fixes: scope options

Goal (user's words): "làm task này orchestrate-fixes-from-oct-31-audit-severity-threshold-revi phân tich và cải thiện hệ thống" - done when "bao h có pr".
Backlog intent: each candidate fix (severity-threshold stop, telemetry channel, PreCompact log gate, flaky-timeout root fix) has a merged PR or a recorded rejection with its reason.

Source: `~/bank/work/luna-bank-framework/docs/2026-10-31-overnight-session-audit.md` (candidate fixes L321-356, L424-432; tradeoffs L452-471; lessons L434-450) and criteria `2026-10-31-session-audit-criteria-spec.md`.
Editable targets in this repo: `agent-skills/orchestrate/SKILL.md` (57 lines), `agents/critic.md` (31 lines), hooks under `hooks/`, `bin/`.
Fix 2 (flaky timeout) already landed in PR #204.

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

## Options

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| A | One PR: fixes 9/18, 10, 15, 14 as SKILL/critic text edits; all other fixes recorded deferred or rejected, each with reason | Evidence-backed fixes shipped; small diff; closes item | Defers severity stop, telemetry, PreCompact gate |
| B | A plus fix 1 (severity-threshold stop) and fix 11 (plan review enforced) | Covers the item's title fix | Fix 1 has no evidence at current scope; adds SKILL text |
| C | A plus telemetry JSONL (8, 13) as code + hooks | Cheaper audits long term | Large; direction undecided; new module to maintain |
| D | Nothing shipped; record rejections only | Zero risk | Does not improve the system; no PR with change |

Each fix without a shipped change gets a recorded rejection or deferral reason in the PR body (and the backlog item Todo).
