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

Rerun on the new skill text (2026-11-07, same agent and model, proposal `52fb3d6`, output `~/bank/docs/luna-bank-framework/reports/2026-11-07-guard-engine-v2-level-1-rerun-plan.md` in the bank):
- The planner returned 8 open points instead of absorbing them; `path:line` references outside the proposal fell from 34 to 10 (into code files: 26 to 2), and every `Blocked by` named a reason.
- It still cut 8 slices, two of 2 tasks and one of 3 with no cut reason (Docs 3 and Merge gate 2 together are 5), because the review blocked only an estimate over the limit.
- It put the smoke bank in a "Smoke bank" seam owned by the Claude Code slice, so opencode and pi wait for Claude Code; with one PR the slices run one at a time in proposal order, so the edge costs nothing.
- It took 20 minutes and 155K output tokens against 5 minutes and 38K for the old plan of the same size; tool calls ran 9 seconds of it.

Second rerun on the slice-0 text (2026-11-07, sonnet at medium effort, same proposal, output `~/bank/docs/luna-bank-framework/reports/2026-11-07-guard-engine-v2-level-1-rerun2-plan.md` in the bank):
- Two facts became slice-0 probes, two design questions went to the proposal, and no seam was invented.
- Its "Rules all slices follow" said each CLI slice builds its own smoke driver, but no CLI slice's true-after-merge line or `Estimate` held that work, so the live smoke ran first in the merge-gate slice, after the docs slice.
- Both reruns wrote a rules section the level-1 template did not have, and the slice planner brief did not pass one on.

Third rerun on the Rules text (same setup, output `~/bank/docs/luna-bank-framework/reports/2026-11-07-guard-engine-v2-level-1-rerun3-plan.md` in the bank): every CLI slice carries its own two-turn live smoke in its true-after-merge line and `Estimate`, and the Claude Code slice builds the shared smoke kit the later CLI slices reuse, in the proposal's CLI order.

## Decisions

- The definition, its four conditions and the placement order are in `writing-plans` "Large plans".
- A design choice, or a proposal line that is wrong or contradicts another, goes back to the proposal, which changes first; the plan cites it.
- A fact no code, doc or proposal line gives becomes a probe task in slice 0; each slice that reads it is blocked by slice 0, and the result is written into the proposal with its source (user 2026-11-07: "proposal cũng ko thể đi chi tiết đc hết", "lỗi là probe thì nên làm luôn").
- A slice holds at most what a flat plan holds; each slice carries an `Estimate`; a cut with no cut reason is a blocking review finding.
- `Blocked by` names its reason, of a kind listed in `writing-plans` "Large plans".
- The level-1 plan has a Rules section, passed to each slice planner as its Global Constraints; a rule that gives a slice work is also in that slice's true-after-merge line, so its `Estimate` counts it.
- The level-1 review runs once with fixed blocking criteria; findings that belong to one slice become `For slice <N>:` lines for that slice's planner.

Guard engine v2 cut by these rules (estimates from the slice-1 plan and the proposal's modules):

| # | Slice | Estimate | Blocked by |
|-|-|-|-|
| 0 | Probes | 3 | none |
| 1 | Management out | 6 | none |
| 2 | Engine core | 7 | 1 (`guard-lint.mjs`) |
| 3 | Bank check + Claude Code | 6 | 1 (Witness lint), 2 (Unrouted, Fixture runner, Dispatcher, Reply) |
| 4 | opencode | 5 | 0 (failed-tool field on `execute.after`, opencode smoke method), 2 (Unrouted, Dispatcher, Reply) |
| 5 | pi + tool-call cap | 8 | 0 (`agent_id` on opencode `execute.after` for a child session), 2 (Dispatcher, Reply, Check contract), 3 (`bank check` fixture rerun), 4 (`adapters.md`, `adapters/opencode/bank.js`) |

Slices 0 and 1 run in parallel; slices 3 and 4 run in parallel after slice 2.
Of the rerun's 8 open points, the three facts above are slice-0 probes, and `agent_id` from a Claude Code subagent is cited from `docs/spec/memory/guards.md:53` with no probe.
The four about the cap (where its guards live, its table and counters, the `SubagentHandback` exemption, the cap smoke case) are design: they go to the proposal before this level 1 is written.
Which slice builds the smoke bank and its `pull-main` copy is slicing, decided in level 1.

## Rejected

- Purpose "a finished slice is never redone": it allows one task per slice and has no counter-force; each cut costs a planner, a review and a seam to keep identical.
- Cutting at "more than one session can hold": not measurable before the work; replaced by `Estimate`.
- Keeping the not-yet-plannable part rough: vague; a design choice goes to the proposal, a missing fact to a slice-0 probe.
- Every open point back to the proposal: a proposal cannot reach every detail, and a probe needs no user decision (user 2026-11-07).
- The predictive test "if this line were wrong, would another slice's plan change?": a reviewer without level-2 detail cannot check it; the four conditions are properties of the line.
- At most 6 slices: a number with no reason behind it.
- At most 160 lines: the 111-line guard v2 plan was under it and still full of level-2 detail.
- A separate 6-task slice limit: no measurement behind it, and it differed from the 8-task flat-plan limit for the same format.
- A `Files:` field per slice: pulls level 1 back to file level; a shared file is named as the reason of a `Blocked by`.
- A dedicated level-1 reviewer agent: fixing the review brief is enough.
- A third cut reason "two unrelated results in one slice": a judgement call that splits off two-task slices; guard v2 slice 5 (pi + cap) is accepted as one slice.
