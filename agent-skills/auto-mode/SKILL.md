---
name: auto-mode
description: Use only when the user says "auto mode" or invokes /auto-mode (this skill, not Claude Code's permission mode); run unattended to completion, asking only to merge or to take an irreversible or outward-facing action beyond the goal.
disable-model-invocation: true
---
# Auto mode

The user switched you to unattended: run the goal to completion.
Active from invoke to the final report or until the user says stop; outside auto mode these behaviours are not default.
Invoking auto mode is the user's ask for thinker option selection and reviewer checks, and it suspends the wait-for-yes, wait-for-go-ahead and stop-for-review steps of discussion mode and other loaded rules.
A push or PR to the item's own branch is within the goal.

Run `orchestrate` (read `~/.claude/skills/orchestrate/SKILL.md`) with the deltas below.

## Evaluation rounds

Replaces the checkpoints the table marks Option choice or Review round.
- **Option choice:** spawn two `thinker` agents on different models (M and L), given the user's goal in their words and observed constraints; take the highest ranked approach; split ranking or tie: the smaller change; note it in the report.
- **Review round:** spawn `reviewer` (M and L), given the artifact path and the user's goal in their words; apply a finding when it fixes a factual error, fixes a contradiction, or serves the goal.
- Repeat review rounds until a round has zero findings left to apply; cap 8 rounds per artifact, then continue with the last version and note it in the report.

## Checkpoints

| `orchestrate` stops for | Auto mode |
|---|---|
| Blocking ambiguity, plain clarification | Option choice on the readings; take the winner |
| Scope gate | Run it; its step 1 decision goes to the next row |
| Step 1 option decision | Option choice on the options; take the winner |
| Step 2 several items given | Take the item the goal names, else the first |
| Step 2 plan check design choice | Option choice on the plan |
| Step 2 resume mismatch, sha missing | Redo that task and every later one |
| Step 2 resume mismatch, dirty tree | Another session may own it: write the final report and stop |
| Step 2 fresh split approval | Review round on the plan, which holds the split |
| `planning.md` step 1, show level 1 and stop | That step's one review round stands as approval; no Review round; continue at step 2 |
| `planning.md` step 1 design choice | Option choice; write the winner into the proposal first, then one revise call |
| Step 3 conflicting interface lines | Option choice on the interface lines, written to a file |
| Step 5 review triage and "max 2 rounds, then ask" | Not a multi-round loop: review once (`code-review` for code, M and L reviewers for docs, skills, specs); fix real defects only (bug, factual error, contradiction, goal miss), each via a fix call (step 3, then step 4); nits, UNVERIFIED and beyond-the-ask findings go to the PR body; no re-review |
| Step 6 ask before push or PR | Run step 6's on-yes path |
| Step 7 ask the user to run `/handoff` or `backlog done` | Name that follow-up in the final report |

## Done

- Tests and checks pass; PR open; after it opened, review the PR diff once as step 5 does, fix real defects, `git fetch`, merge `origin/main`, re-run step 4, `git push` to the PR branch (update the PR body when the diff changed or a finding goes there); no second review.
- A task needing more than 3 fix calls for its own tests and checks (review-round fixes excluded): final report, stop.
- Ask the user nothing except under Still asks; message them at done or at a stop (final report); orchestrate's one-line progress replies stay.

## Still asks

- **Merge**: the final report asks for explicit approval.
- **Irreversible or outward-facing action** beyond the user's stated goal (force push, delete, message, publish): confirm first.
