# Judgment-based read-only agent roles

Status: implementation in draft PR; external migration and behavioral verification pending.

## Goal

The user wants to evaluate and debate ideas to find the strongest approach, review plans, and review code without overlapping role meanings.
Choose an agent by the judgment requested, not by the document's name or the project phase.

## Role boundaries

| Requested judgment | Role | Output | Boundary |
|---|---|---|---|
| What is true, what happened, or why? | `researcher` | Facts or causal explanation with evidence and uncertainty | Does not choose a solution or grade an artifact |
| Which approach best meets the goal? | `thinker` | Independent candidates, strongest objections, ranked choice and conditions that reverse it | Does not approve an implementation or issue an artifact verdict |
| Does this artifact meet the goal under a settled approach? | `reviewer` | `APPROVE`, `CHANGES`, or `REJECT`, with evidence | Does not select a replacement approach |

A goal or artifact in the brief is an input, not a routing criterion.
A plan that still chooses architecture belongs to `thinker` when the question asks which architecture to use; a detailed plan whose approach is settled belongs to `reviewer` when the question asks whether its steps suffice.
When one request needs both a fact and a decision, verify the fact first and give the decision to `thinker`.
When one request asks whether code passes and what architecture should replace it, ask `reviewer` for the verdict, then `thinker` for the choice.
Audit is a reviewer pass against an explicit checklist; critic and red-team are stances, not agent types.

## Reviewer verdicts

- `APPROVE`: the artifact meets its goal with the available evidence.
- `CHANGES`: it fails, but an artifact edit within the settled approach can meet the goal.
- `REJECT`: evidence shows the settled approach cannot meet the goal; name the broken condition and why artifact edits within that approach cannot resolve it.

The last verdict applies to plan and code alike.
The reviewer reports the failure and stops without proposing a new approach; main routes a new approach choice to thinker.
A finding about a possible alternative without proof that the current approach is impossible cannot justify `REJECT`.

## Thinker process

The thinker receives the user's goal and observed constraints, never a recommended answer masquerading as fact.
It derives at least two candidate approaches from the goal before it sees an existing idea, then treats that idea as a candidate on the same terms.
It tests each candidate's strongest plausible objection, compares them against goal-derived criteria, and recommends one with conditions that could change the ranking.
It may carry forward a useful part of another candidate only if the resulting approach remains coherent.
Unverified premises are named as assumptions; an unresolved premise that changes the ranking is a question or a request for researcher evidence, not a guessed verdict.
Two independent thinkers can be run blind for an idea debate; main checks their evidence and keeps disagreements visible.
This takes the blind candidates, criterion-based selection, and coherent synthesis ideas from the external `arena` skill without invoking that skill or adding a fourth role.

## Scope and approach

One `researcher` remains the fact-finding owner.
Rename `agents/critic.md` to `agents/reviewer.md` and add `agents/thinker.md`.
Keep the reviewer's read-only boundary, run/evidence checks, replaced-output inventory and concise verdict; remove instructions to rank options or propose a new design.
Give plan review and code review the same role, with artifact-specific sources and commands supplied by the invoking workflow.
Rename live framework callers in `orchestrate`, `auto-mode`, `writing-plans`, `redesign`, `subagent-delegation`, `pr`, and setup and its tests; update `docs/map.md` and `protocol/log.md` where their wording refers to the role rather than a historical critic run.
Preserve historical proposal and eval references to the old critic by name as history.
After merge, refresh the Claude Code plugin cache and opencode agent links with `bank setup`.
Setup does not overwrite existing files: if opencode has its own `reviewer.md`, resolve the conflict by preserving and moving that file before linking the framework agent.
Remove a stale `critic.md` symlink only after verifying that it points to the removed framework agent.
Bank rules that name critic remain outside this PR and require a separate, authorized migration.

`code-review` lives outside this repo at `~/.agents/skills/code-review/SKILL.md`; its existing Standards and Spec passes use generic subagents.
The user agreed that both should use reviewer, so change the skill's two subagent prompts to use `luna-bank:reviewer`, retaining its fixed-point selection, Standards/Spec source discovery, parallel review and aggregation.
This external skill edit is not delivered by this repo's PR; verify it separately and disclose the ownership and update boundary.
Keep `orchestrate` calling `code-review` for code, with both review axes delegated to the reviewer role.

## Alternatives rejected

- One critic with review and thinker modes: the candidate-choice and artifact-verdict outputs collide, and an artifact-first reader anchors its own solutions.
- Separate plan-review and code-review agents: the evidence differs but the judgment and verdict are the same.
- Separate audit agent: a checklist is an input to reviewer, not a new judgment.
- Replace the external `arena` skill: the user asked to borrow its ideas for thinker, not invoke or alter the skill.

## Verification

Check each caller's actual prompt and keep the old review outputs and consumers, especially plan review and code-review's Standards and Spec axes.
Run setup-link tests and the project's tests and `bank check` after edits.
Probe one goal with an unapproved idea (thinker), one settled plan, and one implementation (reviewer); check their final judgments and tool calls against the old prompts before claiming improvement.
Do not claim the external `code-review` migration was tested by this repo's suite.
