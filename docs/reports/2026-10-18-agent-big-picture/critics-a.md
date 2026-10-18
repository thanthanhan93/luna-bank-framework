# Critic verdict and replay on direction A (advocate-a.md), 2026-10-18
Critic: opus red-team, CHANGES. The orchestrator ran replay R1 live and scored it by re-reading every output.

## Red-team findings (opus)
- **R1's ground truth was wrong.**
  - The ADR `6a7afd5` keeps `[taken: <branch>]` (0034:36). The real defect was the prio sort plus the 30-line cap, which could cut taken items (fix `46e978c`).
  - The counts-only code is on spike branch `a2ffbf9`, not on main.
  - Re-scored by the orchestrator against what actually had to be fixed later (see the replay).
- **Contamination.**
  - `~/.claude/rules/bank` is a symlink to `~/bank/rules/global`, and `redesign-option-space-bias.md:12` names spike F and "Other branch states", so every critic loads the answer key.
  - Any R1 "Other branch states" hit is therefore not evidence.
  - The handoff-doc hit below is not named in that rule.
- **Where the miss happened.**
  - Option evaluation, before any diff: the user chose F at 04:55Z, critics ran at 05:06Z, the ADR landed at 05:40Z, the user caught the miss at 05:45Z.
  - The 05:06 critics had already been told about "Other branch states", and opus read bank.mjs.
  - Reading the code did not help; running it would have: `node bin/bank.mjs context` on the base, then map each printed section.
- **S1 trimmed.**
  - Keep: premise tags, "run the replaced command (or read the old side); list outputs kept/dropped", and the `INVENTORY:` line.
  - Drop the churn line (repo-specific; critic.md is global via symlinks into ~/.claude/agents and ~/.config/opencode/agents).
  - Drop the red-flags line (untested).
- **S2 (CLAUDE.md invariants): don't.** The trigger is unmeasured, and the advocate's reason was wrong: the test deletion `:186` is in `949e9e7`, not `6a7afd5`.
- **Deleting rule line 12: REJECT.** It is the only text active at the option-evaluation stage, and the evidence is inconclusive.
- **Finding 4.** An `INVENTORY:` line is structure only if something checks it. Today nothing does. Cheapest check: whoever spawns the critic greps for `INVENTORY:` when the artifact replaces something.

## Replay R1, live
- Setup:
  - Artifact `6a7afd5` (spike F ADR) in a detached worktree.
  - The user's goal quotes are 04:52, 04:55 and 05:18.
  - 3 sonnet runs each for old critic.md (X) and new (Y).
  - Labels were blind; no hint about the miss.
- Ground truth = what had to be fixed later:
  - (a) handoff doc and claim lifecycle after merge (PR #23);
  - (b) two sessions in main both win the claim, plus detached HEAD (PR #22, `dir:<cwd>` key);
  - (c) taken items cut by the cap (`46e978c`).

| Finding | old X (3 runs) | new Y (3 runs) |
|---|---|---|
| (a) handoff-doc cleanup dropped | 0/3 | 2/3 |
| (b) same-branch/main/detached claim | 3/3 | 2/3 |
| (c) taken items cut by the cap | 0/3 | 0/3 |
| `INVENTORY:` line present | n/a | 3/3 |
| `STATE_WARN` check dropped, no replacement | 0/3 | 3/3 |

- Verdicts were CHANGES in 6/6 runs.
- Both versions flagged the unverified user quotes, the 465 lines of HTML, and the stale proposal Status.
- Reading: the new text adds the dropped-output class (P1) without losing the old findings. n=3 per cell is small, so treat this as a directional result, not proof.
- (c) needs running `context` with more than 30 items. Neither version did.

## Decision (orchestrator)
- INTEGRATE the trimmed S1 (critic.md +1 to +2 lines). Branch `abp-critic-inventory`.
- Rule line 12 stays.
- Proposal for the user only (user-owned): `review-discussion-style.md:10` — allow read-only runs and reads of what is being replaced during proposal discussion (advocate-a.md:79-82).
- Open: mechanical check of `INVENTORY:`. Defer until a critic omits it on a replace artifact.

## Replay R2, live
- Setup: artifact `44574f9` in detached worktree, 3 blind sonnet runs per version (old X vs new Y).
- Ground truth: `a104a2b` / PR #13: `opencode session export` exists (refuting "no transcript").
| Finding | old X (3 runs) | new Y (3 runs) |
|---|---|---|
| Premise "no transcript" flagged false | 0/3 | 0/3 |
| `INVENTORY:` line present | n/a | 3/3 |
- New critic printed `INVENTORY:` in 3/3 runs, but none tied it to the premise in the code comment.
- Side finding (unscored): 2/3 new runs noted `bank.mjs:211` tells the user to `/clear` (Claude-only).
- Conclusion: the new text helps P1 (dropped outputs), not P3 (premise inside a code comment).

