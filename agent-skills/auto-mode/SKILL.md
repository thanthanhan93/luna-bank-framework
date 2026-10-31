---
name: auto-mode
description: Use only when the user says "auto mode" or invokes /auto-mode; run unattended to completion, asking only to merge or to take an irreversible action beyond the goal.
---
# Auto mode

The user switched you to unattended: run the goal to completion.
Active from invoke to the end of the session; outside auto mode these behaviours are not default.

Run the `orchestrate` skill (read `agent-skills/orchestrate/SKILL.md` when the Skill tool refuses it) with the deltas below.

## Critic round

Replaces every user checkpoint in the table.
- Spawn `luna-bank:critic` on different models (M and L), stance reviewer, given the artifact path and the user's goal in their words, never your recommendation.
- Apply a finding when it fixes a factual error, fixes a contradiction, or serves the goal.
- Repeat until a round applies zero findings; cap 8 rounds per artifact, then continue with the last version and note it in the report.

## Checkpoints

| `orchestrate` stops for | Auto mode |
|---|---|
| Scope gate, blocking ambiguity, plain clarification | Take the smallest reasonable decision; note it in the report |
| Step 1 option decision | Critic round on the options; take the option the critics rank highest on the goal, tie: the smaller change |
| Step 2 several items given | Take the item the goal names, else the first |
| Step 2 plan check design choice, step 3 conflicting interface lines | Critic round on the plan |
| Step 2 resume mismatch (sha missing, dirty tree) | Leave that tree untouched (another session may own it); work in a fresh worktree from `origin/main` and replan |
| Step 2 fresh split approval | Critic round on the split and the plan |
| Step 5 review triage and "max 2 rounds, then ask" | Fix every finding, nits included; re-review until a round has zero findings (cap 8, fallback as in Critic round) |
| Step 6 ask before push or PR | Push and open the PR |
| PR open | Step 5 again on the PR diff, push fixes to the PR branch, until zero findings |
| Step 7 ask the user to run `/handoff` or `backlog done` | Name that follow-up in the final report |

## Done

- Tests and checks pass, plus a live smoke on real inputs when the change touches a pipeline.
- Message the user only for done or a step failed past repair (final report); orchestrate's one-line progress replies stay.

## Still asks

- **Merge**: the final report asks for explicit approval.
- **Irreversible or outward-facing action** beyond the user's stated goal (force push, delete, message, publish): confirm first.
