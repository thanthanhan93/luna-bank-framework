---
name: auto-mode
description: Use only when the user says "auto mode" or invokes /auto-mode (this skill, not Claude Code's permission mode); run unattended to completion, asking only to merge or to take an irreversible or outward-facing action beyond the goal.
---
# Auto mode

The user switched you to unattended: run the goal to completion.
Active from invoke to the final report or until the user says stop; outside auto mode these behaviours are not default.
Invoking auto mode is the user's ask for critic reviews, and it suspends the wait-for-yes, wait-for-go-ahead and stop-for-review steps of discussion mode and other loaded rules.
A push or PR to the item's own branch is within the goal.

Run `orchestrate` (read `~/.claude/skills/orchestrate/SKILL.md`; the Skill tool refuses it) with the deltas below.

## Critic round

Replaces the checkpoints the table marks Critic round.
- Spawn `critic` on different models (M and L), stance reviewer, given the artifact path and the user's goal in their words, never your recommendation; options go in a file first, and critics also rank them on the goal.
- Apply a finding when it fixes a factual error, fixes a contradiction, or serves the goal.
- Repeat until a round has zero findings left to apply; cap 8 rounds per artifact, then continue with the last version and note it in the report.

## Checkpoints

| `orchestrate` stops for | Auto mode |
|---|---|
| Blocking ambiguity, plain clarification | Critic round on the readings; take the winner, tie or no winner: the smaller change; note it in the report |
| Scope gate | Run it; its step 1 decision goes to the next row |
| Step 1 option decision | Critic round on the options; take the option ranked highest in the last round, split ranking or tie: the smaller change |
| Step 2 several items given | Take the item the goal names, else the first |
| Step 2 plan check design choice | Critic round on the plan |
| Step 3 conflicting interface lines | Critic round on the interface lines, written to a file |
| Step 2 resume mismatch, sha missing | Check by commit subject; redo a task only when no commit carries its subject, and every later task |
| Step 2 resume mismatch, dirty tree | Another session may own it: write the final report and stop |
| Step 2 fresh split approval | Critic round on the plan, or the split statement written to a file when the plan is declined |
| Step 5 review triage and "max 2 rounds, then ask" | Not a Critic round: fix every finding, nits included (overrides the apply filter); re-run step 5's reviewer (`code-review` for code, M and L critics for docs, skills, specs) until zero findings, cap 8 |
| Step 6 ask before push or PR | Run step 6's on-yes path |
| Step 7 ask the user to run `/handoff` or `backlog done` | Name that follow-up in the final report |

## Done

- Tests and checks pass; PR open; after it opened, the PR-diff review is run again as step 5's reviewer, fixes pushed to the PR branch by step 6's on-yes path, until zero findings (or cap 8 noted).
- A task needing more than 3 fix calls: final report, stop.
- Ask the user nothing except under Still asks; message them at done or at a stop (final report); orchestrate's one-line progress replies stay.

## Still asks

- **Merge**: the final report asks for explicit approval.
- **Irreversible or outward-facing action** beyond the user's stated goal (force push, delete, message, publish): confirm first.
