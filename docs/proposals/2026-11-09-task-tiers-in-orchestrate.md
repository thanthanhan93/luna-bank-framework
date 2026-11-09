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
- **Simple**: passes all four checkable conditions when step 2 finds no existing plan.
- **Complex**: any condition fails or cannot be verified, or the item already has a plan or parent.
- **Simple flow**: no proposal, no planner, no plan review.
Main session writes briefs directly via `implementer-brief`, dispatches implementer S (M if uncertain), runs step 4 verify, diff review (step 5) with one fix round, then PR.
Interactive orchestrate shows the split in <=5 lines then proceeds to step 3.
Auto-mode treats main session's brief split as approval without asking the user.
Simple-tier docs, skills, and specs get one M `reviewer` at step 5; complex keeps M and L reviewers.
- **Escalation**: simple escalates to complex if implementer reports a design blocker, a fix needs a file outside the brief, or a second fix call is needed for the task's own tests and checks (step 4).
Step 5 review fixes do not count toward escalation.
- **Complex flow**: unchanged from today.
- **Auto-mode**: runs Entry gate on the concrete change after Idea phase step 3, or immediately when the goal is already a concrete change.
Gate condition 4 fail: edit directly and open the PR without item, planner, or plan review.
Any other gate fail: final report, stop.

## Concrete edits per file

### 1. `agent-skills/orchestration/orchestrate/SKILL.md`

#### Section: `## Entry gate` (lines 12-21)
- **Change**: Unchanged.
- Gate conditions 1-4 remain the entry filter for whether orchestrate should run at all.

#### Section: `## Loop per request`, Step 2 (lines 34-42)
- **Change**: Define the two tiers right after worktree setup and claiming the item. Step 2 owns the definition of simple versus complex.
- **Routing**:
  - A claimed item with a `Plan:` line or a `Parent:` header is complex (`references/planning.md` applies to level-1 plans and `Parent:` items).
  - Tier check runs only when step 2 finds no plan.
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
  - In interactive orchestrate: show the split (task, calls, files, depends-on) in <=5 lines, then proceed to step 3.
  - Diff review at step 5 allows one fix round.
- **Add escalation rule**:
  - A simple task escalates to complex if:
    1. Implementer reports a design blocker.
    2. A fix call needs a file outside the brief.
    3. A second fix call is needed for the task's own tests and checks (step 4).
  - Step 5 review fixes do not count toward escalation.
  - On escalation: keep existing commits, invoke planner M on what was learned, run plan review L, and continue under complex flow.
- **Complex flow**:
  - Existing step 2 procedure runs unchanged (proposal if design decision exists, planner M, plan reviewer L, plan check, split gate).

### 2. `agent-skills/orchestration/auto-mode/SKILL.md`

#### Line 15
- **Change**: Stop unconditional skipping of Entry gate; specify gate timing and cite orchestrate's tier definition.
- **New text**:
  `Run Idea phase when it applies, then orchestrate (read ~/.claude/skills/orchestrate/SKILL.md) with the deltas below; orchestrate step 2 owns the tier definition (simple vs complex). In auto-mode the Entry gate runs on the concrete change after Idea phase step 3 (or at once when the goal is already a concrete change). Gate condition 4 fail (edits settled): edit directly and open the PR, no item, planner or plan review. Any other gate fail: final report, stop.`

#### Section: `## Idea phase`, Step 4 (lines 26-27)
- **Change**: Proposal and L reviewer run only for complex tasks. Simple tasks skip proposal and plan review.
- **New text**:
  `orchestrate step 2 adds the item (Intent from the winning approach) or uses the item the goal names (a decision item: rewrite its Intent to the winner's file-change finish line), then worktree and claim. For a complex task: an M Agent writes the proposal (path per orchestrate step 2), one reviewer (L, stance reviewer) checks it against the user's goal, and high findings go to one revise call (M); continue at orchestrate step 2 planning. For a simple task: skip proposal and proposal review; continue directly at orchestrate step 2 simple flow.`

#### Section: `## Checkpoints` table (lines 34-50)
- **Row "Step 2 fresh split approval"**: Main session's brief split stands as approval (no user ask); continue at step 3.
- **Row "Step 2 plan check design choice"**: Clarify that design choices escalate simple tasks to complex per orchestrate step 2.
- **Row "Step 5 review triage and 'max 2 rounds, then ask'"**: Add rule that a simple-tier docs/skills/specs task gets one M `reviewer`; complex keeps M and L reviewers. Review fixes allow one fix round and do not count toward step 4 escalation cap.

### 3. `agent-skills/orchestration/orchestrate/references/planning.md`
- **Status**: Untouched.
- `planning.md` applies to level-1 plans and items with a `Parent:` header whose parent's plan is level-1, which are complex tasks by definition.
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
| `agent-skills/orchestration/auto-mode/SKILL.md` | line 15 | `skip its Entry gate` | Remove unconditional skip; gate runs on concrete change; cite tier definition |
| `agent-skills/orchestration/auto-mode/SKILL.md` | line 26 | Proposal + L review unconditional in step 4 | Gate proposal + L review on complex tier |
| `agent-skills/orchestration/auto-mode/SKILL.md` | line 43 | `The plan's one review ... stands as approval` | Note simple flow has no plan review; main split stands as approval |
| `agent-skills/orchestration/auto-mode/SKILL.md` | line 48 | Step 5 review triage runs M and L for docs/skills/specs | Simple tier gets one M reviewer; complex keeps M and L; one review fix round |
| `agent-skills/orchestration/orchestrate/SKILL.md` | lines 34-42 | Step 2 split with unconditional planner/plan review | Add tier classification, simple flow, escalation |
| `agent-skills/orchestration/orchestrate/references/planning.md` | line 9 | `the "plan declined" path in SKILL.md step 2` | None; line points to declined path which stays intact |
| `docs/overview/specs/11-backlog-orchestrate.json` | lines 104, 247 | Diagram snapshot citing Entry gate and fresh split lines | Stale snapshot pinned to old revision; acceptable to leave as-is |
| `docs/overview/11-backlog-orchestrate.html` | whole file | Rendered diagram artifact for overview specs | Stale snapshot pinned to old revision; acceptable to leave as-is |
| `eval/` test cases | whole dir | Search for `skip its Entry gate` | No eval cases assert this specific string |
| `docs/spec/` | whole dir | Specification docs | No spec mentions auto-mode skipping orchestrate entry gate |

## Finish line

1. `orchestrate/SKILL.md` step 2 defines simple versus complex task tiers with the four checkable conditions, routing for planned/parent items, simple flow (no proposal, planner, or plan review), and escalation conditions.
2. `auto-mode/SKILL.md` line 15 replaces unconditional skip with Entry gate execution on concrete change and direct edit on condition 4 fail.
3. `auto-mode/SKILL.md` Idea phase step 4 gates proposal and L reviewer on complex tasks only.
4. `auto-mode/SKILL.md` Checkpoints table reflects simple flow approval without plan review and one M reviewer for simple docs/skills/specs.
5. `references/planning.md` and `pick-model/SKILL.md` remain untouched and consistent.
6. `node bin/bank.mjs check` adds no new warnings.

## Open

- Re-measure role cost split across sessions after the change (Oct 22 baseline: Opus turns 52-82% of session cost, critic agents $0.4-1.4/session).
- Measure small-plan review outcomes and defect catch rate on simple tasks (all 7 small plans audited were UNKNOWN).
