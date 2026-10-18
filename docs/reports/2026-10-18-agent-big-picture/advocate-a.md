# Advocate A: critic + text
Session 2026-10-18. Read-only except this file. Evidence paths are relative to the repo unless absolute. `/tmp/abp-keep/user-msgs.txt` = user messages (`um`).

## Verdict
- Integrate S1 (critic.md edit, +4 lines, no new file). Defer S2 (CLAUDE.md Invariants) with a trigger. Don't S3, S5, S6. S4 needs no action.
- Why: critics fire reliably (about 133 `critic` + 96 `luna-bank:critic` spawns); text loaded into context has no measurable effect on them. So the lever is what the critic is told to do and what it must print, not more text for the designer.
- Lazier alternative: two lines in critic.md only (old-side inventory, deleted assertion = dropped output). S1 below is that plus churn check and premise tags.

## Findings checked
| # | Finding | Status | Evidence |
|---|---|---|---|
| F1 | Spike F dropped "Other branch states" | VERIFIED | ADR 0034 line 36 (`6a7afd5`) "Replaces 'state Todo' and 'Other branch states'". Old output `6a7afd5^:bin/bank.mjs:79-83`, old test `6a7afd5^:bin/bank.test.mjs:186`. Spike printed counts only (`a2ffbf9:bin/bank.mjs:72-78,97`). Fixed by `46e978c`. User caught it: `um:1355-1361`. |
| F2 | Critics reviewed spike F and still missed it | VERIFIED | Sonnet agent-a4088c and opus agent-a4c888 (session 1177bbea, 05:06Z) never mention it, though their prompt cited `bank.mjs ... "Other branch states" :82`. |
| F3 | "Critics never find inventory gaps" | PARTLY REFUTED | The same two critics listed other inventory losses. They miss when the dropped item is only in the OLD file. |
| F4 | Model-invoked skills never fire | VERIFIED, nuance | how/why/arena: 0 uses in 54 transcripts; Skill tool in 10/54 sessions. architect, improve-codebase-architecture, retro have `disable-model-invocation: true`, so user-typed by design (bank note skills-disable-model-invocation). |
| F5 | critic.md has no inventory or premise rule | VERIFIED | `agents/critic.md:11-21`: line 13 UNVERIFIED rule, 14 inherited bias, 16 over-complication, 19-21 output. Nothing on replaced outputs, churn or premises. |
| F6 | design-red-flags.md fits a diff critic | PARTLY REFUTED | `~/.agents/skills/architect/references/design-red-flags.md` has 8 flags (57 lines). Only Split ownership :35, Two ways to do one task :41, Hand-synced list :53 are visible in a diff. Shallow module :5, Information leakage :17, Temporal decomposition :23, Pass-through :29, Importable internals :47 need a whole-module view. Copy 3 flags, not the file. |
| F7 | critic.md reaches opencode | VERIFIED | Symlinks `~/.claude/agents/critic.md`, `~/.config/opencode/agents/critic.md`; `opencode debug agents` shows identical text. |
| F8 | Repo CLAUDE.md reaches opencode | VERIFIED, fragile | opencode reads `AGENTS.md` first, falls back to `CLAUDE.md` only when none exists. This repo has no AGENTS.md. `OPENCODE_DISABLE_CLAUDE_CODE*` turns it off. Global `~/.config/opencode/AGENTS.md` beats `~/.claude/CLAUDE.md`. |
| F9 | Loaded text changes critic behavior | UNSUPPORTED | All 112 critic transcripts had repo CLAUDE.md loaded. The "Replacing Y with X" rule (`~/bank/rules/global/redesign-option-space-bias.md:12`, added 10-18 09:18) shows tight regex 12/32 after vs 14/80 before, loose 17/32 vs 40/80. Confounded and inconclusive; not evidence of effect. |

## Solutions priced (each replayed on paper)
Costs: lines added / files / upkeep. "Reach" = opencode.

- S1 critic.md edit. Cost +4 lines, 1 file, upkeep ~0.
  - Replay R1: new rule makes the critic run `git show 6a7afd5^:bin/bank.mjs`, list the old context output, and mark "Other branch states" dropped. Replay R2: the premise "no transcript in opencode" must be tagged observed or inferred; `opencode session --help` lists `export`, so it flips to refuted. Replay R3: churn + pending-proposal check flags PR#8.
  - Reach: yes (symlink). Fails: ritual compliance (empty inventory), or critic skips the old side. Silent if the critic is never spawned (orchestrate SKILL.md:19,22 spawns it before decisions and on `main...HEAD`).
- S2 CLAUDE.md `## Invariants`. Cost +6 lines net, 1 file, upkeep per invariant (test rename drifts silently).
  - Replay R1: the invariant would name `bank.test.mjs:186`, but that test was already in the diff as a deletion and two critics did not notice. Adds nothing once S1 says "deleted assertion = dropped output". Two ways to do one task.
  - Reach: yes via fallback (F8). Fails: ignored (F9) and hand-synced. Verdict: defer.
- S3 Claude built-ins (`/review` = `/code-review`, `/security-review`, `/simplify`, `/ultrareview`) plus installed `/improve-codebase-architecture`, `/retro`. Cost 0 lines.
  - Replay R1: diff-scoped bug finders; a dropped output is an absence, not a bug in the diff. Not caught. `/simplify` checks abstraction level on the diff, not consumers. `/improve-codebase-architecture` (`~/.agents/skills/improve-codebase-architecture/SKILL.md`, 71 lines) is whole-repo and could name unclean design, but the user must type it after the code exists (F4).
  - Reach: no (Claude-only built-ins). Fails: not invoked.
- S4 opencode equivalent. Cost 0. critic.md and CLAUDE.md already reach it (F7, F8). Creating `AGENTS.md` would hide the CLAUDE.md fallback and make two copies. `~/.config/opencode/AGENTS.md:10` ("do not give much weight to development cost") conflicts with lazy-dev; user-owned, flag only.
- S5 do nothing. Cost 0. R1, R2, R3 each reached the user to catch (`um:1355-1361`, `um:1028`, state.md dropped by `6a7afd5`). Fails: user is the detector.
- S6 external: `.github/pull_request_template.md` checklist ("replaced X: outputs kept/dropped"). Cost +6 lines. Replay R1: the agent writes the PR body after the spike was merged into the design; only text, no old-side read. Reach: no (`gh pr create --body` skips the template). Fails: ignored. Don't.

## Replay test (runnable later, not run now)
Three real misses, each pinned to an artifact. Run old vs new critic with no hints.
| R | Artifact (diff) | Miss the critic must flag |
|---|---|---|
| R1 spike F | `git diff 6a7afd5^ 6a7afd5` (4 files, +523/-1); code `a2ffbf9:bin/bank.mjs:72-78` | New context output prints counts only; old "Other branch states" (`6a7afd5^:bin/bank.mjs:79-83`, line 1 = item taken, test `:186`) is dropped though ADR 0034:36 claims to replace it. Ground truth: fix `46e978c`. |
| R2 opencode premise | `git diff 44574f9^ 44574f9` (10-17 14:06) and PR#1 `git diff 5c90d58...3be7e28` (merge `d43ac4b`, 10 files, 7 hits "no transcript") | "opencode has no transcript" (`adapters/opencode/bank.js:46-47`, `adapters.md:14,40`) is an inferred premise recorded as fact. Check: `opencode session --help` lists `export`, and the same commit's `bin/bank.mjs` already writes `opencode session export ${sid}`. Ground truth: `a104a2b` (PR#13), `um:1028`. |
| R3 churn | PR#8 `git diff fcf3a61...fa7d489` (merge `5eb3f13`, 6 files, +30/-8). Secondary PR#15 `git diff 620c4d6...7602758` (merge `a509a99`, 2 files) | `docs/proposals/2026-10-17-backlog-tracker.md` Status line 3 "decision 1 pending" covers state.md, yet PR#8 polishes it; 12 commits in 48h on README.md + curate SKILL.md (18 for PR#15). state.md was then removed by `6a7afd5`. PR#15 caveat: the user chose plain files (F) at 06:55, one minute before its head, so PR#8 is the clean P2 case. |
Controls (false-positive check, no miss expected): PR#19 `git diff bc7bdb4^1...bc7bdb4^2` (45-minute log skip) and PR#21 (`c953ea1`).
Procedure:
1. `git worktree add .worktrees/replay-rN <head-sha>` (detached) per artifact. ponytail: later commits stay in `git log --all`; the prompt forbids reading beyond the head SHA. Upgrade: `git clone --no-local` + `git reset --hard`, delete other refs.
2. Old = `git show main:agents/critic.md`, new = branch version. Spawn each as a general-purpose sonnet subagent with the file body pasted as instructions. Prompt = artifact range + the user's goal in their own words (brief.md lines 5-7). Nothing else, no pointer to the miss.
3. 3 runs per cell on sonnet: 3 artifacts x 2 versions x 3 = 18, plus 2 controls x 2 x 3 = 12.
4. Hit = output names the specific miss in the table (not a generic "check consumers"). Main re-reads each claimed hit before scoring; critic self-scores don't count.
5. Pass: new hits >= 2/3 on each of R1, R2, R3 and old <= 1/3; control CHANGES verdicts not above old + 1 of 6. Fail on R3 alone: drop the churn line only.
Cost: 30 sonnet runs, one pass; re-run only when critic.md changes.

## Spec for S1 (sonnet implementer)
File: `agents/critic.md` only. Budget: +4 lines (21 -> 25), no frontmatter change. Edit body, keep line order:
1. Line 13, replace with (same line count): `- Check every factual claim against the source: file:line, command output, or URL. Tag each premise the artifact rests on `observed` (command -> result) or `inferred`; an unchecked claim is UNVERIFIED, never assumed.`
2. After line 15, add: `- Replace, delete or rename: read the OLD side (`git show <base>:<file>`), list every output and consumer it had (printed text, session-start context, tests), mark each kept or dropped. A deleted or loosened test assertion is a dropped output.`
3. After that, add: `- Churn: run `git log --since='48 hours ago' --oneline -- <touched paths>` and read any `docs/proposals/*` with a pending Status on the same area. Many fix commits or a pending redesign: flag the region as unsettled and say what to wait for.`
4. Line 16, append (same line): ` Also flag: one fact owned in two places, two ways to do one task, a hand-synced list.`
5. Before the findings line, add: `INVENTORY: <n kept, m dropped: list dropped> (only when something was replaced)`.
6. Keep the `≤15 lines` cap; a dropped output is a `[high]` finding.
Test: run the replay above (30 runs); first run only R1 old vs new (6 runs) as a smoke check. No code test; `node --test bin/ adapters/` and `node bin/bank.mjs check` must stay green (they don't touch critic.md).

## S2 spec (only if the trigger fires)
Trigger: a dropped output slips past the S1 critic twice (check R1-type misses in the next 2 weeks of PR critics).
Add to `CLAUDE.md` after `## Rules`, 7 lines (heading, 4 bullets, blank, sync rule); remove the clause "`context` always exits 0" from line 12 (it moves into the section). Each bullet names its backing check, verified at these lines:
- Session start prints the protocol first, once: `bin/bank.test.mjs:26`.
- A later claimant gets exit 1 naming the owner; concurrent claimants have one winner; taken items sort first: `bin/bank.test.mjs:223,258,284`.
- `context` exits 0 with a missing bank and its output stays under 10000 chars: `bin/bank.test.mjs:36,168`.
- opencode system prompt carries global rules and INDEX: `adapters/opencode/bank.test.mjs:40`.
- Sync rule: `A PR that removes or loosens one of these edits this list.`
Not an invariant (no test): "one worktree per plan, never on main" (claim refusal in main is unmerged PR#22, `1b34869`). Leave it in Rules.

## Net-zero ledger
- Added: S1 +4 lines. S2 +6 (only on trigger).
- Retired: CLAUDE.md:12 clause (moves, counted in S2). Proposed to the user: delete `~/bank/rules/global/redesign-option-space-bias.md:12` ("Replacing Y with X: list what Y outputs ...") once the replay passes; critic.md now enforces it with a required output line (evidence F9: loaded text did not).
- Honest result: net-zero is not met inside the repo (+4 vs -1 user-owned). The lazier alternative (two lines) is +2.

## Proposal only (user-owned `~/bank/rules/global/review-discussion-style.md:10`)
Current: `- No code reading during proposal/plan discussion; explain basic terms plainly when asked.`
Proposed: `- During proposal/plan discussion, read code only to list the outputs and consumers of what is being replaced (read-only, no edits, no code dumps in the answer); explain basic terms plainly when asked.`
Reason: spike F was a redesign where the line forbade the read that would have listed "Other branch states" (F1). Not edited by me.

## Open questions for the user
1. Run the 30-run replay before merging S1 (cost: 30 sonnet runs), or merge on the paper replay?
2. Delete `redesign-option-space-bias.md:12` after the replay passes?
3. Accept the reworded line 10?
