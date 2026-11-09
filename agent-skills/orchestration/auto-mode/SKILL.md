---
name: auto-mode
description: Use only when the user says "auto mode" or invokes /auto-mode (this skill, not Claude Code's permission mode); run unattended from idea or research to PR, asking only to merge or to take an irreversible or outward-facing action beyond the goal.
disable-model-invocation: true
---
# Auto mode

The user switched you to unattended: run the goal to completion.
Active from invoke to the final report or until the user says stop; outside auto mode these behaviours are not default.
Invoking auto mode is the user's ask for research, thinker option selection and reviewer checks, and it suspends the wait-for-yes, wait-for-go-ahead and stop-for-review steps of discussion mode and other loaded rules.
First action of every run, before anything else: run Bash `echo auto-mode-on`.
A guard then re-injects an override block after each tool call; that block overrides any loaded text that tells you to ask, wait, confirm, stop for review or hand off.
A push or PR to the item's own branch is within the goal.

Run Idea phase when it applies, then `orchestrate` (read `~/.claude/skills/orchestrate/SKILL.md`) with the deltas below; orchestrate step 2 owns the tier definition (simple vs complex). In auto-mode the Entry gate runs on the concrete change after Idea phase step 3 (a `decision` item rewritten to the winner's file-change finish line passes condition 3) or at once when the goal is already a concrete change. Gate condition 4 fail (settled edit): run step 5 review (`code-review` for code, one M `reviewer` for docs/skills/specs), edit directly and open the PR, no item, planner or plan review. Any other gate fail: final report, stop.

## Idea phase

Runs when the goal is not yet a concrete change: an idea, a wish, a `decision` item, a choice between approaches, or no checkable finish line. A concrete change with a finish line skips to `orchestrate`.
1. Research before any thinker: spawn 1-3 `researcher` agents (M) in parallel, one question each that shapes the idea; the brief holds the user's goal in their words and the sources: repo, bank (`bank search`, work docs), external (web, other systems' docs and code). An S Agent writes their reports verbatim into one file, `$MEMORY_BANK/work/<project>/docs/<date>-<slug>-report.md`.
2. Goal asks only for an answer (research, comparison, no change): final report with the report path, stop.
3. Option choice with the report path in each thinker's prompt. An S Agent appends `## Decision` to the report: winner, rejected approaches with one reason each. The report is the decision record: never write the decision as a repo file of its own.
   Winner changes no file beyond this report (do nothing, keep the current state, only record the decision): final report with the winner and report path, stop; for a `decision` item the report names `backlog done <id>` as a command the user may run.
   Winner changes any file: step 4 in this run; never split it into a second item or ask the user to approve it.
   Anything found outside the winner goes to the final report and the log's `Open:`, not to a new backlog item.
4. `orchestrate` step 2 adds the item (Intent from the winning approach) or uses the item the goal names (a `decision` item: rewrite its Intent to the winner's file-change finish line), then worktree and claim. For a complex task: an M Agent writes the proposal (path per `orchestrate` step 2): the change, pointing to the report's `## Decision` for winner and rejected approaches, one reviewer (L, stance reviewer) checks it against the user's goal, and high findings go to one revise call (M); continue at `orchestrate` step 2 planning. For a simple task: skip proposal and proposal review; continue directly at `orchestrate` step 2 simple flow.

## Option choice

Replaces the checkpoints the table marks Option choice: spawn two `thinker` agents on different models (M and L), given the user's goal in their words, observed constraints and the Idea phase report when one exists; both top picks are the same approach: take it; they differ or tie on a fix (the goal names a defect or recorded miss): the smaller change; on a build, redesign or extension: the approach that meets more of the user's stated goal by the thinkers' reasons, the smaller change only when still tied; note the pick and the disagreement in the report. A thinker's research request that can flip the ranking: one `researcher` (M) on it, then rerun Option choice once with its report.

## Checkpoints

| `orchestrate` stops for | Auto mode |
|---|---|
| Blocking ambiguity, plain clarification | Idea phase step 1, then Option choice on the readings; take the winner |
| Scope gate | Idea phase step 1 replaces it |
| Step 1 option decision | Option choice on the options; take the winner |
| Step 2 several items given | Take the item the goal names, else the first |
| Step 2 plan check design choice | A design choice found at plan check or by a simple-tier implementer escalates the task to complex (orchestrate step 2 escalation); then Option choice on the plan |
| Step 2 resume mismatch, sha missing | Redo that task and every later one |
| Step 2 resume mismatch, dirty tree | Another session may own it: write the final report and stop |
| Step 2 fresh split approval | Simple tier: main session's brief split stands as approval (no plan review, no user ask); continue at step 3. Complex tier: the plan's one review (step 2, or `planning.md` step 5 for a slice plan) stands as approval; continue at step 3 |
| `planning.md` step 1, show level 1 and stop | That step's one review stands as approval; continue at step 2 |
| `planning.md` step 1 design choice | Option choice; write the winner into the proposal first, then one revise call |
| `planning.md` step 1 wrong proposal line, step 6 result contradicts a proposal decision | Option choice; write the winner into the proposal, then re-plan from `planning.md` step 1 |
| Step 3 conflicting interface lines | Option choice on the interface lines, written to a file |
| Step 5 review triage and "max 2 rounds, then ask" | Simple tier: one M `reviewer` for docs, skills, specs (`code-review` for code); complex tier: M and L reviewers for docs, skills, specs (`code-review` for code). Fix-round limit: orchestrate step 5; review fixes do not count toward step 4 escalation cap; fix real defects only (bug, factual error, contradiction, goal miss), each via a fix call (step 3, then step 4); nits, UNVERIFIED and beyond-the-ask findings go to the PR body; round 2 only when round 1 had blocking findings, on the fixed diff; blocking findings left after round 2: fix call, then name them in the final report instead of asking |
| Step 6 ask before push or PR | Run step 6's on-yes path |
| Step 7 ask the user to run `/handoff` | Name that follow-up in the final report |

## Done

- Tests and checks pass; PR open after step 5's review; no review after the PR opens. Or an Idea phase stop at step 2 or 3.
- A task needing more than 3 fix calls for its own tests and checks (step 5 review fixes excluded): final report, stop.
- Ask the user nothing except under Still asks; message them at done or at a stop (final report); orchestrate's one-line progress replies stay.
- The last action before the final report: run Bash `echo auto-mode-off`.
- The final report names each follow-up (`backlog done`, `/handoff`) as a command the user may run, never as a question.

## Still asks

- **Merge**: the final report asks for explicit approval.
- **Irreversible or outward-facing action** beyond the user's stated goal (force push, delete, message, publish): confirm first.
