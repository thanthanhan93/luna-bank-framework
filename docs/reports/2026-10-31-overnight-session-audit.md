# Session audit: overnight orchestrate runs (Oct 30 23:30 → Oct 31 08:15)

Status: discussion draft. Scope: 9 Claude Code sessions in
`~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/`, ~45MB transcript,
6 orchestrate runs, 380 subagent transcripts. Backlog:
`work/luna-bank-framework/backlog/discuss-session-audit-findings-orchestrate-cost-patterns-fla.md`.
Problem classes: 9.

## Output of the night

8 PRs: #189 (pi adapter setup), #191 (cheap-perception), #192 (skills layer),
#193 (cost-visible retrieval), #194 (eval token cost), #195 (background curate),
#196 (curate skill route), #198 (episodic auto-capture). No user correction was
dropped; debate loops converged (3-4 rounds, no infinite debate).

Total cost: ~660M tokens (main sessions 204M + 380 subagents 456M).

## Subagent cost by role

| Role | Runs | Tokens | Avg/run |
|---|---|---|---|
| implementer | 213 | 224M | 1.05M |
| luna-bank:critic | 81 | 130M | 1.61M |
| general-purpose | 71 | 97M | 1.37M |
| Explore | 15 | 5M | 0.35M |

Critic has the highest cost per run although its output is short: it re-reads the
whole diff + spec every round.

## Problem 1: review-until-no-findings loops dominate cost

- PR #192: 8 review rounds = 24M tokens; PR #196: 6 rounds = 20M; PR #193:
  6 rounds x 2 axes (Spec + Standards) = 17M.
- Round cost does not shrink when findings shrink: PR #196 round 6 cost 5.95M
  (the PR's most expensive round) while returning only doc nits.
- Rounds 3+ are almost entirely nits / citation drift (line numbers move after
  each fix), but every round re-runs 2 full critics (Spec + Standards axes).
- Duplicate review call found: "Round 2 code review (retry)" (session bd67f8).

## Problem 2: flaky-test whack-a-mole across sessions

11 separate implementer agents across 5 of 6 sessions each re-fixed the same
flake class: "Fix flaky backlog test via git timeout env", "De-flake
context.test project identity", "Fix context-guard flaky test", "Fix flaky sync
--bg timing test", "Fix flaky pi stub poll", "Fix path-length flaky protocol
test", "Fix opencode test flakiness root cause", plus 3 more. Root cause is one
hardcoded timeout pair (`execFile timeout: 5000` in the opencode adapter,
`paths.mjs git() timeout: 2000`), diagnosed once, late, after ~3 symptom-patch
rounds (5 flake-fix commits widening polls 10s→20s→100→400→1000→3000→5000ms).
One session also ran the full suite 41 times and `git status --porcelain` 42
times.

## Problem 3: plan phase costs 10-15M per orchestrate

Every orchestrate runs the trilogy "Write implementation plan" (2.1-7.4M) +
"Plan critic" (2.0-4.5M) + "Revise plan per critic" (0.3-3.8M). The three most
expensive single agents of the night are all plan writers: 7.39M, 5.80M, 5.36M.

## Problem 4: per-round fix agents multiply

Each review round spawns separate fix implementers for code and for docs
(e.g. "Fix review round 1: code and tests" 2.9M + "Fix review round 1: docs"
0.7M). bd67f8 ran 66 implementer spawns (84M) for one backlog item.

## Problem 5: logs written once, then stale for hours

- 96cad7b7: log `2026-10-31-0205-eval-token-cost.md` last touched 03:02 saying
  "PR 194 awaits user merge approval", but the session ran review rounds 2-4
  until 08:14. Final state only in the transcript.
- da2f75f5: log `2026-10-31-0153-cost-visible-tiered-retrieval.md` last touched
  03:02; review rounds 2-6 of PR #193 (5 hours) unrecorded.
- Root cause A: the orchestrator updates the log at the first milestone (PR
  open) only; review rounds are background subagents, and no one writes between
  rounds.
- Root cause B: stub/log mismatch — `2026-10-31-0159-stub-96cad7b7.md` says
  "session left no log" while a log exists; the hook matches logs by session id
  but logs are named time+slug with no session reference.
- Subagents never write logs (by design); their 456M tokens appear in the bank
  only as one Done line.

## Problem 6: sessions end mid-flight with no resume point

4 of 9 sessions ended with a review round in flight or
`pendingBackgroundAgentCount: 1`. 96cad7b7 was cut during review round 4 and
its fix report never landed. Overnight orchestrate runs stalled 104-259 min
(machine asleep, user absent) despite the "user answers nothing this session"
design, and two sessions stalled simultaneously 04:04-05:00.

## Problem 7: cross-session coordination orphaned

d84f29ae sent 10 SendMessage calls to sessions `4c`, `b2`, `5c`, `01` plus an
agent; none reported back within the session. A critic subagent also leaked a
background shell and an orphaned `TaskStop` (session 002297).

## Problem 8: in-flight work destroyed at the edges

- One user interrupt at 07:22 killed review rounds running in background agents
  of two parallel sessions at once (bd67f8: "Round 2 docs critic" 1.6MB,
  "Round 2 code review (retry)" 0.7MB; da2f75: both round-6 axes); both
  sessions ended 9-13 min later without re-running those rounds. Same in
  d84f29ae: "Critic R8 (sonnet)" interrupted while only its opus twin finished.
- Orchestrator TaskStop discarded two large finished agents in 1bda37 (live
  smoke of /curate skill route, 0.77MB; curate drafter smoke, 0.69MB) - the
  live-smoke evidence never reached the orchestrator.
- 7 of ~340 agents finished with `finished: false` in meta.json, each after
  0.3-1.6MB of work.
- Every review round re-reads the plan + diff from scratch: bd67f8 had 32
  distinct agents read the background-curate plan (174 reads); 96cad7 14
  agents read the eval-token-cost plan (132 reads). This is the mechanism
  behind Problem 1's round cost.
- `bank.mjs check` ran ~250 times across the 6 sessions (fresh full node
  process scanning the bank each time).
- Bank test flakiness beyond the timeouts: `sync --bg: returns fast` 1054ms
  (bin/sync-commit.test.mjs:179), curate-nudge tests, and "full suite exit 1
  once, could not reproduce, failing set differs" reports.
- `eval/run.mjs` under-reports USD on failed runs (null cost counted as 0) -
  found by an implementer in 96cad7, still unfixed at day end.

## Problem 9: graphify rule not exercised during implementation

The CLAUDE.md rule "trace code relationships with the graphify graph before
reading files" fired zero real graphify calls in all 6 orchestrate main
sessions; the only real usage overnight was the cheap-perception research
agents (session 47e1ab) running `graphify query/explain/extract` to evaluate
graphify itself (latency, staleness, extract cost) for PR #191. The 374
subagent files containing "graphify extract" are the injected CLAUDE.md rule
text, not invocations. Plan writers paying 2-7M tokens reading the repo never
queried the graph either. Caveat: implementer briefs carry exact file paths
from the plan, so navigational reads concentrate in the plan phase - which is
exactly where the graph went unused.

## Re-audit: criteria pass (Oct 31, all 8 criteria applied)

Scorecard flags per session (clean = no witness):

| Session | C1 | C2 | C3 | C4 | C5 | C6 | C7 | C8 |
|---|---|---|---|---|---|---|---|---|
| 1bda37 (PR #192/196) | clean | FLAG 62 impl/32 tasks | FLAG nit-only r5-7, user had to stop loop | FLAG critic avg 2.53M (+57%) | clean | clean | clean | clean |
| 47e1ab (PR #191) | minor: Boy Scout test fix out of scope | clean 4 impl | clean 9->0 | clean critic 0.54M | clean | FLAG log written only when user asked | clean | FLAG "accepted by debate" overstated, fixed by review |
| 002297 (PR #198) | minor: 2 files beyond plan, disclosed | clean 37/37 = 1.0 | minor: findings 17->20 into r2, then 15->7 | minor: opus critic 2.26M (+40%) | clean (66/66 finished) | clean | clean | clean |
| 96cad7 (PR #194) | FLAG fix rounds escaped plan files (adapters/pi, opencode, testkit) | FLAG 18 impl/12 tasks, same files re-edited 4-5 rounds | FLAG standards 5->15->6->8, repeat findings, never APPROVE | FLAG implementer avg 2.10M (2x) | FLAG cut mid-r4, no convergence proof | minor: log claimed rounds fixed while round in flight | clean | clean |
| bd67f8 (PR #195) | flag: test assertion edited beyond brief | flag 66/29 = 2.3x, but 31 spawns were haiku bookkeeping | clean R1 30+15 findings, R2 stopped | FLAG implementer avg 2.26M (2.2x) | clean (resume point clear) | clean | clean | clean |
| da2f75 (PR #193) | clean | flag 26/14 = 1.9x, 3 separate flake-fix spawns | clean 16+9 -> 4+0, APPROVE r4 | clean 1.01M | minor: 2 reviewers stopped, no TaskStop witness | CORRECTS: log NOT stale - updated 08:32 with round-6 kill + flake fixes | clean | clean |
| d84f29 (dashboard) | clean | n/a (no plan) | FLAG 8 review rounds, R8 still CHANGES when cut | FLAG single opus agent 75.1M tokens (~45x baseline); critics avg 2.2M | clean | minor: rule write recorded as "on user order", transcript shows a question | clean | clean |

Corrections to earlier findings: bd67f8's plan has 29 tasks, not 14 (14 was
da2f75's); da2f75's log was not stale after all (the earlier 03:02 mtime read
was pre-update; it records the round-6 kill and flake fixes).

New findings from the pass:
- Worst session by criteria is 96cad7: flagged on C1, C2, C3, C4, C5 - the
  only session where the PR review loop never converged (17.3M critic tokens,
  zero APPROVE) and fixes escaped the plan's file boundary into adapters.
- The single most expensive agent of the entire night surfaced only in this
  pass: one opus "Design and build cost dashboard" run in d84f29 at 75.1M
  tokens (~45x the implementer baseline, ~70x its sibling agents).
- Three sessions needed user intervention to stop a review loop (1bda37
  "stop the review-for-nits loop now"; d84f29 "round 8 cut short"; 96cad7
  stop order mid-round) - loop termination is a missing automation surface,
  consistent with fix #1 (nit cap).
- Scope size correlates with cleanliness: the two small-scope sessions
  (47e1ab, 002297) are near-clean on all 8; every session whose review loop
  ran >= 4 PR-review rounds carries a C3 flag.

## Exhaustive sweep (all ~417 agent transcripts, Oct 31)

Full per-agent extraction pass (meta + brief + final result + Edit/Write
paths + usage), no sampling. Headline: **B (beyond brief) and W (unwitnessed
claims) are effectively clean** - implementers stayed inside briefs' file
scopes, and nearly every "done/passing" claim has an in-transcript test run.
New findings, by severity:

- **Possible regression on merged work**: 1bda37 implementer a32bcdad
  (Task 5) reported "one new full-suite failure, outside Task 5's file
  list" and fixed neither it nor its root cause; 5 sibling implementers
  committed with the suite red on a pre-existing failure. Whether the new
  failure survives on main needs a check.
- **Dead-review round**: bd67f8 round-2 review needed 3 attempts - agent
  a18ea1cf died on a bad model id ("tier-2"), retry ab264923 spawned with
  `model: null` and was interrupted, third attempt completed. Docs critic
  a240a5d2 burned 3.7M tokens and was interrupted with zero deliverable.
- **Edit-path blind spot for auditing**: many implementers (002297 ~24,
  da2f75 most) apply changes via Bash `python3 <<EOF` / sed heredocs
  instead of the Edit tool - tool_use file_path extraction under-reports
  touched files; any telemetry must parse Bash heredocs.
- **Identity of the 75.1M agent**: d84f29 parent ae11b934 (opus, 348 tool
  calls) spawned 16 critics over 8 rounds; its PR #199 loop kept finding
  real defects through round 8 without APPROVE, PR still open. The
  sibling PR #197 loop terminated correctly (r8 opus APPROVE); rounds 5-8
  there were nits-only - a nit-threshold stop would have saved ~60%.
- **Report clobbering**: background-wait notifications can overwrite an
  agent's final report message (da2f75 aeb4fd - report one turn earlier
  than the final reply); downstream readers of the last message see only
  the housekeeping notice.
- **Fix agents leave monitors running**: da2f75 a4c6b5bd/ae725f3d final
  messages are "stale monitor notice" housekeeping; test evidence sits
  mid-transcript, invisible to a final-message reader.
- **Protocol deviations**: backlog item edited in place with Edit instead
  of `backlog` commands (bd67f8 a9cc5c58); a session log written with
  lesson scopes set without checking the glossary and Failures lines
  lacking evidence, never corrected (002297 ab80bc46).
- **Unverified flake dismissal**: an implementer dismissed a first full
  suite exit 1 as "assume a flake" without diagnosis (1bda37 a018309e).
- **Depth-2 layer clean**: all depth-2 agents (4 in bd67f8, 2 in 002297,
  1 in 1bda37, 24 in d84f29, 9 sampled) show coherent briefs, no
  telephone drift, no orphans; d84f29 metas carry `parentAgentId`, so
  parent linkage exists at least for nested critic spawns.
- **Commit-message drift**: the 002297 plan's per-task commit template
  carried stale task numbers - tasks 11/12/17/26/27/28 committed one
  task number off, each disclosed as a deviation.

## Final full-coverage pass (C1-C9 + severity matrix, all 9 sessions)

All critic transcripts across the 6 loop-bearing sessions were parsed into a
severity x round matrix (HIGH = module/design rework, MED = functional, LOW =
doc drift/citation, NIT = style). Per loop highlights:

- 1bda37 (PR #192/#196): zero HIGH-late - all 8 HIGHs sat in proposal/plan
  review before implementation; after-implementation rounds were MED/LOW/NIT
  only, rounds 5-7 of PR #192 were 100% LOW (doc drift/citation). Repeat
  finding chains: quoteDesc escaping across 3 rounds with partial fixes;
  stale file:line cites in 4 rounds. Nit-threshold stop (max severity <= LOW)
  would have saved 4 of 14 after-implementation rounds (~29%, 8 agents).
- 002297 (PR #198): every round carried HIGH/MED - a nit cap saves nothing;
  the layering worked (proposal HIGH persisted to r4, then plan review caught
  5 HIGH plan defects before code). Cleanest large session.
- da2f75 (PR #193): textbook loop - HIGHs dried by r2, opus APPROVE r4,
  PR loop nits-only by r5; nit stop saves rounds 5-6. Repeat finding
  "~0t false tag" survived 4 rounds. Verification asymmetry: the Standards
  (sonnet) axis ran node --test/bank check in 0 of 9 rounds while the Spec
  axis ran them every round.
- 96cad7 (PR #194): plan loop healthy (HIGHs front-loaded r1-3, APPROVE r4);
  PR loop never converged - spec axis was nits-only for 3 straight rounds
  while standards found a genuine HIGH at r4 (weakened settle test); 4
  findings carried over from the design-phase review were never re-fixed.
  Nit stop saves plan rounds 3-4, nothing on the PR loop.
- d84f29 (PR #197/#199): PR #197 (a markdown-only diff) spent 8 rounds, its
  only HIGH landed r6, APPROVE r8 - rounds 7-8 savable. PR #199 still had
  real HIGHs at R8 (curate-dedup spend unlinked, ~32% run undercount) - no
  safe early stop exists; process flag: R8 ran despite the proposal
  recording "no more critic rounds by user order". Verification gap: R1-R4
  ran no node --test/bank check. Critics disagreed on a number (R1 "~3x
  inflation" vs R5 "~1.7x") - one of them was wrong for 4 rounds.
- Small sessions: f2ad74b8 clean on all nine criteria. 14329f65 flagged C3
  (PR #189 merged ~3 min after opening, zero review - user-ordered, but a
  review gap) and C2 (first diagnosis falsified by a turn-2 probe, honestly
  logged).

Synthesis for the loop-cost question:
1. Two distinct causes of non-convergence, needing different fixes: reviewer
   noise (LOW/NIT tails - fixed by a severity-threshold stop, would have
   saved ~10 rounds across 4 loops) and genuine late defects (HIGHs in
   PR #199 R8, PR #194 r4 - NOT stoppable, only fixable upstream at plan
   phase or accepted as iterative discovery).
2. The plan-review layer works: in every session where plan review ran, it
   front-loaded HIGHs before code (1bda37 zero HIGH-late; 002297 plan review
   caught 5 HIGHs the debate missed). Sessions without a plan review
   (d84f29's direct builds) show HIGHs bleeding into late PR rounds.
3. Sonnet critics systematically skip verification commands where opus ones
   run them (da2f75: 0/9 vs 9/9) - a verification-witness requirement per
   critic round is a cheaper fix than upgrading models.

## Phase outcome audit (per-phase grades, composed from all passes)

Grades per orchestrate phase; n/a where the phase did not run. Witnesses are
in the sections above.

- **1bda37** - Plan: pass with one defect (escaping edge cases unlisted ->
  quoteDesc chain r2->r3->r6); all 8 HIGHs caught pre-code. Implement: 62/32
  spawns, one new suite failure introduced (fixed in-stack). Review: flag -
  4/14 post-code rounds LOW-only; stale-cite repeat across 4 rounds; r6
  stopped with an open MED. Fix: flag - adapters.md re-fixed 3 consecutive
  rounds (partial fixes). Debate: pass (3 critics, redesign pre-code only).
- **002297** - Plan: flag-minor - plan review caught 5 HIGH (false task
  premise, unrunnable expectations, broken edge) but Files list still missed
  2 files. Implement: pass - 37/37 = 1.0, ~84% first-pass (6 cheap fix
  spawns). Review: pass - every round carried HIGH/MED, no false-alarm tail.
  Fix: pass. Debate: flag-minor - the secrets-rule HIGH survived 3 debate
  rounds before the plan review killed it.
- **96cad7** - Plan: flag - 4 design-phase findings carried over and never
  re-fixed; Files list missed eval/repo.mjs and adapters (fix rounds escaped
  into them). Implement: flag - 18/12, implementer avg 2.10M (2x), 37.7M for
  12 tasks. Review: flag - spec axis nits-only 3 straight rounds (exhausted)
  while standards found a genuine HIGH at r4; the two axes ran out of phase.
  Fix: flag - round-5 fix never review-verified. Debate: n/a (peer-ordered).
- **bd67f8** - Plan: flag-minor - Task 19's brief missed a test file the
  task had to touch. Implement: flag - 66 spawns (35 real + 31 haiku
  bookkeeping), avg 2.26M. Review: flag - round 2 needed 3 attempts (bad
  model id, model:null retry, interruption); docs critic burned 3.7M with
  zero deliverable. Fix: pass on sampled rounds. Debate: pass (5 rounds,
  converged).
- **da2f75** - Plan: pass - plan critic killed 2 vacuous regexes pre-code.
  Implement: pass - avg 1.01M at baseline; 1.9x spawn ratio from fix rounds,
  not re-implementation. Review: pass with two misses ("~0t" false tag
  survived 4 rounds; Standards axis verified 0/9). Fix: pass (monotone
  decrease). Debate: pass - opus APPROVE r4, correctly stopped at r4.
- **d84f29** - Plan: fail by definition - no plan review, HIGHs bled into
  PR-round 8. Implement: flag - single 75.1M opus run instead of phased
  tasks. Review: flag - R1-R4 no verification; critics disagreed on a number
  for 4 rounds (~3x vs ~1.7x); R8 ran against a recorded user order. Fix:
  flag - the r6 fix caused the r7 regression. Debate: n/a.
- **14329f65** - no plan/debate; Implement: flag-minor (first diagnosis
  falsified by turn-2 probe, honestly logged); Review: gap - PR merged ~3
  min after opening, user-ordered.
- **f2ad74b8** - Debate/design outcome only: pass (6 backlogs + templates,
  no redesign); other phases n/a.

Phase-layer pattern: every flagged Plan outcome is a Files-list/brief
boundary defect (cheap to fix: brief templates must enumerate the exact file
set and its escape/encoding edge cases), and both Review-outcome failures
are verification asymmetry, not judgment quality - the matrix's HIGH-late
cell was populated only where plan review was skipped (d84f29) or carried
over findings died in flight (96cad7).

## Clean areas

Tool errors near zero (~15 total, none repeated per tool); no API errors, no
rate limits; no pathological tool loops; largest tool output ~8.5KB; debate
loops converged on their own.

## Candidate fixes (to discuss, not decided)

1. Nit cap: at round >= 3 with nit-only findings, one batch-fix round, then
   re-review only the touched hunks (not 2 full critics).
2. Fix the timeout root cause once (`paths.mjs git()`, opencode `execFile`).
3. Cap or down-tier the plan-phase agents.
4. Merge docs-fix into the code-fix implementer per round.
5. PreCompact block-once gate: PreCompact hook may block compaction
   (`decision: "block"`, confirmed by Claude Code hooks reference); block once
   when the session log is stale, marker-guarded against recovery-type
   deadlock; plus upgrading the Stop-hook warning at CTX_WARN to a one-time
   forced log write.
6. Stub/log mismatch fix: logs carry a `session:` field or the hook matches by
   branch/time window.
7. Per-round one-line log entry from the orchestrate wrapper (round N verdict +
   findings count).
8. Second observability channel (direction, not decided): append-only telemetry
   JSONL written at event time instead of post-hoc transcript parsing - hooks
   append mechanical events (SubagentStart/Stop with meta.json role+model, tool
   error, compaction, log write), the orchestrate wrapper appends process
   events (round N, verdict, findings count, nits-only flag). One owner module.
   Signal classes defined once in code on top: effectiveness (rounds-to-clean,
   verdict trajectory), savings (tokens per phase/role, full-suite run count,
   duplicate calls), process errors (log mtime age, mid-flight endings,
   compaction count, permission stall, stub/log mismatch). An LLM sidecar
   watcher (claude-mem style) is the rejected-for-now heavier alternative.

Refinements from the severity-matrix and phase passes: #1 becomes a
severity-threshold stop (dừng khi max severity <= LOW) - it saves reviewer
noise (~10 rounds) but must never mask genuine late HIGHs; three new fix
candidates: (9) brief/plan template must enumerate the exact file set plus
escape/encoding edge cases (every flagged Plan outcome was a brief-boundary
defect); (10) every critic round must run a verification witness
(node --test/bank check) - sonnet critics skipped it where opus ran it;
(11) enforce a plan-review round before implementation - the only sessions
with HIGH-late findings were those that built without one.

## Follow-up pass (Nov 1): real orchestrate sessions after the overnight runs

Window: Oct 31 07:49Z to Nov 1 ~11:30Z.
Only sessions that ran orchestrate were counted (about 28 other sessions skipped; 7d8709df ran 19 critics but never invoked orchestrate).
Method: one subagent read the transcripts with jq, applied the criteria above, and checked git for landed fixes.
Per-round finding counts and the severity x round matrix were not rebuilt; critic verification witnesses were checked informally only.

### Sessions

- **a1f082ee** (Nov 1 07:02-11:22Z): explicit `/orchestrate`; spec/test audit, then 3 fix waves; 53 subagents (36 implementer, 7 general-purpose, 1 critic, 2 Explore, 2 fork), ~52.5M subagent tokens, main ~26.9M; PRs #230, #231, #232.
- **c07d8d6d** (Oct 31 17:12Z to Nov 1 05:24Z): ran through `/auto-mode`; main read `orchestrate/SKILL.md` at 17:15, then dispatched implementer, critic, Plan; code-architecture migration steps 1-8; 48 subagents (27 implementer, 12 critic, 1 Plan), ~55.4M subagent tokens, main ~60.3M; about 15 PRs.
- **d84f29ef** (after 17:00Z): `/orchestrate` at 17:02; resume-flake plan, 5 tasks; PR #204 merged 18:11; transcript ends 17:12Z, end state unverified.

### The 9 problem classes

| Class | Status | Evidence |
|---|---|---|
| 1 review loops | improved | 1 round per PR in a1f082ee and d84f29ef; c07d8d6d step 1 took 3 rounds, steps 6-8 one each; critic cost 0.40M (sonnet) and 0.59M (opus) vs 1.61M overnight; fix 1 not landed, so the cause is smaller scope |
| 2 flaky whack-a-mole | improved | timeout root fix landed (PR #204); no flake-fix agents in later sessions |
| 3 plan cost | reduced | c07d8d6d plan ~4.3M (writer 0.69M, Plan 0.95M, critics ~3.4M) vs 10-15M; Files-list defects still occurred 3 times (a1f082ee W2b stale fixture missing `summary`, W2d contradictory spec lines, d84f29ef Task 5 missed overview pages 03 and 04) |
| 4 fix-agent multiplication | improved | implementer spawns per plan task: c07d8d6d ~1.2x, d84f29ef 1.4x (within C2); fixes per round still split into 2 parallel calls |
| 5 stale logs | not seen | logs fresh at end of a1f082ee and c07d8d6d; one minor case: c07d8d6d step-1 log closed at 22:18Z while work continued ~7h |
| 6 no resume point | not seen | a1f082ee and c07d8d6d (1 killed agent); d84f29ef unverified |
| 7 orphaned coordination | not seen | one d84f29ef SendMessage at 16:09 with no confirmed reply (unverified) |
| 8 in-flight waste | recurred | c07d8d6d: TaskStop of agent acd09e81 (2.76M tokens, unfinished) at 20:56 after a wrong stacked merge; 13 interrupts, 5 TaskStops; `bank check` ~81 runs in a1f082ee and ~59 in c07d8d6d vs ~42 overnight |
| 9 graphify unused | partial | only a1f082ee ran the CLI (main 2 calls, 3 audit agents 1 each), after the user asked at 07:16; c07d8d6d (48 subagents) and d84f29ef 0 calls; no orchestrate session started after commit 210e452 (CLAUDE.md graphify fix), so its effect is unverified |

### Candidate fixes status

- Landed: fix 2 (PR #204: `BANK_GIT_TIMEOUT_MS`, `BANK_ADAPTER_TIMEOUT_MS`).
- Not landed: fixes 1, 3, 4, 5, 7, 8, 10, 11 (`orchestrate/SKILL.md` has only unrelated commits; PreCompact hook unchanged; `agents/critic.md` has no severity cap).
- Unverified: fix 6 (related stub commits address other issues), fix 9 (`implementer-brief` skill exists; contents not read).
- Adjacent, not from this list: auto-mode skill (PR #197), graphify rule (210e452).
- Gains in classes 1, 3, 4 are not attributable to fixes.

### New problems (not in the 9 classes)

Confirmed = seen directly in a transcript.

- **A. Auto-mode classifier blocks (confirmed, c07d8d6d).**
  75 "Blocked by fast classifier" and 4 "Denied by auto mode classifier" on push, subagent spawn and PR-body writes.
  The user had to run `! git push`; ~45 min lost (21:08-21:53).
  The orchestrator then edited directly (45 Edit, 17 Write in main), against "edits go to subagents".
  Known behaviour: `knowledge/global/claude-code-auto-mode-classifier`.
- **B. Subagent handback channel (confirmed).**
  Subagent reports arrive as a wrapped user message, not a final assistant message (154 in c07d8d6d).
  Final-message auditing returns empty; fix 8 telemetry must read this channel.
- **C. Stacked-PR sync error (confirmed, c07d8d6d).**
  The orchestrator merged main into the stack top, wasting 2.76M tokens; the fix was done bottom-up.
  `SKILL.md` has no stacked-PR rule.
- **D. Verification slips, self-caught (confirmed, small count).**
  An unmeasured "569 tests pass" in a PR body, `rc` of `tail` read as the test result, "rc 0 at this head" claimed for a PR not rerun.
  Same asymmetry as fix 10, but on the orchestrator's own claims.
- **E. Worktree misplacement (confirmed, a1f082ee).**
  Task worktrees nested inside the item worktree; `git branch -d` compared against main.
- **F. Main-session cost (confirmed, c07d8d6d).**
  Main 60.3M vs 55.4M for all subagents, 7 compactions.
  Already tracked by backlog `orchestrator-lead-architecture-per-task-lead-sessions-to-cut`.
- **G. General-purpose audit and live-smoke agents (confirmed, a1f082ee).**
  5 first-wave agents cost ~22.9M, 44% of subagent spend.
- **H. Huge single implementer calls (cost confirmed, cause unverified).**
  9.36M for step 4, 4.7M and 5.4M for two PR steps in c07d8d6d.
- **J. `/model` set to "tier-lead" (confirmed).**
  2 `model_not_found` errors in the c07d8d6d main session (17:13, 17:14); recovered.
- **Positive:** a1f082ee ran 7 tasks per wave, one worktree per task, a combined verify, and 0 red merges.

Candidate fixes added from this pass (to discuss, not decided; each needs its own evidence check before spec):

12. Orchestrate under auto-mode: allowlist push and PR commands, or queue them for the user, so the orchestrator does not edit directly while blocked (A).
13. Telemetry reads the subagent handback channel (B); extends fix 8.
14. Stacked-PR rule in `SKILL.md`: sync bottom-up, never merge main into the stack top (C).
15. Extend the verification witness (fix 10) to the orchestrator's own claims in PR bodies and logs (D).
16. Worktree path rule in `SKILL.md`: task worktrees beside, not inside, the item worktree; delete-check against `origin/main` (E).
17. Cap or down-tier general-purpose audit agents; extends fix 3 (G).
18. Brief enumerates the file set for large implementer calls; same direction as fix 9 (H).

### Lessons from the two passes

- **Gains come from scope, not fixes.**
  Classes 1, 3, 4 improved because tasks were smaller and the user steered the goal; only fix 2 landed.
  Fixes 1 and 3 target problems that went away at this scope; they matter again only if large tasks and review loops return.
- **Problems seen in both audits are the strongest evidence.**
  Brief/file-list defects (fix 9, 18) and missing verification witnesses (fix 10, 15) appear in both; class 8 (in-flight waste) recurred.
- **Role discipline breaks under a block.**
  When the auto-mode classifier blocked push and spawn, the orchestrator edited files itself; a prompt reminder did not hold, so the fix needs structure (A, fix 12).
- **Real orchestrate sessions are found by content, not by tag.**
  c07d8d6d ran through `/auto-mode` with no `/orchestrate` tag; the sign is main reading `orchestrate/SKILL.md` and then dispatching agents.
- **Handback channel.**
  Subagent reports arrive as wrapped user messages, so a final-assistant-message audit returns empty (B).
- **Sample is small.**
  3 sessions of 2 workload types; A, C, E, G were seen once and wait for a second occurrence before spec.
- **Audit cost.**
  One manual pass took ~15 min and ~54k subagent tokens; this recurring cost is the argument for the telemetry channel (fix 8), still a direction, not decided.

### Tradeoffs per candidate fix (assessment, not decided)

| Fix | Gain | Tradeoff / caution |
|---|---|---|
| 9, 18 brief lists exact file set and edge cases | stops file-list defects (both audits), shrinks huge implementer calls | longer briefs, costlier plans; misses files the plan author also missed |
| 10 witness every critic round | sonnet critics stop skipping verify | more time and tokens per round; more full-suite runs (class 8 already up) |
| 15 witness on orchestrator claims | stops unmeasured "N tests pass", `tail` rc read as result | orchestrator must rerun or quote output; PRs slower |
| 12 auto-mode push/PR allowlist or queue | removes the ~45 min stall and direct edits | allowlist widens the security surface; queue needs the user present |
| 14 stacked-PR rule | avoids the 2.76M-token waste | seen once, one workload type; longer SKILL.md |
| 16 worktree path rule | no nested worktrees, no wrong `branch -d` base | seen once; the `origin/main` part may duplicate rule worktree-from-origin |
| 17 cap or down-tier general-purpose audit agents | cuts most of 44% of subagent spend | shallower audits; a cheaper tier may miss what a strong one catches |
| 1 severity-threshold stop | removes reviewer noise (~10 rounds overnight) | must never mask late HIGH; value low at current scope |
| 3 cap plan-phase agents | cuts plan cost | plan already ~4.3M without it; weaker plans raise file-list defects |
| 11 enforce plan review | sessions with late HIGH were those without it | adds plan cost; opposes fix 3, decide together |
| 5 PreCompact block-once | log written before compaction | recovery deadlock risk, needs marker guard; class 5 not seen this pass |
| 6, 7 stub/log match, per-round log line | resume point, round counts | classes 6, 7 not seen; d84f29ef data incomplete |
| 8, 13 telemetry JSONL incl. handback channel | cheaper audits, live numbers | new module and hooks to maintain; transcript-only needs no code but costs ~15 min per audit; LLM sidecar rejected for now |
| 4 merge docs-fix into code-fix implementer | fewer agents per round | class 4 already within C2; briefs get more complex |

Class 8 has no fix in the 11 original candidates; fix 10 would raise `bank check` runs.

### Coverage gap (as of 2026-11-01 ~12:55)

Sessions after ~11:30Z were not analysed, including `orchestrate-audit-followup` and `backlog-creation-gate` (log 12:53); whether they ran orchestrate is unchecked.
`guard-definition` and `skill-trigger-eval-hooks` (today) were not confirmed as non-orchestrate, only counted among ~28 skipped sessions.
Any real orchestrate run after commit 210e452 is the first data for classes 8 and 9.
