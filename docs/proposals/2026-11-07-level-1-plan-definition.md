# Proposal: what a level-1 plan holds

- Date: 2026-11-07
- Status: accepted by the user 2026-11-07
- Item: feat-two-level-large-plans
- Definition owner: `agent-skills/writing-plans/SKILL.md`, "Large plans"; procedure owner: `agent-skills/orchestrate/references/planning.md`. This file holds the evidence and the rejected ideas only.

## Problem

The first real two-level run (guard engine v2, transcript `24e6b5fa`, 2026-11-06 22:42 to 2026-11-07 04:57) ran over six hours and produced a 111-line level-1 plan, one 403-line slice plan and no code.
- `writing-plans` defined level 1 only as "slice list + seam table", with no depth rule.
  The planner added `Work:` lines with code line numbers and test lists: 5.1K of the plan's 16K characters, plus a 1.3K "Carry to level 2" section that existed only because review checked that detail.
- The level-1 review had no blocking criteria and no stop, so it ran three rounds (round 2 stopped after 1h43).
  Two independent thinkers (sonnet, opus) classified the 20 round findings: 3 to 4 were level-1 matters, about 5 belonged to the proposal, the rest to level-2 plans.
- `Blocked by` needed no reason. Slice 4 (opencode) was blocked by slice 3 (Claude Code) with no seam and no shared file, which serialised the chain; slice 6 was blocked by slice 3 through a `bank check` dependency with no seam row. No round found either.
- The plan carried open questions and new design: the proposal handed the opencode `execute.after` probe to the plan, `agent_id` on Claude Code was unprobed, and the plan designed the cap table while the proposal still put the cap out of scope.
- The slice-1 planner ran before level 1 passed review, and resume through the item's `Plan:` line did not reach `references/planning.md`.

## Decisions

- The definition, its four conditions and the placement order are in `writing-plans` "Large plans".
- A point not settled when the plan is written goes back to the proposal, which changes first; the plan cites it.
- A slice holds at most what a flat plan holds; each slice carries an `Estimate`.
- `Blocked by` names its reason, a seam or a shared file.
- The level-1 review runs once with fixed blocking criteria; findings that belong to one slice become `For slice <N>:` lines for that slice's planner.

Guard engine v2 cut by these rules (estimates from the slice-1 plan and the proposal's modules):

| # | Slice | Estimate | Blocked by |
|-|-|-|-|
| 1 | Management out | 6 | none |
| 2 | Engine core | 7 | 1 (`guard-lint.mjs`) |
| 3 | Bank check + Claude Code | 6 | 1 (Witness lint), 2 (Unrouted, Fixture runner, Dispatcher, Reply) |
| 4 | opencode | 5 | 2 (Unrouted, Dispatcher, Reply) |
| 5 | pi + tool-call cap | 8 | 2 (Dispatcher, Reply, Check contract), 3 (`bank check` fixture rerun), 4 (`adapters.md`, `adapters/opencode/bank.js`) |

Slices 3 and 4 run in parallel after slice 2. Before this level 1 is written, the proposal settles the opencode failed-call probe, the opencode smoke method, the `agent_id` probe and the cap design.

## Rejected

- Purpose "a finished slice is never redone": it allows one task per slice and has no counter-force; each cut costs a planner, a review and a seam to keep identical.
- Cutting at "more than one session can hold": not measurable before the work; replaced by `Estimate`.
- Keeping the not-yet-plannable part rough: vague; an unsettled point goes back to the proposal.
- The predictive test "if this line were wrong, would another slice's plan change?": a reviewer without level-2 detail cannot check it; the four conditions are properties of the line.
- At most 6 slices: a number with no reason behind it.
- At most 160 lines: the 111-line guard v2 plan was under it and still full of level-2 detail.
- A separate 6-task slice limit: no measurement behind it, and it differed from the 8-task flat-plan limit for the same format.
- A `Files:` field per slice: pulls level 1 back to file level; a shared file is named as the reason of a `Blocked by`.
- A dedicated level-1 reviewer agent: fixing the review brief is enough.
- Ordering probe slices first: research belongs to the proposal.
- A third cut reason "two unrelated results in one slice": a judgement call that splits off two-task slices; guard v2 slice 5 (pi + cap) is accepted as one slice.
