# Critic verdicts on direction C (advocate-c.md), 2026-10-18
Two critics reviewed the report: a sonnet reviewer and an opus red-team. Both returned CHANGES. Their claim checks are below; the orchestrator verified the `isStub` regex and the open PRs.

## Decisions (orchestrator, after critics)
- C1 doc drift: INTEGRATE.
  - Add the link test as `bin/docs.test.mjs` (runs under `node --test`; not in `bank check`, which lints only the bank).
  - Fix only the links that #26 does not fix. #26 (branch `docs-links-node-floor`, OPEN) fixes spec README:77 and ADR 0032:24, and replaces the 0003 link with a full GitHub URL, which must be kept.
  - Branch C from `origin/docs-links-node-floor` (stacked on #26).
  - For drifted facts, prefer deleting the restatement and pointing to its owner. Do not delete content in `docs/overview/*.html`: the user asked for those newcomer explainers (user-msgs:1291,1310,1339).
  - Done-greps must use `--exclude-dir=reports`.
- `isStub` misfire: INTEGRATE NOW.
  - `bin/bank.mjs:68` `/-stub-[\w-]+\.md$/` matches the real log `2026-10-18-0615-opencode-log-stub-export.md`.
  - Anchor it to the format bank.mjs:322 writes: `<YYYY-MM-DD>-<HHMM>-stub-<id>.md`, the same shape as the lookahead in lines 279/284.
  - Add a test.
- C2 log keyed by session id: DEFER.
  - Risk (opus): an overwrite-by-id verb silently erases logs. Subagents share the parent's `CLAUDE_CODE_SESSION_ID` (verified: same id in parent and critic env). A delta-only rewrite also loses content.
  - Agents that ignore a new verb produce stubs every session, the "always stub" cost already rejected (`~/bank/knowledge/luna-bank-framework/memory-bank-decisions-2.md`, "Log capture").
  - The user approved "minimal fixes" (O1) for log capture at 05:27 (bank log 0527-log-capture-review:8).
  - The 6 patches came in 3 episodes; the region has been quiet since 10-18 06:11.
  - Trigger to revisit: the regex misses a real log again. Then prefer `bank.mjs log-path <slug>` (prints the name only; the agent keeps Write/Edit), or take the id from hook JSON `session_id` (Claude) and `e.sessionID` (adapters/opencode/bank.js:35).
- C3 one owner for the curate procedure: INTEGRATE LATER, after #23 and #29 merge.
  - Both PRs edit curate SKILL.md, and #23 edits curator.md.
  - Owner is `agent-skills/curate/SKILL.md` (the user wanted curate as its own skill, user-msgs:473).
  - Lazier shape: delete curator.md and point spec README:119,:157,:164 and docs/overview/memory.html:279,:305 to SKILL.md.
  - P1 inventory, since these facts exist only in curator.md:
    - the :11 rationale (session end is undetectable, so a re-read must be harmless);
    - the :23 interrupted-run note;
    - the step-6 over-budget pointer to README#lesson-lifecycle;
    - the Reference table (line 50 has `logs: snapshot`).
    
    Mark each as moved or dropped.
  - Also `.claude/skills/orchestrate/SKILL.md:25` and curator.md:11 mention the log.
- C4 churn trigger: DON'T. It fired before 0 of the 4 reversals; every firing was a PR's own critic-fix commits.

## Claims re-checked by critics
- Confirmed:
  - 5 broken links (scan run on main);
  - the curate commit counts: 19, 18, 14 both, 23 union;
  - the log-name drift between README.md:41 and protocol.md:9;
  - the `isStub` misfire;
  - #22 and #23 conflict (merge-tree);
  - `CLAUDE_CODE_SESSION_ID` is set;
  - `OPENCODE_SESSION_ID` appears in the opencode binary (no live run).
- Refuted or unverified:
  - "3 open PRs": there are 12 (#21-#32).
  - The `CHILD_SESSION=1` subagent claim proves nothing.
  - C2 is net -7 lines, not ≤ -15.
- Open PRs overlapping C:
  - #26 links;
  - #29 curate SKILL.md and orchestrate SKILL.md;
  - #25 adapters.md;
  - #30 opencode bank.js;
  - #24, #31, #32 bank.mjs and bank.test.mjs (#32 also the spec README).
