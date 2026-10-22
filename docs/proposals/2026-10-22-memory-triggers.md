# Memory triggers: read, log and write at the right moments

Status: accepted, implemented in branch community-memory-skills.
Analysis: [analysis.md](../research/2026-10-22-community-memory/analysis.md).

## Problem
- Read trigger is one clause, "Look up before guessing" (protocol.md:5).
- Log trigger fires only when work is finished (protocol.md:9), so corrections and decisions are lost.
- Knowledge write is permissive with no condition (protocol.md:12).
- A contradicted note stays active until /curate.

## Decision
Four edits to `docs/spec/memory/protocol.md`, at most 3 lines changed plus 1 new line, no new skill:
1. Line 5: read the bank before asking the user and before claiming something does not exist.
2. Line 9: write or update the session log right after a user correction or settled decision.
3. Line 12: durable means still true next month and not readable from the repo or git.
4. New line: a contradiction goes into the log `Facts:` with the note path; never edit the note. Curate invalidates it with its existing y/n.

## Dissents
- **Skill plus pointer (sonnet and opus reviewers):** better token budget. Risk: a model-invoked skill is the weakest trigger, so we chose inline text.
- **Working-tree `invalid_at` edit (opus reviewer):** faster invalidation. Risk avoided: uncommitted edits block `bank sync` (bin/bank.mjs:789-796) and remove the note from every session's index unreviewed (bin/bank.mjs:479). Cost accepted: a stale note stays active until curate.

## How it is tested
See analysis section 5: four new questions (read-1, read-2, write-1, guard-1), A/B against an origin/main baseline worktree, threshold fixed before running (3 of 15 runs gain, no regression of 2 or more runs).

## Results
Live A/B against an origin/main baseline ran on 2026-10-22; write-1 is the only question that moved (sonnet 0/5 to 5/5, haiku 0/3 to 2/3).
read-1, read-2 and guard-1 show no difference after fixes.
Full regression suite: baseline 52/56, new 53/56; differences only in flaky abstain-1/2/3.
The pre-set threshold is met by write-1 alone.
The read-trigger edit (line 5) has no measurable effect; kept as cheap but unproven.
Details: [analysis section 7](../research/2026-10-22-community-memory/analysis.md#7-results-live-ab-2026-10-22).

## Deferred
- Write nudge in the existing UserPromptSubmit/Stop context-guard, only if the text-only A/B shows a gap.
- Remember skill, working-tree invalidation, separate correction workflow skill: dropped.
