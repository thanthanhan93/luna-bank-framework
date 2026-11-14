# Auto mode

Procedure of auto mode only; SKILL.md's `## Mode` sends you here. Headings in the checkpoints table name SKILL.md sections.

## Idea phase

Runs when the requested outcome is an answer or a decision, or a file change has no checkable finish line yet. A concrete file change with a checkable finish line skips the Idea phase and enters at the Entry gate.
1. Research before any thinker: spawn 1-3 `researcher` agents (M) in parallel, one question each that shapes the idea; the brief holds the user's goal in their words and the sources: repo, bank (`bank search`, work docs), external (web, other systems' docs and code). An S Agent writes their reports verbatim into one file, `$MEMORY_BANK/work/<project>/docs/<date>-<slug>-report.md`.
2. Goal asks only for an answer (research, comparison, no change): final report with the report path, stop.
3. Option choice with the report path in each thinker's prompt. An S Agent appends `## Decision` to the report: winner, rejected approaches with one reason each. The report is the decision record: never write the decision as a repo file of its own.
   Winner changes no file beyond this report (do nothing, keep the current state, only record the decision): final report with the winner and report path, stop; for a `decision` item the report names `backlog done <id>` as a command the user may run.
   Winner changes any file: step 4 in this run; never split it into a second item or ask the user to approve it.
   Anything found outside the winner goes to the final report and the log's `Open:`, not to a new backlog item.
4. Use the item the goal names, else add one (`bank backlog add`, Intent = the winning approach's file-change finish line; a `decision` item: rewrite its Intent to that finish line), then worktree, claim, and continue at step 2b (Find plan). A proposal written at step 2d points to the report's `## Decision` for winner and rejected approaches, and gets one reviewer (L, stance reviewer) checking it against the user's goal; its high findings go to one revise call (M) - the attended step 2d has no proposal review.

## Option choice

Replaces the checkpoints the Auto checkpoints table marks Option choice: spawn two `thinker` agents on different models (M and L), given the user's goal in their words, observed constraints and the Idea phase report when one exists; both top picks are the same approach: take it; they differ or tie on a fix (the goal names a defect or recorded miss): the smaller change; on a build, redesign or extension: the approach that meets more of the user's stated goal by the thinkers' reasons, the smaller change only when still tied; note the pick and the disagreement in the report. A thinker's research request that can flip the ranking: one `researcher` (M) on it, then rerun Option choice once with its report.

## Auto checkpoints

| Stop point (attended) | Auto mode |
|---|---|
| `### 1. Decide` blocking ambiguity or plain clarification, and the scope gate (loop intro, on user request) | Idea phase step 1 replaces them, then Option choice on the readings; take the winner |
| `### 1. Decide` option decision | Option choice on the options; take the winner |
| `#### 2a. Item and worktree` several items given | Take the item the goal names, else the first |
| `#### 2a. Item and worktree` claim refused | After the cleanup, final report naming the owner; stop |
| `#### 2e. Plan check and split` design choice | A design choice found at plan check or by a simple-tier implementer escalates the task to complex (2c escalation); then Option choice on the plan |
| `#### 2f. Resume` sha missing | Redo that task and every later one |
| `#### 2f. Resume` dirty tree | Another session may own it: write the final report and stop |
| `#### 2g. Fresh split` approval wait | Simple tier: main session's brief split stands as approval (no plan review, no user ask); continue at step 3. Complex tier: the plan's one review (2d, or `planning.md` step 5 for a slice plan) stands as approval; continue at step 3 |
| `planning.md` step 1 show level 1 and stop | That step's one review stands as approval; continue at step 2 |
| `planning.md` step 1 design choice | Option choice; write the winner into the proposal first, then one revise call |
| `planning.md` step 1 wrong proposal line, or `planning.md` step 6 result contradicts a proposal decision | Option choice; write the winner into the proposal, then re-plan from `planning.md` step 1 |
| `### 3. Implement` conflicting interface lines | Option choice on the interface lines, written to a file |
| `### 3. Implement` complex-task implementer design blocker | Option choice; append the winner as a `Ruling:` line, then a new implement call |
| `### 5. Review` triage and "max 2 rounds, then ask" | Simple tier: one M `reviewer` for docs, skills, specs; complex tier: M and L reviewers (`code-review` for code in both). Round limit: step 5. Fix real defects only (bug, factual error, contradiction, goal miss), each via a fix call (step 3, then step 4); nits, UNVERIFIED and beyond-the-ask findings go to the PR body; a further round only when the previous one had blocking findings and the limit allows, on the fixed diff; blocking findings left after the last round: fix call, then name them in the final report instead of asking |
| `### 6. Push and PR` ask before push or PR | Run step 6's on-yes path |
| `### 7. End` ask the user to run `/handoff` | Final report names it (Done) |

## Done

- Tests and checks pass; PR open after step 5's review; no review after the PR opens. Or an Idea phase stop at step 2 or 3.
- A task needing more than 3 fix calls for its own tests and checks (step 5 review fixes excluded): final report, stop.
- Message the user only at done or at a stop (final report); one-line progress replies stay.
- The final report names each follow-up (`backlog done`, `/handoff`) as a command the user may run, never as a question.

## Still asks

- **Merge**: the final report asks for explicit approval.
- **Irreversible or outward-facing action** beyond the user's stated goal (force push, delete, message, publish): confirm first.
- A push or PR to the item's own branch is within the goal.
