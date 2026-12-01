# Orchestrate: one backlog item per run, item worktree as integration

Status: accepted 2026-10-25 ("yess!!!!!").
Source: review of the 3-item /orchestrate run, `~/bank/docs/luna-bank-framework/reports/2026-10-25-orchestrate-session-review-audit.md`; backlog `orchestrate-skill-fixes-lessons-from-3-item-run-2026-10-25-m`.
Amends: `docs/proposals/2026-10-24-orchestrate-briefs.md` (pre-edit block, verify cadence).

## Problem
One run took 3 backlog items; the skill takes one.
Most breakages came from that:
- three items sharing files went on one branch;
- disjoint calls ran in parallel in one worktree, and two docs agents read files mid-edit and reported false stale code;
- verify ran per batch; commit 3f8e959 carried 2 failing tests;
- one brief stated as done a fact a later call creates.

Independent of item count:
- docs calls edited 4-5 files against the `≤2 files` rule, harmlessly;
- one haiku asked "Should I continue with the task as briefed?" after the pre-edit block's "stop ... before editing";
- the skill logged at the end; the protocol logs right after a bank-state change (`protocol/protocol.md:34`).

## Decision
1. One backlog item per run; given several, main asks the user to pick one or open one session per item.
2. The item's worktree `.worktrees/<item-slug>-<MMDD>` is the PR branch and the integration; no `<item>-integration`.
   Sequential tasks run in it; each parallel task gets its own worktree from the item branch's HEAD, merged back and verified there; a conflict gets a fix call.
3. Verify and commit after each call or merged parallel batch, only on green; main commits, subagents never (the 3-item run: 6 commits by main, 0 by subagents).
4. Brief: the pre-edit block goes; one line allows a stop only on a concrete blocker named with `file:line`.
   Template: "test to add (docs-only: none)".
5. Calls run in dependency order; no brief states as done what a later call creates.
6. The skill drops its log step; the protocol sets log timing.
7. Rule `integration-branch-for-multi-task`: parallel tasks merge into the item's worktree.
8. Rule `subagent-task-size`: split an item into tasks, parallel when disjoint and independent; a docs-only call has no file cap; tests before each commit; critic range `origin/main...HEAD`.

## Rejected
- Multi-item runs (one worktree and PR per item; items sharing code may share one): a first draft on branch `orchestrate-skill-fixes-1025` grew inconsistent with the rules; the user agreed to drop it ("vấn đề lần này có vẻ nằm ở nhận quá nhiều back log?").
- Parallel calls in one worktree: agents read each other's half-done files.
- An Explore step pairing `docs/overview/*.html` with `docs/overview/specs/*.json`: repo-specific, not skill material.

Revisit if users often need several items in one run.
