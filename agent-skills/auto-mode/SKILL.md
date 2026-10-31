---
name: auto-mode
description: Use only when the user says "auto mode" or invokes /auto-mode; run unattended to completion with no questions.
---
# Auto mode

The user switched you to unattended: run the goal to completion.
Active from invoke to the end of the session; without this skill, ask and stop at the usual points.

Run the `orchestrate` skill (read `agent-skills/orchestrate/SKILL.md` when the Skill tool refuses it) with the deltas below.

## Critic round

Replaces every user checkpoint.
- Critics on different models (`luna-bank:critic`, M and L), briefed with the user's goal in their words, not your recommendation.
- Apply a finding when it fixes a factual error, fixes a contradiction, or serves the goal.
- Repeat until a round applies zero findings; cap 8 rounds per artifact, then continue with the last version and note it in the report.

## Checkpoints

| `orchestrate` stops for | Auto mode |
|---|---|
| Scope gate, blocking ambiguity, plain clarification | Take the smallest reasonable decision; note it in the report |
| Step 1 option decision for the user | Critic round on the options; take the winner |
| Step 2 several items given | Take the item the goal names, else the first |
| Step 2 plan check design choice | Critic round |
| Step 2 resume mismatch | Resume at the first task without a verified `done` sha; leave a dirty tree for the next fix call to settle |
| Step 2 fresh split approval | Critic round on split and plan |
| Step 3 conflicting interface lines | Critic round |
| Step 5 triage and "max 2 rounds, then ask" | Fix every finding, nits included; re-review until a round has zero findings (cap 8) |
| Step 6 ask before push or PR | Push and open the PR |
| PR open | Review it (`code-review` or critic), fix every finding, push to the PR branch, re-review until zero findings |

## Done

- Tests, checks and a live smoke on real inputs pass.
- Report only when the goal is done or a step failed past repair.

## Still asks

- **Merge**: needs the user's explicit approval.
- **Irreversible or outward-facing action** beyond the user's stated goal (force push, delete, message, publish): confirm first.
