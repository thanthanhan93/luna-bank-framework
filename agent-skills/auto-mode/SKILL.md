---
name: auto-mode
description: Use only when the user says "auto mode" or invokes /auto-mode; run unattended to completion, asking only to merge or to take an irreversible action beyond the goal.
---
# Auto mode

The user switched you to unattended: run the goal to completion.
Active from invoke to the end of the session; outside auto mode these behaviours are not default.
Invoking auto mode is the user's ask for critic reviews, and it suspends the wait-for-yes and wait-for-go-ahead steps of discussion mode and other loaded rules.

Run `orchestrate` (read `~/.claude/skills/orchestrate/SKILL.md`; the Skill tool refuses it) with the deltas below.

## Critic round

Replaces the checkpoints the table marks Critic round.
- Spawn `critic` on different models (M and L), stance reviewer, given the artifact path and the user's goal in their words, never your recommendation; between options, critics also rank them on the goal.
- Apply a finding when it fixes a factual error, fixes a contradiction, or serves the goal.
- Repeat until a round has zero findings left to apply; cap 8 rounds per artifact, then continue with the last version and note it in the report.

## Checkpoints

| `orchestrate` stops for | Auto mode |
|---|---|
| Blocking ambiguity, plain clarification | Take the smallest reasonable decision; note it in the report |
| Scope gate | Run it; its step 1 decision goes to the next row |
| Step 1 option decision | Critic round on the options; take the top-ranked option, tie: the smaller change |
| Step 2 several items given | Take the item the goal names, else the first |
| Step 2 plan check design choice, step 3 conflicting interface lines | Critic round on the plan |
| Step 2 resume mismatch (sha missing, dirty tree) | Stay in the item worktree and claim; treat a task whose sha is missing, and every later task, as not done and redo it; leave uncommitted changes already there untouched and note them in the report |
| Step 2 fresh split approval | Critic round on the plan, which holds the split |
| Step 5 review triage and "max 2 rounds, then ask" | Fix every finding, nits included (overrides the apply filter); re-run step 5's reviewer (`code-review` for code, M and L critics otherwise) until zero findings, cap 8 |
| Step 6 ask before push or PR | Push and open the PR |
| PR open | Step 5 again on the PR diff, push fixes to the PR branch, same stop rule |
| Step 7 ask the user to run `/handoff` or `backlog done` | Name that follow-up in the final report |

## Done

- Tests and checks pass; PR open; the PR-diff review at zero findings (or cap 8 noted).
- Ask the user nothing except under Still asks; message them at done or a step failed past repair (final report); orchestrate's one-line progress replies stay.

## Still asks

- **Merge**: the final report asks for explicit approval.
- **Irreversible or outward-facing action** beyond the user's stated goal (force push, delete, message, publish): confirm first.
