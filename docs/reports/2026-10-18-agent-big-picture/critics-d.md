# Critic verdicts on direction D (advocate-d.md), 2026-10-18
Critics: sonnet reviewer and opus red-team. Both returned CHANGES on S3 and both agree to defer S1.

## Decision (orchestrator)
- **S1 policy, S2 lock, S5 pre-merge test: DON'T.** User policy call, data below.
- **S3 (files touched by `[taken]` items, at session start): DON'T.** Both critics measured it on today's 13-14 claimed branches.
  - It is mostly hub files: bank.mjs in 8 of 13, bank.test.mjs in 5.
  - It would be clipped: lines are 92-114 chars against `clip(…,110)` (bank.mjs:100).
  - It collides with `backlog-tags-usage` (#24).
  - It would push the opencode rules context over `OUT_MAX`: measured 9897 + 475 > 10000 chars in a worktree.
  - Its git calls can exceed the 5 s opencode timeout (bank.js:10), which drops the whole rules block.
  - It replayed 0 of 3 real cases: `[taken]` has existed only since #18 (07:04), after every incident.
- **Better signal, if any:** the ADR ids a branch changes (opus). Today that gives 3 tags on 13 lines, and they flag the real #22×#23 conflict (both touch ADR 0034). This is a PR-time concern, so it belongs to direction B, not to the session-start context.
- **Pace evidence for the user:**
  - Line rework is ~8% (166/2154). That figure is a floor: right-censored, and it counts html bulk. About 3% comes from concurrent branches. No git PR pair caused one of the 4 big reversals.
  - Even so, the user named pace as a quality risk: user-msgs:205 (10-17 05:39) "mình đang xử lý song song quá nhiều problem … sợ ko đảm bảo quality", :207 "mình đang lồng việc vào việc". So single-session misses and pace overlap at the session level, not the git level.
  - Live evidence at 11:34 today: 12 PRs open at once (#21-#32), 9 of them touch bin/bank.mjs.

## Claims re-checked
- Confirmed:
  - 12 of 20 PRs went from open to merged in ≤2 min.
  - `node --test` is green on the #8 and #18 merge commits.
  - Claim binds only claimers (bank.mjs:24,145).
  - S3 would reach opencode (bank.js:37).
  - 133/190 PR pairs share a file.
  - Timeline 04:54-04:56 ("yes cả 2").
- Not reproduced: the handoff's "~20% rework" (method differs; neither is a measure of harm).
- Unverified: 28 sessions with 5 concurrent; the #15 and #17 replays.

## Open question for the user
- Policy S1 ("one concept-changing PR per area at a time"): keep the pace and rely on PR-time surfacing, or adopt a rule? A rule needs a definition of "concept-changing" (ADR-only covers 3/20 PRs).
- Stale claims have no expiry (retrieval-options claimed 23h ago, no commits). Track as a backlog item; not part of D.
