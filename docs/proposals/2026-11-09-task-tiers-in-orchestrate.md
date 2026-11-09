# Task tiers in orchestrate and auto-mode

- Date: 2026-11-09
- Status: draft proposal
- Item: task-tiers-1109
- Decision record (winner, rejected, facts): `/Users/than.an/bank/work/luna-bank-framework/docs/2026-11-09-simple-vs-complex-task-tiers-report.md`, section `## Decision`

## Problem

Auto-mode routes every goal through orchestrate by skipping its Entry gate.
Orchestrate runs the full planning pipeline (proposal M, proposal reviewer L, planner M, plan reviewer L) regardless of task size.
For simple edits where files and behaviours are already known, this planning and review overhead inflates session cost and Opus turns without catching defects.
Plan review on large plans caught real high-severity defects, so dropping plan review universally is rejected.
The workflow needs a clear definition of simple versus complex tasks, a lightweight path for simple tasks, and an escalation mechanism when a simple task encounters complexity.

## Decision Summary

Two tiers decided by the main session at `orchestrate` step 2:
- **Simple**: passes all four checkable conditions.
- **Complex**: any condition fails or cannot be verified.
- **Simple flow**: no proposal, no planner, no plan review. Main writes briefs directly via `implementer-brief`, dispatches implementer S (M if uncertain), runs step 4 verify, diff review (step 5), one fix round, then PR.
- **Escalation**: simple escalates to complex if implementer reports a design blocker, a fix needs a file outside the brief, or a second fix call is needed.
- **Complex flow**: unchanged from today.
- **Auto-mode**: stops skipping orchestrate's Entry gate, cites orchestrate's tier definition, runs Idea phase step 4 proposal and its L review only for complex tasks.

## Concrete edits per file

### 1. `agent-skills/orchestration/orchestrate/SKILL.md`

#### Section: `## Entry gate` (lines 12-21)
- **Change**: Unchanged.
- Gate conditions 1-4 remain the entry filter for whether orchestrate should run at all.

#### Section: `## Loop per request`, Step 2 (lines 34-42)
- **Change**: Define the two tiers right after worktree setup and claiming the item. Step 2 owns the definition of simple versus complex.
- **Add definition**:
  - Main session classifies the item as **Simple** or **Complex**.
  - **Simple** (all four conditions hold):
    1. No open design choice.
    2. Every brief writable now from opened `file:line` references in at most 5 tool calls.
    3. At most 3 implementer calls under the task-size cap (one behaviour + test per call, <=2 non-test files), or one docs/skill topic.
    4. No shared contract (`docs/spec/`, `protocol/`, ADR, CLI argument shape, multi-CLI adapters/hooks).
  - **Complex**: any condition fails or cannot be verified.
- **Add simple flow**:
  - No proposal, no planner agent, no plan reviewer agent.
  - Main session writes each brief directly using `Skill({ skill: 'implementer-brief' })`.
  - Sequential calls run in the item worktree; parallel calls (disjoint files, no dependency) get task worktrees as today.
  - Skip to step 3 (implement).
- **Add escalation rule**:
  - A simple task escalates to complex if:
    1. Implementer reports a design blocker.
    2. A fix call needs a file outside the brief.
    3. A second fix call is needed on the same step.
  - On escalation: keep existing commits, invoke planner M on what was learned, run plan review L, and continue under complex flow.
- **Complex flow**:
  - Existing step 2 procedure runs unchanged (proposal if design decision exists, planner M, plan reviewer L, plan check, split gate).

### 2. `agent-skills/orchestration/auto-mode/SKILL.md`

#### Line 15
- **Change**: Stop skipping the Entry gate; cite orchestrate's tier definition.
- **Old text**:
  `Run Idea phase when it applies, then orchestrate (read ~/.claude/skills/orchestrate/SKILL.md) with the deltas below; skip its Entry gate.`
- **New text**:
  `Run Idea phase when it applies, then orchestrate (read ~/.claude/skills/orchestrate/SKILL.md) with the deltas below; orchestrate step 2 owns the tier definition (simple vs complex).`

#### Section: `## Idea phase`, Step 4 (lines 26-27)
- **Change**: Proposal and L reviewer run only for complex tasks. Simple tasks skip proposal and plan review.
- **New text**:
  `orchestrate step 2 adds the item (Intent from the winning approach) or uses the item the goal names (a decision item: rewrite its Intent to the winner's file-change finish line), then worktree and claim. For a complex task: an M Agent writes the proposal (path per orchestrate step 2), one reviewer (L, stance reviewer) checks it against the user's goal, and high findings go to one revise call (M); continue at orchestrate step 2 planning. For a simple task: skip proposal and proposal review; continue directly at orchestrate step 2 simple flow.`

#### Section: `## Checkpoints` table (lines 34-50)
- **Row "Step 2 fresh split approval"**: Update to note that simple tasks have no plan review; main's brief split stands as approval.
- **Row "Step 2 plan check design choice"**: Clarify that design choices escalate simple tasks to complex per orchestrate step 2.

### 3. `agent-skills/orchestration/orchestrate/references/planning.md`
- **Status**: Untouched.
- `planning.md` applies only to level-1 plans (large plans with slices), which are by definition complex tasks.
- No tier definition or simple flow changes belong in this reference file.

### 4. `agent-skills/orchestration/pick-model/SKILL.md`
- **Status**: Untouched.
- Task rows already define `implementer` S/M, `writing-plans` M, `reviewer` M/L, and `thinker` L.
- Simple flow reuses existing task rows: implementer S (medium effort), implementer M (high effort if uncertain), reviewer M (code/doc review).
- No new band or effort rules needed.

## Consumer audit

Checking every consumer of affected lines and phrases (`skip its Entry gate`, `plan declined`, `plan review`, `orchestrate` step 2 citations):

| Consumer | Location | Current text / usage | Needed change |
|---|---|---|---|
| `agent-skills/orchestration/auto-mode/SKILL.md` | line 15 | `skip its Entry gate` | Remove phrase; cite orchestrate tier definition |
| `agent-skills/orchestration/auto-mode/SKILL.md` | line 26 | Proposal + L review unconditional in step 4 | Gate proposal + L review on complex tier |
| `agent-skills/orchestration/auto-mode/SKILL.md` | line 43 | `The plan's one review ... stands as approval` | Note simple flow has no plan review; main split stands |
| `agent-skills/orchestration/orchestrate/SKILL.md` | lines 34-42 | Step 2 split with unconditional planner/plan review | Add tier classification, simple flow, escalation |
| `agent-skills/orchestration/orchestrate/references/planning.md` | line 9 | `the "plan declined" path in SKILL.md step 2` | None; line points to declined path which stays intact |
| `rules/global/keep-the-smallest-change.md` | line 3 | Mentions fix requests | None; rule is global instruction, consistent with tiering |
| `eval/` test cases | whole dir | Search for `skip its Entry gate` | No eval cases assert this specific string |
| `docs/spec/` | whole dir | Specification docs | No spec mentions auto-mode skipping orchestrate entry gate |

## Finish line

1. `orchestrate/SKILL.md` step 2 defines simple versus complex task tiers with the four checkable conditions, simple flow (no proposal, planner, or plan review), and escalation conditions.
2. `auto-mode/SKILL.md` line 15 no longer contains `skip its Entry gate`.
3. `auto-mode/SKILL.md` Idea phase step 4 gates proposal and L reviewer on complex tasks only.
4. `auto-mode/SKILL.md` Checkpoints table reflects simple flow approval without plan review.
5. `references/planning.md` and `pick-model/SKILL.md` remain untouched and consistent.
6. `node bin/bank.mjs check` passes without warnings.

## Open

- Re-measure role cost split across sessions after the change (Oct 22 baseline: Opus turns 52-82% of session cost, critic agents $0.4-1.4/session).
- Measure small-plan review outcomes and defect catch rate on simple tasks (all 7 small plans audited were UNKNOWN).
