# System improvement proposal, version three (2026-11-14)

**Status: decided 2026-11-15.**
The owner adopted three changes, built in the PR that set this status:
- **Decision table for orchestrate runs (O1, shrunk):** `agent-skills/orchestration/orchestrate/references/decisions.md` owns which decisions inside a run ask the user; the owner delegated the marks.
- **Batched review per subsystem (from backlog `session-cost-discipline`):** orchestrate step 5 reviews one subsystem's changed files per call with one checklist.
- **Success-line field in the PR body (C2, shrunk):** the `pr` skill's Evidence section opens with the goal line the change moves and how it is re-checked.

Not carried, by the owner's choice on 2026-11-15: every other change below, the guard that blocks an `Agent` call with no model, eval history with a dated baseline (C7), the re-spawn cap (briefs already require a checkpoint, `delegate-to-subagent/SKILL.md:16`), the router credential preflight and deliverable-first.
Changes done or covered elsewhere before the decision: F1, B1, O2 (PR 468), O3, O4, O6, O8, C6, K6; the status per change is in bank `work/luna-bank-framework/docs/system-audit-and-proposal/2026-11-15-proposal-v3-status-vs-prs-report.md`.
The text below is version three as reviewed; two reviews found wrong figures and citations in it (`system-audit-and-proposal/2026-11-14-system-proposal-v3-review-report.md`), not applied.

The owner wants to decide what to change so that the cost and the quality of the framework, and of the work it produces, are under control.
This doc proposes 23 changes in the three parts of `docs/goals.md`: bank-memory, curate and orchestrate.
Each change names the success line it serves, what exists today, the evidence, a baseline and a recommendation.
The owner can accept or reject each change from this doc alone.
Nothing here is built, and no code, rule, skill, guard or setting changes before the owner decides.

Version two (25 changes in four parts) is kept unchanged as `docs/proposals/2026-11-14-system-improvement-v2-proposal.md`.
Section 7 says what happened to each of its changes.

## How to read this doc

- **Paths.** Paths without a prefix are in the repo `luna-bank-framework`; bank paths start with `~/bank/`; work docs are in `~/bank/work/luna-bank-framework/docs/`.
- **Line citations.** Every `path:line` was opened on `main` at `004d11f5` on 2026-11-14, by a sonnet agent whose report the author read.
- **Recount.** "Recount A4" means section A4 of `2026-11-14-system-proposal-v3/2026-11-14-system-proposal-v3-recount.out.txt`, produced by the script of the same name; "covered recount" is `system-audit-and-proposal/2026-11-14-system-proposal-v3-covered-recount.py` and its output.
  Both scripts read the data at run time and hold no figure as a literal.
- **Short names.** "Audit" is `system-audit-and-proposal/2026-11-14-system-audit-audit.md`; "Comparison" is `system-audit-and-proposal/2026-11-14-orchestrate-vs-pstack-report.md`; "spec check" and "recheck" are `2026-11-14-orchestrate-vs-pstack-prep/2026-11-14-system-proposal-spec-check-report.md` and `2026-11-14-orchestrate-vs-pstack-prep/2026-11-14-system-proposal-v3-recheck-report.md`; an area report is named by its area.
- **Carried figures.** A figure cited to the Audit, the Comparison or an area report was not run again for this version.
- **Window.** Audit figures cover Claude Code sessions from 2026-10-14 to 2026-11-13; opencode and pi sessions are in no figure.
- **Dollars.** Every dollar figure is a recorded cost and a lower bound: a role call that times out records no cost, and two models carry a price of 0.
- **Live counts.** Guard signal files and curate run folders were still being written while they were counted; those figures are a snapshot of the evening of 2026-11-14.
- **Success line.** Each change names a line of `docs/goals.md` as `part: Line (value)`.
- **Proposed bar.** The project standard has the owner set a bar before the data is read.
  Every value here was derived after reading the data, so it is a proposal and gives no verdict until the owner sets it.
- **Effort.** S is one PR, M is several PRs, L is a redesign with a trial; these are the author's estimates.
- **Instrument.** A change marked instrument moves no success line by itself; it produces the number another decision needs.

## 1. Summary

### What the data says, by value

- **Quality.**
  A loaded rule does not make a behaviour hold: of 12 rules seen to recur, 7 recurred in a main session that had received the rule (recount A10).
  Curate is not reliable yet: 11 of 14 lines in its run ledger are failures (recount A4).
  In this project's knowledge scope, 99 of 138 notes carry `invalid_at:` (recount A6, A12).
- **Cost.**
  Estimated spend was 3,787.6 dollars over the 28 days from 2026-10-17 to 2026-11-13, against 389 merged PRs: 9.74 dollars per merged PR (recount A13).
  Sessions that invoked orchestrate hold 50.6 percent of estimated dollars, other interactive sessions 40.3 percent, and subagents 55.2 percent across all classes (cost report).
  Curate runs cost little, 38.26 dollars over 37 costed runs, and 25.59 of it went to runs that failed (recount A18).
- **Automation.**
  Orchestrate runs stopped at a designed gate 3.49 times per active hour (Comparison section 1).
  Of the 24 gates one rater labelled, 4 come from a step of the orchestrate text; 17 come from a bank rule the owner wrote or from an approval the owner keeps (recount A9).

Two readings follow, and most changes below apply one of them.
1. **Text does not enforce.** Rules grew from 4 to 38 while interrupts per session stayed between 0.41 and 0.60 (bank-effect section 6), and loaded rules recurred.
2. **Most records exist; the counts over them do not.** The run ledger, the guard signal files, the draft files and the transcripts already hold most of what the changes below need, and three of them are deleted after 30 days.

### The 23 changes

Each row is one decision.
"Accept" means the change becomes a backlog item or joins the item named in its section; "reject" closes it.

| ID | Change | Success line | Effort | Recommendation |
|---|---|---|---|---|
| F1 | Keep transcripts past 30 days | all parts (instrument) | S | accept now |
| B1 | Set the session-start ceiling from the measured whole load | bank-memory: Lean context | S | accept |
| B3 | First guard from a recurring rule; owner decision per judgement rule | bank-memory: Followed | M | accept as a trial |
| B4 | Content upkeep: archive-aware check, four conflicts, notes in the sweep | bank-memory: Not misled | S | accept |
| C6 | Guard effect counted from the existing records | bank-memory: Followed (instrument) | S | accept |
| C7 | Eval results kept, with one dated live baseline | bank-memory: Followed (instrument) | S | accept |
| K1 | Curate health defined on the ledger; live smoke by default | curate: Reliable | S | accept |
| K7 | A note that fails verify twice is dropped, not the run | curate: Reliable | M | accept |
| K2 | Curate spend and cost per kept item reported | curate: Cost per kept item | S | accept |
| K3 | Re-grade drafter verdicts against the audits of 2026-11-02 | curate: Good drafts | M | accept |
| K4 | Guard-proposal branch in the drafter | curate: Good drafts | S | defer until B3 reports |
| K5 | Keep one batch per review cycle; record review latency | curate: Captured | S | accept |
| K6 | Outcome counts on the curate run ledger | curate (instrument) | S | accept |
| B5 | Admission of notes that restate the repo, by the existing item | curate: Survives | S | accept |
| O1 | List of the owner's decisions; the hold rule inside a run | orchestrate: Autonomy | M | accept the list; two owner questions |
| O2 | One record per run, from markers | orchestrate (instrument) | M | accept |
| O3 | Per-gate counts from the run record | orchestrate: Autonomy (instrument) | S | defer until O2 has four weeks |
| O4 | Attended answer path; coordinator trial | orchestrate: Flexibility | S | accept the path; owner question on the trial |
| O5 | Model and effort required at every spawn | orchestrate: Lower cost at kept quality | M | accept |
| O6 | Label the cause of the next 20 corrections | orchestrate: High quality | S | accept |
| O7 | Cost per deliverable; hold the cheaper mix after a quality check | orchestrate: Lower cost at kept quality | S | accept; one owner question |
| C2 | Measure and check named in every behaviour-changing PR | orchestrate: Verified | S | accept |
| O8 | Size ceiling on the text orchestrate loads | orchestrate: Lean process | S | accept |

Section 6 lists the questions the owner needs to answer and an order of work.

## 2. Frame

- **Three parts.** bank-memory (bank, guards, backlog, adapters), curate and orchestrate, as in `docs/goals.md` and `docs/project-index.md`.
- **No Control part.** The audit topic belongs to backlog item `standing-audit-practice` (decision record `docs/proposals/2026-11-14-audit-topic-owner-proposal.md`).
  Changes C1, C3, C4 and C5 of version two moved there; its draft is `docs/spec/audit/README.md` in the repo, status "draft for owner review".
- **Instruments keep their IDs.** C2, C6, C7, O2 and K6 stay here, each in its part, and that draft cites them by these IDs.
- **Specs describe, they do not bind.** A spec entry binds this proposal only where it is marked "settled by the owner on 2026-11-14".
- **Where a baseline lives.** The Measure, Baseline and Bar cells of `docs/project-index.md`; all three Bar cells read `missing` today.

### One change for every part

**F1. Keep transcripts past 30 days.**
- **Serves:** every measure in this doc that reads a transcript (instrument).
- **Today:** Claude Code deletes transcripts, subagent transcripts and spilled tool results older than `cleanupPeriodDays`; the default is 30 days, the minimum is 1, and `0` fails validation (`https://code.claude.com/docs/en/claude-directory.md`, "Cleaned up automatically").
  The key is not set in `~/.claude/settings.json`.
- **Change:** set `cleanupPeriodDays` in `~/.claude/settings.json` to a value the owner picks.
- **Evidence:** the oldest main transcript at the spec check was dated 2026-10-16, 29 days old; the audit's window starts on 2026-10-14, so its evidence base loses one day per day.
- **Cost and risk:** disk space, not measured; transcripts hold whatever a tool read, in plain text, for longer.
- **Recommendation:** accept now; it is one setting and every other measurement waits on it.

## 3. bank-memory

### State today

- **Size of the bank:** 39 rules, 43 learned skills and 414 notes, 112 of them invalidated (recount A6).
- **Session-start load, this project:** 38,450 characters: global rules 10,889, protocol 7,997, glossary 5,653, works 4,301, global skill descriptions 4,135, project skills 3,850, project rules 1,183, index 442 collapsed (recount A8).
- **Warnings today:** `bank check` reports 0 errors and 10 warnings: global rules 10,889 against 10,000, rules plus index plus skills 20,499 against 20,000, skill descriptions 10,726 against a budget of 8,000, both indexes collapsed, and 4 missing `source:` paths (recount A8).
- **Followed:** of 17 rules that could be checked, 12 recurred, 7 of them in a main session that had received the rule (bank-effect section 2, hand-graded; recount A10).
- **One exact count:** after the shell rule existed, 646 of 2,045 `echo =` calls were unquoted: 154 of 683 in main sessions and 492 of 1,362 in subagents, 2026-10-22 to 2026-11-13 (spec check, from `behav_echo.jsonl`).
- **Guards:** 2,145 fires in 455 signal files from 2026-11-05 to 2026-11-14; 9 fires carry a `result`, all of them `pull-main` fix fires (recount A20, A22; covered recount).
- **Truth of notes:** of 25 notes that could be checked, 17 hold and 8 are stale; 26 of 50 sampled notes pass the bank's own knowledge test (bank-quality, sampled).
- **Pull use:** 12.8 percent of 1,247 active main sessions read a note, invoked a learned skill or ran a search; 63 of 111 notes with 14 or more days of exposure were never read (bank-usage section 3).

### Changes

**B1. Set the session-start ceiling from the measured whole load.**
- **Serves:** bank-memory: Lean context (cost).
- **Today:** the owner settled that the ceiling counts the whole load, stays a warning, and gets its threshold from a new measure (`docs/spec/memory/README.md:412`, Undecided 2).
  `check` computes the whole load as `session` and warns on a smaller sum (`bin/feature/check.mjs:221-222`); the fix is item K1 of that spec, owned by backlog item `fix-bank-memory-spec-gaps`.
- **Change:** B1 supplies the measure and a threshold value for the owner; it adds no mechanism.
  The freeze at `curate apply` and the switch-off test of version two are withdrawn.
- **Evidence:** the whole load is 38,450 characters for this project today, and 29,035 for a project with no rules of its own (recheck).
  The audit's median of 28,791 is not a baseline for the ceiling: its 949 sessions include 191 scratch and eval sessions under `/tmp` and count a missing part as 0 (`e_inject.py`, read by the agent).
  The switch-off test cannot reach the three largest parts: global rules, protocol and glossary hold 24,539 of the 38,450 characters, and the context switch takes `rules`, `index`, `skills` and `works` only (`bin/entity/context-switch.mjs:7`).

| Option | What it does | Gain | Cost or risk |
|---|---|---|---|
| B1-a. Threshold 40,000 | Warns on growth from today | Holds today's size | No reduction |
| B1-b. Threshold 37,500 | Old line scaled to the whole load | Warns today | Forces a cut now |
| B1-c. Report only | Prints sizes, no threshold | No bar to argue | Line has no ceiling |

- **Recommended:** B1-a, with the two part warnings that already fire kept as they are.
- **Check:** `bank check` prints the whole load per part and per project, and warns above the threshold.
- **Cost and risk:** S; the dollar effect is small, because re-read context is billed as cache reads.

**B3. Make one recurring rule a guard, and put each judgement rule to the owner.**
- **Serves:** bank-memory: Followed (quality, automation) and No repeated mistakes (quality).
- **Today:** the owner settled that the `clean-rules` skill owns a "turn a rule into a check" finding (`docs/spec/memory/README.md:405`, item S1, not built: the sweep tags duplicate, conflict, compress and placement, `agent-skills/user-invoked/clean-rules/SKILL.md:7-8`).
  A guard needs a witness: a user order, or a quoted `Lessons:` or `Failures:` line.
- **Change, part 1:** a trial guard for one behaviour of the shell rule, the unquoted word starting with `=` after `echo`: a before-tool guard on Bash that blocks and names the fix.
  The rule's `source:` is a log reference, so the trial needs the owner's order as its witness.
- **Change, part 2:** each judgement rule that recurred goes to the owner once, with three choices: rewrite it, tie it to a moment as a skill, or accept that it recurs.
  The ten are `hold-until-go-ahead`, `confirm-project-mismatch`, `anchor-refinements-to-the-goal`, `definitions-state-positive-properties`, `triage-buckets-say-no-decision`, `audit-findings-read-the-site`, `agent-reported-metrics`, `compare-systems-objectively`, `cite-dont-restate` and `probe-cli-behaviour-before-stating`.
- **Change, part 3:** count recurrence from a record that already exists.
  When curate's drafter skips a lesson as `covered`, a session produced a lesson that a rule or skill already states.
  Today 11 existing rules and skills have such a skip from a log dated after the file was created, 3 of them twice; 6 of the 11 are among the 12 the audit found by hand (covered recount).
- **Evidence:** 7 of 12 recurrences with the rule received; 22.5 percent of main-session `echo =` calls unquoted with the rule loaded.
  A warning alone did not hold a limit: 68 of 117 agents warned by `tool-cap-warn` were later blocked by `tool-cap-block` (recount A23); this does not show why.
- **Baseline:** 646 of 2,045, by the audit's script `t1_echo_precision.py`; the same script measures the trial.
- **Proposed bar:** the unquoted share in main sessions below 5 percent, and fewer than 1 false block per 100 fires.
- **Honest limit:** an unquoted call already fails by itself in zsh (`zsh -c 'echo ==='` prints `== not found` and exits 1), so each miss costs one failed call.
  The trial is worth its cost as the first measured comparison of a rule against a guard, not for the calls it saves.
  The covered count rests on the drafter's judgement, and 107 of its 120 target paths no longer exist under that name.
- **Cost and risk:** M; a wrong match blocks a correct command, which the false-block count shows.
- **Recommendation:** accept as a trial; it needs C6.

**B4. Content upkeep: an archive-aware check, the four conflicts, and notes in the sweep.**
- **Serves:** bank-memory: Not misled (quality).
- **Today:** `staleRefs` warns on a missing `source:` path, on a `path:line` reference in a note body, and on an unknown commit (`bin/feature/check.mjs:281`).
  The `clean-rules` sweep covers rules and learned skills, not notes (`clean-rules/SKILL.md:3,7`).
- **Change, part 1:** `staleRefs` looks for a log in `log/archive/` before warning; all 4 missing-path warnings today point at logs curate moved there (recount A8; spec check).
- **Change, part 2:** the 4 direct conflicts go to the owner once (bank-quality `REPORT.md:192-203`):
  1. `settle-decision` writes proposals to the repo with no scope gate; a project rule and the protocol send them to the bank.
  2. `present-decisions` says no reviewers on a yes or no question; `technical-questions-to-critics` says two agents on any technical question.
  3. `editing-agent-files` says never name a concrete model in a document; `present-decisions` names sonnet and opus.
  4. `backlog-item-handling` says create the item under a folder; the protocol says only through backlog commands.
- **Change, part 3:** the `clean-rules` sweep tags duplicates and conflicts among notes too.
- **Evidence:** 8 stale of 25 checkable notes; 4 conflicts and 24 overlaps, 10 of the overlaps with one side in the repo (bank-quality).
- **Baseline:** the counts above; no instrument records a wrong result traced to a bank item, so the line itself has no number.
- **Check:** `bank check` shows no missing-path warning for an archived log, and each conflict has a decision.
- **Cost and risk:** S.
- **Recommendation:** accept; the sampled truth pass of version two is a cadence and belongs to `standing-audit-practice`.

**C6. Count the effect of a guard from the records that exist.**
- **Serves:** bank-memory: Followed (instrument; it feeds the guards input of the audit framework).
- **Today:** the signal field `result` exists with the values `changed`, `unchanged` and `failed` (`bin/entity/guard-signal.mjs:12,23`), and `guard list` already tallies it (`bin/entity/guard-view.mjs`, `tally`).
  The fire record does not set it (`bin/feature/guard-dispatch.mjs:78`): the dispatcher is one process per event and writes the fire after its reply, so it cannot know the outcome.
  The owner settled that signal files older than 30 days are deleted (`docs/spec/memory/guards.md:269,275`, not built).
- **Change:** a weekly count, per guard, of fires and of repeat fires by the same agent in the same session, read from the signal files; no code on the hook path.
  A repeat fire of a blocking guard is the behaviour happening again after the block.

| Option | What it does | Gain | Cost or risk |
|---|---|---|---|
| C6-a. Count repeats offline | Script over signal files | No hook code, works today | Blind for cadence guards |
| C6-b. Later event writes `result` | After-tool hook re-checks | Field filled per fire | Hook code on three CLIs |
| C6-c. Outcome check per guard | Second check in `GUARD.md` | Exact per behaviour | Each guard needs one |

- **Recommended:** C6-a; C6-b only if a guard needs a per-fire outcome the repeat count cannot give.
- **Evidence:** the records carry it already: `tool-cap-block` fired 84 times on 70 agents, so 14 fires hit an agent that was already blocked (derived from recount A22 and A23).
  C6-b has limits per CLI: all three have an after-tool event, opencode and pi send it for successful calls only, and the fire record carries no call id to match on (`adapters/opencode/bank.js:159-167`, `adapters/pi/bank.ts:260-268`).
- **Baseline:** fires by guard: `tool-call-inject` 1,324, `auto-mode-override` 511, `tool-cap-warn` 117, `pull-main` 105, `tool-cap-block` 84, `no-nested-subagent` 4.
  The audit's "0 of 1,901" is withdrawn: 1,901 appears in no audit script, and 9 fires do carry a result.
- **Check:** each guard has a fire count and a repeat rate per week, written before the 30-day deletion.
- **Cost and risk:** S; an inject guard that fires on a cadence gets a count and no effect figure.
- **Recommendation:** accept.

**C7. Keep eval results, with one dated live baseline.**
- **Serves:** bank-memory: Followed (instrument; it feeds the eval baseline cell of the project index).
- **Today:** the baseline is a line in `eval/README.md`: 77 of 81 on 2026-10-24, then 79 of 81; the newest file in `eval/results/` is from 2026-10-17, and the folder is ignored by git (spec check).
  Running only the touched cases exists: `--only <ids>` and the learned skill `eval-run-only-touched-cases`.
- **Change:** eval results are appended to a history kept outside the ignored folder, each with its date and commit, and one full live run sets a new baseline.
- **Evidence:** 307 PRs merged after 2026-10-24 (recount A11).
- **Check:** the project index cell points at a dated result file for the current baseline.
- **Cost and risk:** S for the history; the cost of a full live run was not measured, so the first run sets it.
- **Recommendation:** accept; where the history lives is decision 5 of the audit framework draft, and the weekly cadence is its policy.

## 4. curate

### State today

- **Run outcomes:** the run ledger holds 14 lines for 13 runs: 11 failed and 3 ready; failure classes are 7 timeout, 3 content and 1 infra (recount A4).
- **The last five run ends, all on 2026-11-14:** ready, ready, failed, failed, ready.
- **The two failures:** both failed at verify on one note whose `source:` was a work doc path, each after one retry; 11 drafts never reached review (recount A5).
  The second run started 1 hour 50 minutes after the main checkout held PR 443 (reflog, read by the agent; the hook's environment was not checked).
- **The run that passed:** run `20261114-211121` covered the same 4 logs and wrote the same note with a `source:` of the form `cmd python3 -I work/...` (recount A16); PR 448 had added that form to `protocol/knowledge.md:9` at 20:55 UTC.
- **Cost:** 37 run folders carry a cost, 38.26 dollars in total; the 23 failed ones hold 25.59 (recount A18).
- **Yield, recent:** the five runs with both a cost and an apply file applied 57 items for 7.18 dollars: 38 notes, 12 skill edits, 5 new skills and 2 rules; 7 drafts were declined (recount A3).
- **Yield, audit window:** 39 percent of 181 decided rule drafts were accepted, and 55 percent of 31 skill drafts (bank-effect section 4).
- **Skips:** 509 drafter skips in 72 run folders: `not-rule` 232, `covered` 140, `no-evidence` 131, `user-ordered` 6 (recount A1).
- **Queue:** 14 session logs wait across all projects, 9 of them in this one and all dated 2026-11-14; 99 stubs wait too (recount A15).
- **Survival:** 99 of 138 notes in this project's scope and 13 of 207 global notes are invalidated; 104 of the 112 were invalidated on three days, 2026-10-27, 10-28 and 10-30 (recount A12).
  The count does not separate notes curate wrote from notes written by hand.
- **Cost of repair:** two sessions that worked on the curate fix item cost 199.80 dollars, counting each whole session (Comparison section 5).

### Changes

**K1. Define a healthy pipeline on the ledger, and run a live smoke by default.**
- **Serves:** curate: Reliable (quality).
- **Today:** `curate runs` prints the last 10 ledger lines (`bin/feature/curate/index.mjs:59`).
  The learned skill `live-smoke-before-merge` asks for a live smoke; backlog item `live-curate-smoke-after-fixes` owns one live run to review.
- **Change, part 1:** "healthy" means the last 5 distinct runs in the ledger ended `ready`; `curate runs` prints that state.
  Reviews happen between them, since background curate refuses to start while a ready run is unreviewed (`bin/feature/curate/bg.mjs:49`).
- **Change, part 2:** a PR that touches `bin/feature/curate/` or the curate agent prompts runs one live curate run before its merge is requested, and names the run in its body.
- **Evidence:** the `repair` command was unreachable from PR 395 to PR 426 while unit tests passed (Audit section 3).
  PRs 433 to 436 merged with bodies that state no live smoke ran (spec check), and the next two runs failed at verify.
  A live run on 2026-11-14 cost 0.95 to 1.68 dollars and took 5 to 8 minutes (recount A4, A5).
- **Why no block at merge:** the owner approves each merge and the PR body already states whether a smoke ran, so the gap was visible at approval.
  A guard would also need a network read of the PR inside a 3-second check (`bin/feature/guard-dispatch.mjs:75,94`).
- **Baseline:** 3 ready of 14 ledger lines; not healthy by the definition above.
- **Proposed bar:** 5 ready run ends in a row.
- **Cost and risk:** S; one live run per curate PR, about 1 to 2 dollars.
- **Recommendation:** accept; part 2 joins `live-curate-smoke-after-fixes`.

**K7. A note that fails verify twice is dropped from the run, not the run.**
- **Serves:** curate: Reliable (quality) and Cost per kept item (cost).
- **Today:** errors left after the second verify fail the whole run (`bin/feature/curate/driver.mjs:177-199`; `docs/spec/memory/curator.md:296`).
  The source logs stay in `log/` (`curator.md:394`), so the next run takes the same batch.
- **Change:** a note that still fails after the retry is dropped with its error in the run summary, and the rest of the run reaches `ready`.
  Two smaller fixes go with it: the verify message calls every `work/` path "a log path" (`bin/feature/curate/verify.mjs:186-187`), and the writer prompt does not name the `cmd` form (`agent-skills/user-invoked/curate/agents/curate-writer.md:37`).
- **Evidence:** two runs on the same four logs failed on the same note and cost 2.40 dollars; their 11 drafts reached no review until a third run.
  The ledger holds 3 content failures; the largest cost 5.94 dollars.

| Option | What it does | Gain | Cost or risk |
|---|---|---|---|
| K7-a. Fail the run | Today's behaviour | A defect is loud | One note costs a run |
| K7-b. Drop the note | Run reaches review | Other drafts survive | A defect can hide |
| K7-c. Fix messages only | Clearer error, same stop | Smallest change | Same cost per failure |

- **Recommended:** K7-b, with the drop shown in the review summary so it cannot hide.
- **Owner question:** verify rejects a `source:` under `work/` and accepts `cmd python3 -I work/...`, which depends on the same work doc.
  Is a bank work doc a source a note may rest on?
- **Cost and risk:** M; a dropped note's log stays waiting, so the same claim can return in each run until a skip is recorded.
- **Recommendation:** accept.

**K2. Report curate spend and cost per kept item.**
- **Serves:** curate: Cost per kept item (cost).
- **Today:** the run ledger records a cost per run end and is never pruned (`bin/entity/run-state.mjs:127-132`); a limit of 5 dollars per role call exists (`bin/feature/curate/runner.mjs:15-17`).
  The owner removed the daily spend cap on 2026-11-13, so this change has a report and an alert line, and no stop.
- **Change:** `curate runs` prints, per week, spend, runs by state and dollars per applied item; session start says so when a week passes the alert line.
- **Evidence:** 25.59 of 38.26 dollars went to failed runs.
  First reading of the line: 0.13 dollars per applied item inside the five runs that reached apply (7.18 for 57).
  Charging all 37 costed runs to those 57 items gives 0.67, which leaves out the notes of 8 committed runs with no apply file.
- **Baseline:** the two figures above; both are floors, since 6 of 14 ledger lines record a cost of 0.
- **Proposed bar:** an alert line of 50 dollars a week, the value version two proposed.
- **Cost and risk:** S; depends on K6 for the applied counts.
- **Recommendation:** accept.

**K3. Re-grade the drafter's verdicts against the audits of 2026-11-02.**
- **Serves:** curate: Good drafts (automation) and Captured (automation).
- **Today:** three audits of 2026-11-02 graded skips row by row: 12 of 34 `not-rule` skips and 8 of 38 `no-evidence` skips were graded wrongly rejected, and one report gives 19 of 69 skip groups.
  Agents made them, no person re-checked them, and they predate the drafter fix.
- **Change:** the same rubric on a sample of skips made after the fix (30 `not-rule`, 20 `covered`, and the 24 `no-evidence`), with one person re-checking a subsample.
  By the audit standard's routing this is an eval: no bar exists yet.
- **Evidence:** the skip mix moved after the fix: to 2026-11-02 the skips were 128 `not-rule`, 107 `no-evidence` and 49 `covered`; from 2026-11-03 they were 104, 24 and 91 (recount A1).
  Nobody has graded the new mix.
- **Baseline:** 19 of 69 skip groups wrongly rejected, before the fix.
- **Check:** the owner has a wrong-rejection share for skips made after the fix, beside the earlier one.
- **Cost and risk:** M; the graders are agents again, which is why a person re-checks a subsample.
- **Recommendation:** accept.

**K4. Add a guard-proposal branch to the drafter.**
- **Serves:** curate: Good drafts (automation); bank-memory: Followed.
- **Today:** the drafter already routes by kind: a rule when the four conditions hold, a learned skill, an edit of the skill that owns the moment, else a skip; facts go to the writer (`curate-drafter.md`, step 3).
- **Change:** one new branch: a lesson whose violation a script can detect becomes a guard proposal in the review report, and the owner decides, as the protocol requires for guards.
- **Evidence:** loaded rules recur (B3); the recent yield already leans away from rules: 17 skill drafts and 2 rule drafts applied in the five recent runs.
- **Baseline:** 19 of 26 decided drafts accepted in those five runs, against 39 percent of 181 rule drafts in the audit window; the two populations differ.
- **Cost and risk:** S; one more branch in a prompt whose verdicts K3 has not graded yet.
- **Recommendation:** defer until the B3 trial shows whether a guard holds a behaviour.

**K5. Keep one batch per review cycle, and record review latency.**
- **Serves:** curate: Captured (automation).
- **Today:** the owner settled one batch per review cycle (`docs/spec/memory/curator.md:455`, Q2); `curate commit` stops on an undecided draft (`bin/feature/curate/commit.mjs:78`).
- **Change:** no change to the queue.
  The run ledger gains the time a run became `ready` and the time it was committed, so review latency is a number (K6).
- **Evidence:** version two's case does not hold on a recount.
  The queue behind review is 14 session logs, not 111 files.
  Of 82 undecided drafts, 76 sit in runs that never reached review: 39 in failed runs, 21 in two committed runs of 2026-10-25 with no apply file, 16 in folders with no status file; 6 wait in the one ready run (recount A2).
  Of the 65 from before 2026-11-14, 39 had their source log taken again by a later run that reached apply or commit, 2 did not, and 24 are in an old format with no source reference (recount A21).
- **Baseline:** none for latency; it is not recorded.
- **Not checked:** what happens to the 99 waiting stubs since PR 447 stopped curate reading stub signals.
- **Cost and risk:** S.
- **Recommendation:** accept; reopen the queue design only if latency passes a bar the owner sets.

**K6. Put outcome counts on the curate run ledger.**
- **Serves:** curate: Good drafts, Cost per kept item (instrument; it feeds the curate telemetry of the audit framework).
- **Today:** the ledger holds state, step, class, cost and duration per run end, and no applied or declined counts.
  Failed and reviewed run folders are pruned after 30 days (`bin/entity/run-state.mjs:11,113-123`), and the apply and draft files go with them.
- **Change:** at commit, the ledger line gains applied and declined counts by kind, skips by reason, `covered` skips by target, and the ready and commit times.
- **Evidence:** every yield figure in this section needed a script over run folders that will be pruned; the first of them date from 2026-10-25.
- **Withdrawn from version two:** making the decline ledger equal to the run files.
  A ledger decision needs a non-empty reason (`bin/entity/ledger.mjs:40`) and the 92 declines in the old format have none (spec check).
  One new-format decline is missing from the ledger; backlog item `curate-ledger-concurrent-writers` may explain it, which was not checked.
- **Check:** `curate runs` prints acceptance per week with no scan of run folders.
- **Cost and risk:** S.
- **Recommendation:** accept; the audit framework draft asks for the same counts as a log `Facts:` line per run, and one place should own them.

**B5. Decide admission of notes that restate the repo by the existing item.**
- **Serves:** curate: Survives (quality).
- **Today:** the writer skips a claim as `in-repo` when a grep hit states the fact (`curate-writer.md:30`), and gets at most 5 grep hits per claim (`bin/feature/curate/repo-grep.mjs:121-147,191-210`).
  Backlog item `writer-in-repo-evidence` already owns the next step: rerun the note-quality audit after 5 applied runs, then choose bank search per claim, ranked grep hits, or neither.
- **Change:** no new check.
  Version two's verify check is withdrawn: it rejected a repo path in `source:`, which `protocol/knowledge.md:17` asks the writer to prefer.
  B5 gives that item its comparison point, and sends the seven learned skills whose body adds nothing to their description (64 to 543 characters) to the `clean-rules` sweep.
- **Evidence:** 11 of 16 sampled framework notes fail the knowledge test because they record the framework's own code or history, and 7 of the 8 stale notes fail it (bank-quality).
  The pass rate was already rising: October 4 pass and 7 fail, November 22 pass and 9 fail (recount source `notes_graded.tsv`, recheck).
- **Baseline:** 26 of 50 sampled notes pass; in this project's scope 99 of 138 notes are invalidated.
- **Cost and risk:** S.
- **Recommendation:** accept.

## 5. orchestrate

### State today

- **Designed gates:** 23 in 396 active minutes over 13 runs, 3.49 per active hour, against 1.08 in the pstack sessions compared (Comparison section 1).
- **Where they come from:** of the 24 rows one rater labelled a designed gate, 8 cite the bank rule `hold-until-go-ahead`, 6 are merge or push approvals, 3 are closing PRs, 4 cite a step of the orchestrate text, 2 are decisions the owner reserved in the invocation, and 1 is a skill's own confirmation (recount A9; the class is an agent's reading of the rater's notes).
- **Unwanted interventions:** 8 of 103 human-side events in the 13 runs, and 5 corrections, 0.76 per active hour (Comparison section 3).
- **Stops in the text:** 10 attended waits in `orchestrate/SKILL.md` (lines 55 to 59, 66, 99, 113, 118, 120, 129, 157, 161) and 3 in `references/planning.md` (8, 9, 17); the table at `references/auto.md:24-37` lists 14 attended stop points with what auto mode does in their place.
- **Auto mode:** it starts only from the typed `/orchestrate auto` (`SKILL.md:15`, owner order of 2026-11-12), and still asks for a merge and for an irreversible or outward action (`references/auto.md:48-49`).
- **Enforcement:** orchestrate behaviour is prompt text; no event that code can see marks a gate.
- **Cost by week:** dollars per merged PR were 10.12, 8.50, 9.19, 12.32 and 7.64 for the weeks from 2026-10-17 to 2026-11-13 (recount A13).
  The cost covers every project and session class and the PRs are this repo's, so the ratio is a proxy.
- **Text size:** `orchestrate/SKILL.md` is 14,009 bytes; `references/auto.md` adds 5,936 in auto mode and `references/planning.md` 3,689 for a level-1 plan; the pstack skill compared is 29,027 (recount A17).
  `SKILL.md` grew from 25 lines on 2026-10-18 to 170 on 2026-11-13 (orchestration report).
- **Work outside:** 74 PR-creating segments with 3 or more Agent calls never used orchestrate (orchestration report).

### Changes

**O1. Write the list of decisions that belong to the owner, then count against it.**
- **Serves:** orchestrate: Autonomy (automation).
- **Today:** the goal counts the owner stepping in outside the decisions the process assigns to them, and no list of those decisions exists.
  Auto mode has a fixed table by class (`references/auto.md:24-37`); the coordinator skill has three authority levels per task.
- **Change, part 1:** one table, kept with the orchestrate spec, of the decisions the process assigns to the owner; the owner marks each row keep, delegate, or delegate in auto mode only.

| Decision | Text that imposes it | Gates in the 24 |
|---|---|---|
| Merge, push and open a PR | rule `get-merge-approval`; `SKILL.md:161`; `auto.md:48` | 6 |
| Irreversible or outward action | `auto.md:49`; not stated in the attended text | 3 |
| Check, compare or decide; goal of an open request | rule `hold-until-go-ahead` | 8 |
| Choice between options | `SKILL.md:56,99,129`; `planning.md:8,17` | 1 |
| A request the entry gate refuses | `SKILL.md:28` | 2 |
| Split approval before launch | `SKILL.md:118`; `planning.md:9` | 1 |
| Decisions reserved in the invocation | the owner's own words | 2 |
| A skill's own confirmation | skill `smoke-skill-edit-headless` | 1 |
| Which item, resume state, review round limit | `SKILL.md:66,113,157` | 0 |

- **Change, part 2:** the measure for the Autonomy line becomes interventions outside the marked list, per run.
- **Evidence:** 17 of the 24 gates come from two rules the owner wrote and from approvals the owner keeps, so removing steps from the orchestrate text can move at most 4.
  The 8 `hold-until-go-ahead` gates read, by their notes, as 4 design or option choices, 2 approvals of an edit plan after a check the owner raised, 1 goal confirmation and 1 ambiguity (the author's reading of recount A9).
- **Owner question 1:** inside a run the owner started with `/orchestrate`, which classes do `hold-until-go-ahead` and `get-merge-approval` still cover?
- **Owner question 2:** does the owner reopen the order of 2026-11-12, that auto mode starts only from the typed command, so that a plain sentence can widen authority mid-run?
  In pstack session `e15130e0` the owner widened authority three times and the session then ran 475 active minutes with one designed gate (Comparison section 3).
- **Baseline:** 8 unwanted interventions in 13 runs; 3.49 designed gates per active hour.
- **Proposed bar:** fewer than 2 designed gates per active hour, the value version two proposed, over at least 20 runs.
- **Honest limit:** the list is text, and nothing enforces orchestrate text in code (`docs/spec/orchestrate/README.md:10`); one rater labelled the gates.
- **Cost and risk:** M; a row marked delegate removes a check the owner had.
- **Recommendation:** accept part 1 and part 2; the two questions come first.

**O2. Write one record per run, from markers.**
- **Serves:** orchestrate: Autonomy, Time, Lower cost at kept quality (instrument; it feeds the orchestrate telemetry of the audit framework).
- **Today:** partial records exist: plan ledger lines per task, the session stub, guard signals, and the `echo auto-mode-on` and `echo auto-mode-off` markers.
  An attended run has no end marker, and a gate leaves no trace that code can see.
- **Change:** the orchestrate text gains one `echo` marker per stop and one at the end of an attended run, the pattern auto mode uses.
  A script builds one line per run from the markers, the transcript and the 9router cost: mode, start and end, gates by name, human turns, PR numbers, cost by requested and served model.
- **Evidence:** every orchestrate figure in this doc came from hand labels over transcripts, by one rater.
- **Check:** the gate count per run comes from the record with no hand labelling.
- **Cost and risk:** M; the markers add text against the Lean process line (O8), and a marker the agent skips is a gate not counted.
  The record must be built before the transcript is deleted (F1).
- **Recommendation:** accept.

**O3. Count each gate from the run record.**
- **Serves:** orchestrate: Autonomy (instrument).
- **Today:** only the total of designed gates is known.
- **Change:** per gate, how often it fired and how often the owner's answer changed what happened next; a gate approved unchanged 10 times in a row becomes a candidate to delegate in O1's list.
- **Evidence:** 4 of 24 gates come from the orchestrate text, so the yield is small until O1's list exists.
- **Cost and risk:** S; needs O2.
- **Recommendation:** defer until O2 holds four weeks of records.

**O4. Give attended mode an answer path, and decide the coordinator trial.**
- **Serves:** orchestrate: Flexibility (automation).
- **Today:** auto mode's Idea phase ends an answer-only request with a report (`references/auto.md`, Idea phase step 2); attended mode refuses questions and research at its gate (`SKILL.md:28`).
  The gap is item O6 of the orchestrate spec (`docs/spec/orchestrate/README.md:336`), owned by backlog item `fix-orchestrate-code-versus-intent`.
- **Change, part 1:** that item's fix is the answer path; O4 adds nothing to it.
- **Change, part 2:** withdrawn: the mid-run change step of version two; its authority half is owner question 2 of O1.
- **Owner question 3:** the coordinator skill returned to main on 2026-11-12 and has 0 invocations in two days; it is 4,855 bytes plus 9,751 in four references (recount A17), and the owner put it out of the project index.
  Does it get a trial with a deadline, or does it wait?
- **Baseline:** 74 delegated PR-creating segments outside orchestrate; 39 of 90 auto runs delegated no file change (Audit section 4).
- **Cost and risk:** S.
- **Recommendation:** accept part 1.

**O5. Require a model and an effort at every spawn.**
- **Serves:** orchestrate: Lower cost at kept quality (cost) and Consistency (quality, automation).
- **Today:** no guard reads `model` or `effort`; the advice lives in the `pick-model` skill.
  A before-tool guard on the `Agent` tool can block on Claude Code, as `no-nested-subagent` does, and a check receives the event with the tool input the adapter sends (`bin/feature/guard-dispatch.mjs:65`).
- **Change:** a guard blocks an `Agent` call that names no model or no effort, in every session, on Claude Code first.
  A call whose agent definition names a model passes: the `reviewer` and `thinker` agent files carry one in frontmatter.
- **Witness:** the owner's order of 2026-11-14, "ko sử dụng fable cho mọi subagent", with every spawn naming sonnet or opus and an effort.
- **Evidence:** 8 of 236 Agent calls in the 16 sessions compared named no model and ran on the session's model; all 8 were outside orchestrate (Comparison).
  Subagents hold 55.2 percent of estimated dollars.
- **Baseline:** 8 of 236 for the model; no count exists for effort.
- **Not solved by this:** a requested model is not the served one: on Claude Code `sonnet` runs on a 9router group whose members include two gemini models (spec check).
  The served model goes into the run record of O2.
- **Limits:** the adapters do not name the spawn tool on opencode and pi, so the guard covers Claude Code only; `orca-dispatch` cannot apply an effort.
- **Cost and risk:** M; a block on a call that should pass stops a run until the agent adds the field.
- **Recommendation:** accept.

**O6. Label the cause of the next 20 corrections.**
- **Serves:** orchestrate: High quality (quality).
- **Today:** the labels do not separate the flow from the agent's judgement.
- **Change:** for the next 20 corrections in orchestrate runs, record one cause: the flow required the wrong step, the agent judged wrongly inside a correct step, the brief lacked something, or the model was too weak.
  By the audit standard's routing this is a diagnosis.
- **Evidence:** the five corrections after settling were an implementer's config change, a claim with no probe, local research where online was asked, repeated research rounds, and planning from a stale state (Comparison section 3); none is plainly a flow error.
- **Baseline:** 5 corrections in 13 runs.
- **Cost and risk:** S.
- **Recommendation:** accept; it should start before O1 changes the flow.

**O7. Measure cost per deliverable, and hold the cheaper mix after a quality check.**
- **Serves:** orchestrate: Lower cost at kept quality (cost).
- **Today:** the goal names cost per deliverable; no figure for it is recorded.
  Backlog item `session-cost-discipline` owns a different measure, avoidable waste as a share of session cost.
- **Change, part 1:** dollars per merged PR by week becomes the recorded proxy for cost per deliverable.
- **Change, part 2:** label 100 human-side events from the week of 2026-11-02 and 100 from the week of 2026-11-09, two raters, and compare corrections per session.
  If corrections did not rise, record that week's model mix as the default per role in `pick-model`.
- **Evidence:** dollars per day fell from 174.3 to 84.0 between those two weeks, and dollars per merged PR from 12.32 to 7.64 (recount A13).
  Dollars per day alone would also fall when less work is done.
- **Owner question 4:** what counts as a deliverable: a merged PR, or an accepted result of any kind?
- **Baseline:** 9.74 dollars per merged PR over 28 days.
- **Proposed bar:** an alert line of 100 dollars a day, the value version two proposed.
- **Honest limit:** the two weeks did different work and the second has five days.
- **Cost and risk:** S.
- **Recommendation:** accept.

**C2. Name the measure and the check in every behaviour-changing PR.**
- **Serves:** orchestrate: Verified (quality, automation) and No bugs from the process (quality).
- **Today:** the project standard already requires a behaviour-changing change to name the measure it should move.
  The PR body skill has an Evidence section and no line for that measure (`agent-skills/orchestration/pr/SKILL.md:189-193`).
  A backlog Todo line can carry a ` when ` trigger that session start prints (`bin/entity/backlog.mjs:134,163`).
- **Change:** the PR body names the success line the change should move, the check that ran (live smoke, eval with a control, or none with a reason), and a re-check as a Todo line with a ` when ` trigger where the effect shows only later.
- **Evidence:** 19 of 33 sampled behaviour-changing PRs had no check beyond the unit suite, a dry eval or review (improvement-basis section 3, one rater).
- **Baseline:** 19 of 33; the classification is hand-made, so a re-measure needs a new sample.
- **Proposed bar:** fewer than 1 in 4 with no check in the next sample.
- **Cost and risk:** S; three lines in the PR skill.
- **Recommendation:** accept; nothing blocks a merge.

**O8. Put a size ceiling on the text orchestrate loads.**
- **Serves:** orchestrate: Lean process (cost).
- **Today:** no ceiling exists; `SKILL.md` grew sevenfold in lines in four weeks.
  The items the owner settled on 2026-11-14 (O10 to O13 of the orchestrate spec) add text, and so do the markers of O2.
- **Change:** `orchestrate/SKILL.md` has a byte ceiling; a PR that adds a line names the line it removes or the recorded incident it prevents.
  Version two's ceiling of 46,885 characters is withdrawn: it summed seven files, four of them separate skills.
- **Baseline:** 14,009 bytes.
- **Proposed bar:** 14,009 bytes plus the settled items, set once they land, and falling after that.
- **Cost and risk:** S; a line removed to make room can be a step that mattered, which O6 would show.
- **Recommendation:** accept.

## 6. Decisions for the owner

### Questions that come first

1. **O1:** inside a run started with `/orchestrate`, which classes do `hold-until-go-ahead` and `get-merge-approval` still cover?
2. **O1:** does the owner reopen the order of 2026-11-12 so that authority can be widened mid-run?
3. **O4:** does the coordinator get a trial while it is out of the project index?
4. **O7:** what counts as a deliverable?
5. **K7:** is a bank work doc a source a note may rest on?
6. **B3:** does the owner order the trial guard, as its witness?
7. **Bars:** does the owner set, change or refuse each proposed bar: 40,000 characters (B1), below 5 percent unquoted (B3), 5 ready runs in a row (K1), 50 dollars a week (K2), fewer than 2 gates per active hour (O1), 100 dollars a day (O7), fewer than 1 in 4 PRs with no check (C2), the `SKILL.md` byte ceiling (O8)?
8. **F1:** which retention value?

One conflict between two owner documents is not asked here: `docs/project-index.md` says the orchestrate bar is missing, and `docs/proposals/2026-11-14-audit-inputs-spec.md:20` states one (avoidable waste below 15 percent).
It is decision 2 of the audit framework draft.

### Order of work

| Step | Purpose | Changes |
|---|---|---|
| 1. Stop losing evidence | Settings and records | F1, K6, C7 |
| 2. Fix what fails today | Reliability | K7, K1, B4 |
| 3. See | Counts and labels | C6, O2, O6, C2, K2, K5, B1 |
| 4. Trials | One behaviour each | B3, O5, O1, O4, O8 |
| 5. After data | Needs steps 3 and 4 | K3, B5, O7, then O3 and K4 |

Changes that share a measure run one after another: O6 before O1, and B3 before K4.

## 7. What changed from version two

| Version two | Version three |
|---|---|
| B2 | dropped: the owner settled the index design, and the test had no decision left to inform |
| C1, C3, C4, C5 | moved to backlog item `standing-audit-practice` |
| B1, B5, K3, K5, O1, C6 | rewritten |
| B3, B4, K4, O2, O4, C2 | narrowed to what does not exist yet |
| K1, K2, K6, O3, O7, C7 | same change, facts corrected |
| O5, O6 | kept |
| F1, K7, O8 | new |

Three larger options of version two are not carried.
- **Load orchestrate's references on demand:** it describes today's state.
- **Pause rule drafting in curate:** the five recent runs applied 2 rule drafts and 17 skill drafts, so little is left to pause.
- **Use pstack by class of work:** still open to the owner; the comparison is two samples of different work, and pstack had more corrections (19 percent of human-side events against 5 percent, Comparison section 1).

### Success lines with no change behind them

- **bank-memory: Used, Faster, Right requirement, Worth its context.** No measure exists for an item helping a task; the retrieval-miss collection of `standing-audit-practice` is the first step.
  For pushed parts no test is possible today, as B1 shows.
- **bank-memory: Every platform.** opencode and pi sessions are in no figure; 18 of the guard signal files counted on 2026-11-14 carry an opencode-style session id (recount A7).
- **curate: Valuable.** Nothing records a note or skill helping a task.
- **orchestrate: Consistency, High confidence, Time.** O5 touches Consistency and O2 would record Time; no change targets them.

## 8. Limits of this proposal

- **One author.** The recommendations are one reading of the evidence; two reviewers checked this version once.
- **Agent-verified citations.** A sonnet agent opened the code lines and ran the recount; the author read its tables and one of its scripts in part.
- **Not settled by that agent:** whether the hook environment pointed background curate at the main checkout; whether pi returns a block to the agent; whether Claude Code sends `agent_id` only for subagents; whether a later run drafted the same lesson, as opposed to reading the same log.
- **Small samples.** The orchestrate figures rest on 13 runs and 7 pstack sessions, labelled by one rater.
- **Hand grades.** The rule recurrences, the note grades and the 19 of 33 PRs are one rater's judgement.
- **Carried figures.** Figures cited to the Audit, the Comparison and the area reports were not run again.
- **One figure withdrawn, not replaced:** the audit's 1,901 block and inject fires.
- **No effect is promised.** Each change states how to tell whether it worked.

## Files

In `~/bank/work/luna-bank-framework/docs/` unless stated.
- **Version two:** `docs/proposals/2026-11-14-system-improvement-v2-proposal.md`.
- **Verified change list:** `2026-11-14-orchestrate-vs-pstack-prep/2026-11-14-system-proposal-spec-check-report.md`, `2026-11-14-orchestrate-vs-pstack-prep/2026-11-14-system-proposal-v3-recheck-report.md`.
- **Recount for this version:** `system-audit-and-proposal/2026-11-14-system-proposal-v3-recount.py` and `.out.txt`; `system-audit-and-proposal/2026-11-14-system-proposal-v3-covered-recount.py` and `.out.txt`.
- **Earlier recounts:** `2026-11-14-orchestrate-vs-pstack-prep/2026-11-14-system-proposal-curate-recount.py`, `-decline-recount.py`, `-deleted-rules-recount.py`, `-cost-weekly.py`, each with its output.
- **Audit and comparison:** `system-audit-and-proposal/2026-11-14-system-audit-audit.md`, the area reports `2026-11-14-system-audit-<area>-report.md`, `system-audit-and-proposal/2026-11-14-orchestrate-vs-pstack-report.md`.
- **Audit topic:** `docs/proposals/2026-11-14-audit-topic-owner-proposal.md`, backlog item `standing-audit-practice`, and `docs/spec/audit/README.md` in the repo.
- **Yardsticks, in the repo:** `docs/goals.md`, `docs/project-index.md`, `docs/spec/memory/`, `docs/spec/orchestrate/README.md`.
