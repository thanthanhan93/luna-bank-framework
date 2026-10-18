# 0035: Agent big picture: verify directions and system boundaries

- **Status:** Proposed (2026-10-18)
- **Source:** reports [brief](../reports/2026-10-18-agent-big-picture/brief.md), advocates ([A](../reports/2026-10-18-agent-big-picture/advocate-a.md), [B](../reports/2026-10-18-agent-big-picture/advocate-b.md), [C](../reports/2026-10-18-agent-big-picture/advocate-c.md), [D](../reports/2026-10-18-agent-big-picture/advocate-d.md)), critics ([A](../reports/2026-10-18-agent-big-picture/critics-a.md), [B](../reports/2026-10-18-agent-big-picture/critics-b.md), [C](../reports/2026-10-18-agent-big-picture/critics-c.md), [D](../reports/2026-10-18-agent-big-picture/critics-d.md))

## Context
User 2026-10-18: "các đề xuất agent vẫn chưa tối ưu, at least là chưa nhìn ra toàn cảnh của project, đưa ra giải pháp nhưng sau đó nhận ra chưa nhìn thấy 1 số khía cạnh ... ví dụ code xong nhưng tổng thể thiết kế ko sạch, có thể cần refactor".
Miss patterns: P1 (replace without inventory of outputs/consumers), P2 (patching a churning region / pace), P3 (premise recorded as fact), and Debt (restated facts that drift, duplicate procedures).
Method: per direction 1 advocate + 2 critics (sonnet reviewer, opus red-team), blind replay on historical artifacts where possible.

## Direction A: critic + text
- **Decision:** INTEGRATE trimmed `agents/critic.md` edit (+3/-1, branch `abp-critic-inventory`, commit `f865213`). Keep rule `redesign-option-space-bias.md:12`.
- **Critics:** opus red-team CHANGES (trim S1 to inventory + premise tags; reject S2 invariants and rule line 12 deletion).
- **Evidence:** Replay R1 on artifact `6a7afd5` (spike F ADR, 3 sonnet runs old X vs new Y):
  | Finding | old X (3 runs) | new Y (3 runs) |
  |---|---|---|
  | (a) handoff-doc cleanup dropped | 0/3 | 2/3 |
  | (b) same-branch/main/detached claim | 3/3 | 2/3 |
  | (c) taken items cut by the cap | 0/3 | 0/3 |
  | `INVENTORY:` line present | n/a | 3/3 |
  | `STATE_WARN` check dropped, no replacement | 0/3 | 3/3 |
  Replay R2 (artifact `44574f9`, premise "opencode has no transcript", fixed in `a104a2b`): old critic 0/3, new critic 0/3; the new critic printed INVENTORY in 3/3 but none tied it to the premise. Two of three new-critic runs found that bank.mjs:211 tells the user to `/clear`, a Claude-only command (not in the answer key; unscored).
  Conclusion: the new text helps P1 (dropped outputs), not P3 (premise inside a code comment). Note: replays ran an earlier, longer draft of the new critic (extra churn line and red-flags line, later trimmed per the opus red-team); the trimmed text was not replayed.
- **Rejected:** S2 CLAUDE.md invariants (unmeasured trigger; test deletion was in `949e9e7`, not `6a7afd5`); S3 Claude built-ins `/review`, `/simplify` (diff-scoped, dropped outputs are absences not diff bugs); S6 PR template checklist (bypassed by `gh pr create --body`); deleting rule line 12 (only text active at option evaluation; inconclusive evidence).

## Direction B: gate
- **Decision:** DON'T BUILD the gate. Keep user rule `check-pr-merged-before-push.md` (not retired). Revisit trigger: a commit lands on a merged PR's branch again, or a catch-up conflict costs >10 min; cheapest form then is a one-line `gh pr view <n> --json state,mergeable` step in the PR procedure, not a hook.
- **Critics:** sonnet reviewer CHANGES (BUILD none), opus red-team REJECT (BUILD none).
- **Evidence:** Catches 0/2 dropped-output misses and 0/4 reversals (only merge mechanics, 2-7 min fix). Merged-PR check duplicates working rule (0 repeats in 14 merges since 10-17 22:11). Wrong cwd in 7/33 push/PR calls (runs from main, gate stays silent). PreToolUse `additionalContext` lands after push ran. `merge-tree` misses semantic overlap (#22×#23 clean). GitHub native `mergeable` exists (12/12 open PRs mergeable).
- **Rejected:** gate-as-specified (wrong cwd in 7/33 calls, runs after push in PreToolUse, misses semantic overlap); merged-check-only hook (rule `check-pr-merged-before-push.md` already works with 0 repeats); ADR-ids-per-branch (misses P2: ADR 0034 was committed after #15 merged).

## Direction C: design debt
- **Decision:** C1 INTEGRATE link test (`bin/docs.test.mjs`) + delete restatements, and INTEGRATE `isStub` anchor fix (branch `abp-docs-integrity`, commit `7c41718`, stacked on PR #26). C2 DEFER with revisit trigger (revisit if regex misses a real log again). C3 INTEGRATE LATER after #23 and #29 merge (`agent-skills/curate/SKILL.md` owns procedure; shrink/delete `curator.md`). C4 DON'T.
- **Critics:** sonnet reviewer & opus red-team both CHANGES (C2 silent overwrite risk across subagents sharing session ID; C3 timing after PRs #23/#29).
- **Evidence:** 5 broken relative links found on main; `isStub` regex `/-stub-[\w-]+\.md$/` misfired on real log `2026-10-18-0615-opencode-log-stub-export.md`; curate procedure has 14 double edits across 23 commits; C4 trigger caught 0/4 historical reversals (fires were own PR critic commits).
- **Rejected:** C1 (b) in-place value fixes (drifts again without single owner); C1 (d) GitHub Action lychee (external tool, private repo lacks CI); C2 (c) stdin log verb now (subagents share `CLAUDE_CODE_SESSION_ID`, silent overwrite risk, 6 patches quiet since 06:11); C4 churn nag (0/4 pre-reversal accuracy, high noise on PR critic commits).

## Direction D: pace
- **Decision:** BUILD NOTHING (S2 lock, S3, S5 rejected). Pace policy S1 is a user decision, not rejected.
- **Critics:** sonnet reviewer & opus red-team both CHANGES on S3 (hub noise, buffer overflow), agree to defer S1 to user.
- **Evidence:** S3 touched files measured on 13 claimed branches: hub files in 8/13 (`bank.mjs`), clipped at 110 chars, overflows opencode 10k buffer (9897+475) and risks 5s timeout, replayed 0/3 incidents. Line rework floor ~8% (166/2154), 3% from concurrent branches. Live evidence: 12 open PRs (#21-#32), 9 touching `bin/bank.mjs`. User quote at `user-msgs:205` "mình đang xử lý song song quá nhiều problem … sợ ko đảm bảo quality", `:207` "mình đang lồng việc vào việc".
- **Rejected:** S2 git lock / S5 pre-merge test (over-constrains local workflow, tests pass on main anyway); S3 session-start touched files (hub noise, buffer overflow, 0/3 replay).

## Consequences
- **Changes:** `agents/critic.md` gains replaced output/consumer inventory and premise tags (+3/-1). `bin/docs.test.mjs` prevents broken relative links; doc restatements deleted; `isStub` regex anchored. Curate procedure merges into `agent-skills/curate/SKILL.md` after #23/#29 merge.
- **Left open:** User decision on pace policy S1 ("one concept-changing PR per area at a time"). User decision on rewording user-owned rule `review-discussion-style.md:10` to allow read-only impact checks during proposal discussion. Mechanical check of `INVENTORY:` deferred until a critic omits it on a replace artifact. Gate (B) not built; revisit trigger above.
