# System improvement proposal: cost and quality under control (2026-11-14)

The owner wants to decide what to change so that the cost and the quality of the framework, and of the work it produces, are under control.
This doc proposes 25 changes in four parts: Bank, Curate, Orchestration and Control.
Each change carries its evidence, a baseline, and one of the owner's five measures: human interventions, corrections, time, bugs the owner has to fix, cost.
The owner can accept or reject each change from this doc alone.
Nothing here is built yet, and no code, rule, skill or guard changes before the owner decides.

## How to read this doc

- **Sources.** The audit doc, seven area reports, three comparisons with a friend's system, the orchestrate versus pstack report, and four evidence sheets. The Files section lists them.
- **Short names.** "Audit" is `system-audit-and-proposal/2026-11-14-system-audit-audit.md`. "Comparison" is `system-audit-and-proposal/2026-11-14-orchestrate-vs-pstack-report.md`. An area report is named by its area, for example "bank-usage".
- **Grades.** Measured means a script over the full population. Sampled means a draw read by one rater unless stated. Inferred means a reading of code or text. "Counted 2026-11-14" means a count taken for this doc on that day.
- **Window.** Audit figures cover Claude Code sessions from 2026-10-14 to 2026-11-13. opencode and pi sessions are in no figure.
- **Weeks** are named by their first day, because the source scripts number weeks differently.
- **Dollars.** Every dollar figure is the 9router cost column, a lower bound.
- **Effort.** S is one PR, M is several PRs, L is a redesign with a trial. These are estimates by the author of this doc.
- **Targets.** Every target is a proposal. The owner can change it when accepting the change.
- **Enablers.** Seven changes build an instrument and move no measure by themselves. The summary table marks them "enabler" and names the measure they make visible.
- **The friend's system** is not the reference. Its ideas are graded by evidence, and its own review shows several of them failing.

## 1. Summary

**The diagnosis in one paragraph.**
The system changes fast and learns into text, and nothing checks whether the outcome moved.
391 PRs merged in 28 active days.
Rules grew from 4 to 38 while interrupts per session stayed between 0.41 and 0.60 (bank-effect section 6).
A rule in context was broken again in 7 of the 12 recurrences that could be checked (Audit section 5).
Two parts passed their own limits with no instrument reporting the loss: the note index and the start text.

**Four design rules follow from that, and every change below applies one of them.**
1. **Measure before and after.** A change names the measure it expects to move, and a history exists to compare against.
2. **Behaviour that must hold goes to code.** A lesson that recurs with its rule loaded becomes a guard, or goes back to the owner.
3. **Every part has a ceiling.** At the ceiling, adding one thing requires removing another.
4. **Authority is set once, by class of work.** The owner does not grant it again in every run.

**Where the money is** (cost report, measured, classifier not sample-validated).

| Class of session | Sessions | Est. dollars | Share |
|---|---|---|---|
| orchestrate | 143 | 1,934.57 | 50.6% |
| interactive-other | 488 | 1,539.20 | 40.3% |
| curate, interactive | 58 | 230.01 | 6.0% |
| smoke and probe, headless | 352 | 69.28 | 1.8% |
| curate, headless | 174 | 49.05 | 1.3% |

Subagents hold 55.2 percent of estimated dollars across all classes.
About 25 percent of 9router cost has no Claude Code transcript behind it and is in none of these rows (Audit section 6).
Cost control is mostly a matter of which models run and how wide the fan-out is, in both of the two large classes.
The Bank's start text is a second-order cost, because re-read context is billed as cache reads, the cheapest class.

**The 25 changes.** Each row is one decision.

| ID | Change | Measure | Baseline | Effort |
|---|---|---|---|---|
| C1 | Weekly scorecard with history | enabler: all five | no history kept | M |
| C2 | Expected effect and check per behaviour PR | bugs | 19 of 33 with no after-check | S |
| C3 | Dated follow-ups raised at session start | time | 3 re-measures open or dropped | S |
| C4 | Finding-to-decision register | time | 9 of 15 reports acted on | S |
| C5 | Audit policy with a coverage table | enabler: bugs, cost | 4 parts skipped | S |
| C6 | Outcome field on guard fires | enabler: corrections | 0 of 1,901 | M |
| C7 | Eval results kept, weekly live subset | enabler: bugs | last full run 2026-10-25 | M |
| O1 | Standing authority by class, widened mid-run | interventions | 3.49 gates per hour | L |
| O2 | One record per run | enabler: all five | no run record | M |
| O3 | Gate ledger and pruning rule | enabler: interventions | per-gate rate unknown | S |
| O4 | Work shapes: mid-run change, investigation, coordinator trial | interventions, time | 74 delegated PR segments outside | L |
| O5 | Model and effort required at spawn, served model recorded | cost | 8 of 236 spawns with no model | M |
| O6 | Label the cause of corrections | corrections | 5 in 13 runs | S |
| O7 | Hold the cheaper model mix, with a quality check | cost | 174.3 then 84.0 dollars per day | S |
| K1 | Live smoke enforced per curate PR, health defined | bugs | 9 failed of 11 runs | S |
| K2 | Curate spend reported weekly, with an alert line | cost | 34.19 dollars over 34 runs | S |
| K3 | One audit of curate's verdicts | corrections | no verdict audit exists | M |
| K4 | Route lessons by kind, fewer rule drafts | corrections | 39% accepted, 41 of 64 deleted | L |
| K5 | Review queue that does not stop the pipeline | interventions | 111 logs waiting | M |
| K6 | Curate history kept, decline ledger reconciled | enabler: time | ledger holds 75 of 124 | S |
| B1 | Start-text budget, and a real-work test per part | cost, corrections | median 28,791 characters | M |
| B2 | Decide the index by a two-arm test | time | 63 of 111 old notes never read | S |
| B3 | Recurring rules: guard, or back to the owner | corrections | 7 of 12 with rule loaded | M |
| B4 | Content upkeep: checks, conflicts, a sampled pass | corrections | 8 stale of 25, 4 conflicts | M |
| B5 | Admission checked in code at write time | corrections | 11 of 16 framework notes fail | S |

Section 7 gives the order of work and the questions the owner needs to answer.

## 2. The whole system

### How the parts connect

Sessions do work and leave logs.
Curate reads the logs and writes Bank content.
The Bank is injected into the next session, and Orchestration runs the work in that session.
Control is meant to watch all three and report to the owner.

Today the loop has no return path with memory.
- **Curate to Bank:** content enters, and 41 of the 64 rule paths curate wrote were deleted later with no reason recorded (bank-effect section 4).
- **Bank to sessions:** content reaches 944 of 949 hooked main sessions, and reach does not make a rule hold (bank-usage section 4, Audit section 5).
- **Orchestration to outcome:** no record exists per run, so each audit rebuilds runs from transcripts (observability section 3, question d).
- **Outcome to the owner:** none of eight operating questions is answered by one command (Audit section 7).

### Order of work

The order follows one dependency: a change cannot be judged without the measurement or the diagnosis it rests on.

| Phase | Purpose | Changes |
|---|---|---|
| 1. See | Baselines, history, diagnosis | C1, C2, O2, O6, C6, K6 |
| 2. Stop known losses | Fixes and checks that need no new baseline | K1, K2, K3, O5, O7, C5, the freeze half of B1 |
| 3. Change behaviour | A queue, judged against phase 1 | O1, O4, K5, B2, B3, B4, B5, C3, C4, C7 |
| 4. Prune | Needs several weeks of phase 1 data | O3, K4, the test half of B1 |

Phases 1 and 2 can start together.
Phase 3 starts when the scorecard has its first two weekly rows.

**Pace of this proposal.**
The diagnosis is that the system changes too fast to measure, and 25 changes at once would repeat that.
Phase 3 is therefore a queue.
Changes that share a measure and a population run one after another, each for at least two scorecard weeks: O1 before O4, and B3 before B4 and B5.
K5, C3, C4 and C7 touch other populations and can run beside them.

### What is left out, and why

- **Replacing orchestrate with pstack.** On the sessions compared, pstack had more corrections (19 percent of human-side events against 5 percent). Its higher cost per active hour follows the models chosen and the fan-out more than the skill, so cost is not a reason for or against it. The comparison is two samples of different work, not a controlled test (Comparison section 1).
- **A chain of checks at the end of every turn.** The friend's system has one, and its own review shows the chain running past the harness time limit and failing open (Audit section 9).
- **New Bank layers.** No evidence shows the layer structure causing a problem. The problems found are upkeep, admission and enforcement.
- **Moving rules from push to pull.** No evidence shows pulled content followed more often than pushed content, or the reverse. B1's test would show whether pushed rules earn their place.
- **Three cost drivers with no change:** cache rebuilds after an idle gap (about 6.5 percent of dollars, an upper bound), sibling subagents reading the same paths (43.7 percent of their reads), and the top 10 percent of sessions holding 74.0 percent of tokens (Audit section 6). No source names a remedy with evidence. The run record of O2 would show whether they concentrate in a class of work.
- **A price table check.** Dollars stay a lower bound. Relative comparisons do not need exact prices.

### Larger options the owner may prefer

Review of this doc raised three options that go further than the changes below.
The evidence allows each one, and none is adopted in the plan.
- **Pause rule drafting in curate until K3 reports.** 41 of 64 rule paths were deleted and loaded rules recur, so each new rule draft has weak expected value. Notes would keep flowing. Cost: lessons from sessions in that period are not drafted as rules.
- **Use pstack by class of work.** In the sessions compared, pstack absorbed three redirects inside the session, so investigations and hard bugs may fit it better than orchestrate. Cost: the delegation and model corrections seen in those sessions (Comparison section 3).
- **Load orchestrate's references on demand.** The text loaded at invocation is 46,885 characters against 29,027 for the pstack skill, whose playbooks load when needed. Cost: a reference not loaded is a step that can be skipped.

### What stays a guess

- **Whether missing measurement causes the owner's impressions.** No evidence tests it (Audit section 2).
- **The cause of corrections in orchestrate runs.** The labels do not separate the flow from the agent's judgement. Change O6 addresses this.
- **The counterfactual effect of the Bank.** No figure shows a rule or note changing a decision that would otherwise have gone wrong. Change B1 is the first test on real work.
- **Value on other projects.** 93.4 percent of tokens belong to this repo (Audit section 2).
- **The owner's own time.** No transcript records it. Human turns are the only proxy.

## 3. Bank

### Goal

A session starts with the least text that makes it act correctly, and what it reads is true.

### Current state

- **Size at session start:** median 28,791 characters, p90 37,709, over 949 hooked main sessions (bank-usage section 4, measured).
- **Growth:** the weekly median went from 8,841 to 13,607, 32,498, 34,697 and 35,120 characters over five weeks (same source).
- **Largest parts by median:** global rules 11,371, protocol 7,876, glossary 5,652, project rules 3,699, works 2,546, learned-skill lines 1,552 (same source).
- **Its own warning lines are passed:** `bank check` reports global rules at 10,236 characters against a 10,000 line, and all skill descriptions at 10,186 against a budget of 8,000 (bank-quality section 6, measured).
- **`bank check` blocks nothing:** the repo has no CI, and `curate commit` prints its result as warnings (`docs/map.md:46`).
- **Index:** 180 eligible global notes against a limit of 119 rows. Wherever the index was emitted from 2026-11-06 to 2026-11-13, it showed one line per scope (bank-usage section 4).
- **Form is mostly sound:** 26 of 38 rules meet all four membership conditions, and 25 of 38 skill bodies add real procedure (bank-quality, hand-graded).
- **Truth of notes:** of 25 notes that could be checked, 17 hold and 8 are stale. 26 of 50 sampled notes pass the Bank's own knowledge test (bank-quality, sampled).
- **Upkeep:** 4 direct conflicts and 24 overlaps between Bank files, most of them between rules, skills and protocol text. `bank check` warns on a `source:` path that no longer exists (`bin/feature/check.mjs:281`) and on nothing else about content (bank-quality sections 5 and 6).
- **Pull use:** 12.8 percent of 1,247 active main sessions read a note, invoked a learned skill or ran a search. Among interactive sessions with 5 or more tool calls the share reached 51.2 percent in the last week, n=80 (bank-usage section 3).
- **Rules followed:** of 17 rules that could be checked, 12 were broken again, 7 of them in main sessions that load every rule. The 17 lean toward recurrence, because a rule became checkable by recurring (bank-effect section 2, hand-graded).
- **One exact count:** after the shell rule existed, 646 of 2,045 `echo =` calls were unquoted, about 32 percent (bank-effect section 7).
- **Enforcement:** 6 guards exist. Five concern agent mechanics, and one, `pull-main`, came from an owner observation (counted 2026-11-14 in `guards/global/`).

### Gap

- **No ceiling that binds.** Three size limits were passed, and each produced a warning or nothing. Hits cost.
- **Loading is treated as enforcement.** A loaded rule was broken again in 7 cases. Hits corrections.
- **Content has no upkeep.** Stale notes, conflicts and duplicates are found only when an audit reads the files. Hits corrections and bugs.
- **Admission leaks.** 11 of 16 sampled notes about this framework fail the knowledge test because they record the framework's own code or history, and 7 of the 8 stale notes already fail that test (bank-quality). The test exists in `protocol/knowledge.md` and is applied by the writing agent's judgement. Hits corrections.
- **Effect is unknown.** Reach is measured. Effect on decisions is not. Hits every measure.

### Recommendations

**B1. Give the start text a budget, and test each part on real work before cutting it.**
- **Freeze, phase 2:** each scope gets a budget equal to its size today. The budget binds where content enters: `curate apply` refuses a rule or skill draft that takes a scope past its budget until another is removed, and `bank check` reports an error. A hand edit is not blocked. The scorecard shows it.
- **Test, phase 4:** a part is switched off for one week with the existing context switch (`.cache/context-off`, which already takes the part names `rules`, `index` and `skills`), and that week's scorecard row is compared with the weeks around it. A part whose removal moves no measure in two such weeks moves to on-demand loading.
- **Why not the eval harness:** it builds fixture banks and loads four hook parts only (`eval/run.mjs:60-63`), so it cannot test the real start text.
- **Options considered:** keep warnings only; cut the largest parts by judgement; freeze plus a real-work test per part (recommended).
- **Evidence:** fourfold growth in five weeks with interrupts flat; three warning lines passed.
- **Baseline:** median 28,791 characters per start. Script `e_inject.py` (audit script folder, deleted 2026-12-08).
- **Measure:** cost, with corrections as the check that quality did not drop.
- **Worked if:** the median start text does not rise for four weeks, and each cut part showed no rise in interrupts per session in its two test weeks.
- **Honest limits:** the dollar saving is small. Work differs from week to week, so one test week is weak evidence, which is why a cut needs two.

**B2. Decide the index by a two-arm test.**
- **What:** raise the row limit so the full index is emitted for two weeks, then collapse it for two weeks. Compare note reads per session and the share of reads followed by use. The warning in `bank check` stays.

| Option | What it does | Gain | Cost or risk |
|---|---|---|---|
| B2-a. Raise the row limit for good | Flat list returns | Titles visible again | Up to 8,149 characters more |
| B2-b. Two-level index | Topics, then notes | Bounded size | New structure to maintain |
| B2-c. Test both states, then choose | Two weeks each | A measured answer | Four weeks before a decision |

- **Recommended:** B2-c. Build B2-b only if the full index shows more reads that are followed by use.
- **Evidence:** pull use rose to 51.2 percent in a week when the index showed one line per scope. The rise has other causes too, so this is not proof that the index is unneeded.
- **Baseline:** 63 of 111 notes with 14 or more days of exposure were never read (bank-usage section 3).
- **Measure:** time, through recall.
- **Worked if:** the owner has read rates for both arms and picks one.

**B3. Send recurring rules to a guard, or back to the owner.**
- **What:** a rule that recurs with the rule loaded gets one of two outcomes.
  - **A script can detect the violation:** it becomes a guard. Two of the twelve qualify today: the shell rule on `echo =` and `use-local-today-in-tests`. The shell rule is the first trial.
  - **The rule needs judgement:** it is not removed. It goes to the owner through the register of C4 with three choices: rewrite it, turn it into a skill tied to the moment it applies, or accept that it recurs.
- **Rules this touches:** the ten judgement rules that recurred are `hold-until-go-ahead`, `confirm-project-mismatch`, `anchor-refinements-to-the-goal`, `definitions-state-positive-properties`, `triage-buckets-say-no-decision`, `audit-findings-read-the-site`, `agent-reported-metrics`, `compare-systems-objectively`, `cite-dont-restate` and `probe-cli-behaviour-before-stating` (bank-effect section 2). The owner wrote most of them, so the owner decides each one.
- **Options considered:** keep prose rules and add emphasis; remove rules that recur; guard or owner decision (recommended).
- **Evidence:** 7 recurrences with the rule loaded; 32 percent of `echo =` calls unquoted after the rule.
- **Baseline:** 646 of 2,045. Script `t1_echo_precision.py` (audit script folder, deleted 2026-12-08).
- **Measure:** corrections.
- **Worked if:** the unquoted share falls below 5 percent after the guard, with fewer than 1 false block per 100 fires, and each of the ten rules has an owner decision.
- **Depends on:** C6, so that the guard's effect is recorded.

**B4. Add content upkeep: new checks, the open conflicts, and a sampled pass.**
- **Checks:** `bank check` already warns on a dead `source:` path. B4 adds a dead path or command in a note's body, two files above an overlap threshold across notes, rules and skills, and a learned skill whose body repeats its description.
- **Open conflicts:** the 4 direct conflicts found by the audit go to the owner once, through the register of C4 (bank-quality section 5).
- **Sampled pass:** 25 notes, two raters, on the audit calendar of C5. A note that fails is invalidated or fixed in that pass.
- **Options considered:** check at every session start, as the friend's system does; checks in `bank check` plus a scheduled sample (recommended); a full content audit each month.
- **Evidence:** 8 stale of 25 checkable notes, 4 conflicts, 24 overlaps. The friend's start-time checker reports 178 orphans where 16 are real (Audit section 9), which argues against running such checks at session start.
- **Baseline:** the counts above.
- **Measure:** corrections and bugs.
- **Worked if:** the 4 conflicts are resolved, and the next sampled pass finds fewer than 4 stale notes in 25 checkable.

**B5. Check admission in code where notes are written.**
- **What:** curate's verify step rejects a note whose `source:` is a path in the repo the note is about, and points it to repo docs. This is the part of the knowledge test a script can apply. Seven learned skills with empty bodies are filled or folded back into a rule. A `moved:` date is added when content changes layer, so exposure can be measured.
- **Evidence:** 11 of 16 sampled framework notes fail the test; 7 of 38 skill bodies add nothing, all among the 15 converted on 2026-11-13; frontmatter dates hide age after that conversion (Audit section 8).
- **Baseline:** 26 of 50 sampled notes pass the test. Existing notes that fail are handled by B4's pass, not by B5.
- **Measure:** corrections.
- **Worked if:** of the first 30 notes written after B5, at least 24 pass the knowledge test when graded.

### Growth limits

- **Add:** a rule needs a recorded miss, as today, and room in the budget of B1. At the budget, a new rule displaces one.
- **Remove:** a note that fails the sampled pass of B4 is invalidated. A rule leaves the prose layer only by becoming a guard or by an owner decision (B3).
- **Ceiling:** the start-text budget per scope. The first value is today's size, and it only falls.
- **Reported by:** the scorecard of C1, one row per week.

## 4. Curate

### Goal

Session logs become Bank content that the owner accepts and that survives, at a known spend, without the owner debugging the pipeline.

### Current state

- **How it runs:** a session-start hook starts a background run when a project has 5 settled logs (`bin/entity/log-list.mjs:36`). An extractor, a writer and a drafter run as headless calls. The owner accepts or declines each rule and skill draft. Notes are written with no decision per note.
- **Run outcomes:** the run ledger holds 11 lines: 9 failed and 2 ready, both ready runs on 2026-11-14 (counted 2026-11-14 from `.cache/curate/runs.jsonl`). The audit's statement that no run succeeded after the fixes is out of date.
- **Run cost:** 34 runs carry a cost, total 34.19 dollars over about one week, largest 5.94 dollars for a run that failed (counted 2026-11-14 from `status.json` files).
- **Yield:** 39 percent of 181 decided rule drafts were accepted, and 55 percent of 31 skill drafts. 54 drafts in 18 runs were never decided (bank-effect section 4, measured).
- **Survival:** 41 of the 64 rule paths curate wrote are deleted (same source).
- **Decline records:** a reason is required per declined draft today (`docs/map.md:45`). The 92 declines with no reason are in the old file format. The decline ledger holds 75 of the 124 declines in the run files (bank-effect section 4).
- **Spend bound:** the owner ordered the daily cap removed on 2026-11-13 ("bỏ daily spend cap", `docs/wayfinder/curate-simplify/04-check-ownership.md:59` in the repo), and PR 427 removed it. A limit of 5 dollars per role call remains (`bin/feature/curate/runner.mjs:60`).
- **Queue:** 111 logs wait across all projects, 66 of them in project `bank` and 26 in this one (counted 2026-11-14). One ready run that is not reviewed stops all background runs (`bin/feature/curate/bg.mjs:46`).
- **Cost of repair:** two sessions that worked on the curate fix item cost 199.80 dollars in total, counting each whole session. All headless curate runs in the audit month cost 49.05 dollars (Comparison section 5, cost report).
- **Checks on fixes:** the learned skill `live-smoke-before-merge` already asks for a live smoke before merging a pipeline change. Open PRs 433, 434 and 435 state that none ran. The `repair` command was unreachable from PR 395 to PR 426 while unit tests passed (Audit section 3).

### Gap

- **Reliability is unproven.** Two ready runs do not make a trend. Hits bugs and interventions.
- **Verdict quality was never audited.** Nobody knows whether a 39 percent acceptance rate means weak drafts or strict review. Hits corrections.
- **Most rule output does not survive.** Hits time: the owner reviews drafts that are later deleted.
- **Spend across runs is reported nowhere.** The owner removed the stop on purpose, and no figure replaced it. Hits cost.
- **The owner is the bottleneck by design.** Hits interventions.
- **The live-smoke rule is prose and was not followed.** Hits bugs.

### Recommendations

**K1. Enforce one live smoke per curate PR, and define a healthy pipeline.**
- **What:** a guard on the merge command checks, for a PR that touches `bin/feature/curate/`, that the PR body records a run on a bank copy that reached `ready`. "Healthy" means 5 background runs in a row end `ready`. Until the pipeline is healthy, curate takes fixes only.
- **Why a block here and a count in C2:** a block is proposed only where a recorded defect passed the unit suite and reached the owner. Curate has one. Other areas get the count of C2.
- **Options considered:** the prose skill only, as today; a guard at merge (recommended); a nightly smoke.
- **Evidence:** the `repair` defect; three open PRs with no live smoke despite the skill; 9 failed of 11 ledger lines.
- **Baseline:** 2 ready of 11. Command: `bank curate runs`.
- **Measure:** bugs the owner has to fix.
- **Worked if:** 5 ready runs in a row, and no curate defect is found by the owner in the following two weeks.

**K2. Report curate spend each week, with an alert line and no stop.**
- **What:** the scorecard of C1 shows curate's spend per week and per run. When a week passes an alert line, session start says so. Nothing stops the pipeline. Proposed alert line: 50 dollars a week, about one and a half times the busiest week measured.
- **Why no stop:** the owner removed the daily cap on 2026-11-13. This proposal does not reopen that decision.

| Option | What it does | Gain | Cost or risk |
|---|---|---|---|
| K2-a. No bound, no report | Today's state | Nothing blocks recovery | Runaway spend unseen |
| K2-b. Weekly report and alert | Spend visible, no stop | Owner sees a runaway week | Acts only after the fact |
| K2-c. Weekly stop | Pipeline pauses at a limit | Hard bound | Reverses the owner's decision |

- **Recommended:** K2-b.
- **Evidence:** one failed run cost 5.94 dollars. PR 436, still open, reports a driver that keeps spending after its watcher is gone.
- **Baseline:** 34.19 dollars over the 34 runs that carry a cost, 2026-11-08 to 2026-11-14.
- **Measure:** cost.
- **Worked if:** curate spend per week is one line in the scorecard, and a week above the alert line is seen within that week.

**K3. Audit curate's verdicts once, with two raters.**
- **What:** grade 30 drafter skips, 30 accepted drafts and 30 new notes against their source logs. Record why each of the 41 deleted rule paths was deleted.
- **Evidence:** no report graded verdicts; 206 skips are labelled `not-rule`, 129 `no-evidence`, 121 `covered`, and none was checked.
- **Baseline:** none exists. This audit creates it.
- **Measure:** corrections.
- **Worked if:** the owner knows which of two problems exists: the drafter proposes the wrong things, or the pipeline proposes the right things in the wrong form.

**K4. Route each lesson by kind, and draft fewer rules.**
- **What:** the drafter sorts a lesson before drafting. A behaviour a script can detect becomes a guard proposal. A lesson tied to a moment becomes an edit to an existing skill. A fact becomes a note. Only what remains is drafted as a rule.
- **Options considered:** tune the drafter prompt; raise the evidence bar for rules; route by kind (recommended, after K3).
- **Evidence:** 61 percent of decided rule drafts declined; 41 of 64 rule paths deleted; loaded rules recur (B3).
- **Baseline:** 39 percent of 181 decided rule drafts accepted, and 41 of 64 rule paths deleted.
- **Measure:** corrections, counted as declined drafts per run.
- **Worked if:** rule acceptance rises above 60 percent, and fewer than 1 in 4 new rule paths is deleted within 30 days.
- **Depends on:** K3, which may show that the drafts are sound and the review is strict.

**K5. Let the pipeline run while drafts wait.**

| Option | What it does | Gain | Cost or risk |
|---|---|---|---|
| K5-a. One unreviewed run stops all | Today's design | Nothing piles up | Pipeline waits on owner |
| K5-b. Notes flow, drafts queue | Stop at 3 waiting runs | Logs keep clearing | Review debt can reach 3 runs |
| K5-c. Apply all, roll back later | No review step | No waiting | Bad rules go live |

- **Recommended:** K5-b. Notes already have no decision per note, so only rule and skill drafts queue.
- **Evidence:** 111 logs waiting; 54 drafts never decided in 18 runs; the friend's review column is empty on every row, which shows that owner review decays when it is the only path (Audit section 9).
- **Baseline:** 111 waiting logs. Command: count of `*.md` files in each `work/<project>/log/`.
- **Measure:** human interventions.
- **Worked if:** waiting logs stay under 30 for two weeks with no more than one review session per week.
- **Not checked:** whether `curate commit` can archive logs while drafts of the same run are undecided. The design of K5 starts there.

**K6. Keep curate's history, and reconcile the decline ledger.**
- **What:** each run appends its accepted, declined and skipped counts to a history that is not pruned. The decline ledger is rebuilt from the run files so the two agree, including the 10 run files in the old format that `archive.mjs:69` skips (observability section 4). The scorecard of C1 reads this history.
- **Evidence:** acceptance needed an ad-hoc script; failed and reviewed runs are pruned after 30 days (`bin/entity/run-state.mjs:11`); the ledger holds 75 of 124 declines.
- **Measure:** enabler for time.
- **Worked if:** `bank curate runs` prints ready, failed and acceptance per week, and the ledger count equals the run-file count.

### Growth limits

- **Add:** a new stage or check needs a failure seen in two runs and reproduced by a live smoke.
- **Remove:** no stage is named for removal before K3 reports. The writer's veto step rejected 0 notes in 24 runs, and since notes get no decision per note, that count shows that nobody reviews notes, not that the step is unneeded.
- **Ceiling:** the limit of 5 dollars per role call, which exists today, and the queue limit of K5. Spend across runs has an alert line (K2) and no stop.
- **Reported by:** the scorecard of C1.

## 5. Orchestration

### Goal

Work reaches a correct result with the fewest unwanted interventions, in the shape the work has, on models chosen on purpose.

### Current state

**Automation.**
- **Designed gates:** orchestrate runs stopped at a designed gate 3.49 times per active hour, against 1.08 in the pstack sessions. Per event the gap is 22 percent of human-side events against 15 percent (Comparison section 1, measured over settled labels).
- **Unwanted interventions:** 8 of 103 human-side events in 13 orchestrate runs, against 23 of 106 in 7 pstack sessions (Comparison section 3).
- **Corrections:** 5 in 13 runs after settling. The audit's own labels give 9 in 7 of 14 runs (Audit section 4).
- **Auto runs:** a median of 1 human turn before the PR over 38 auto runs, where the design intends 0. 17 of the 38 had none. A second count gives 28 of 36 closed auto runs with no typed message, under a different definition. The two are not reconciled (Audit section 4).
- **Unneeded questions:** two questions asked leave for a read-only check that `hold-until-go-ahead.md` already allows (Comparison section 3). This is a rule not followed, not a missing permission.

**Flexibility.**
- **Authority is fixed at invocation.** Auto mode is chosen when the command is typed, and no step widens it mid-run. In pstack session `e15130e0` the owner widened authority three times, and the session then ran 475 active minutes with one designed gate (Comparison section 3).
- **Workarounds:** 14 confirmed stage overrides, and 19 of 217 invocations carry "do not ask" wording (orchestration report, measured by an unvalidated regex).
- **One item per run, no goal change:** the only mid-run control is stop (orchestration report section 1).
- **Work outside:** 129 PR-creating segments never used orchestrate. 55 of them made 0 to 2 Agent calls, the shape the design sends to a direct edit, which leaves 74 delegated segments outside. 39 of 90 auto runs delegated no file change (Audit section 4).
- **Coordinator:** 0 real invocations (orchestration report section 6).

**Cost.**
- **By class:** sessions that invoked orchestrate hold 50.6 percent of estimated dollars. By week starting 2026-10-17, 10-19, 10-26, 11-02 and 11-09, that class cost 74, 186, 673, 825 and 177 dollars. The first week covers two days and the last five (`2026-11-14-system-proposal-cost-weekly.out.txt`).
- **The mix already moved:** estimated dollars per day fell from 174.3 in the week of 2026-11-02 to 84.0 in the week of 2026-11-09, while tokens per day fell only from 363.2M to 288.1M (same source). Interrupts per session went from 0.50 to 0.42 across the same two weeks (bank-effect section 6, a proxy, second week partial).
- **Model mix drives cost:** pstack sessions cost 18.84 dollars per active hour against 9.28 for orchestrate sessions, and the gap follows the models and the fan-out (Comparison section 5).
- **Spawns with no model:** 8 of 169 Agent calls in the pstack sessions and 0 of 67 in the orchestrate sessions (counted 2026-11-14 from the event summaries).
- **Requested and served models differ:** spawns that named sonnet or opus were recorded as gemini-3.8-flash in two sessions. The mapping was not traced (Comparison section 5).

**Size.**
- **Text:** `orchestrate/SKILL.md` grew from 25 lines on 2026-10-18 to 170 on 2026-11-13, over 71 commits (orchestration report, `s14.out`). The text loaded at invocation is 46,885 characters.

### Gap

- **Gates are dense and the same for every class of work.** Hits human interventions.
- **Authority cannot change mid-run.** Hits human interventions.
- **No run record.** Per-gate firing rates do not exist, so no gate can be removed on evidence. Hits every measure.
- **Work shapes outside one item and one PR fit badly.** Hits time.
- **Cost has no level to hold.** The mix moved to cheaper models, and nothing records whether quality held or keeps the mix there. Hits cost.
- **The cause of corrections is unknown.** Hits corrections.

### What stays as it is

Orchestrate settles three things in advance that the owner had to correct in the pstack sessions: delegation from the main thread, model choice, and slicing work into small PRs (Comparison section 3).
This proposal keeps `pick-model`, the planning reference and the reviewer steps.
It changes who may proceed without asking, not how the work is planned.

### Recommendations

**O1. Set standing authority by class of action, and let the owner widen it mid-run.**
- **What:** one file, set by the owner, lists what the agent may do without asking, by class. Orchestrate reads it in both modes. A plain sentence from the owner mid-run widens the grant for that run, and the run records it.

| Class of action | Today | Proposed default |
|---|---|---|
| Read-only lookups and checks | Allowed by rule, still asked | Never ask; a miss is counted (O3) |
| Edits, tests and commits in the item worktree | Attended: after the plan check | Proceed once the goal is confirmed |
| Push and open a PR | Attended: ask (`SKILL.md:161`) | Owner sets per class of work |
| Merge | Ask per PR (`get-merge-approval.md`) | Ask, unless the owner grants a class |
| Irreversible or outward actions | Ask | Always ask |

| Option | What it does | Gain | Cost or risk |
|---|---|---|---|
| O1-a. Per-run auto only | Today's design | No new mechanism | Owner repeats grants |
| O1-b. Standing grants by class | File read by both modes | Fewer gates, owner's terms | Rules must be reconciled |
| O1-c. pstack's rule: pause only if irreversible | One blanket rule | Fewest gates | No classes, merge rule conflicts |

- **Recommended:** O1-b.
- **Evidence:** 3.49 gates per active hour; 19 "do not ask" invocations; 14 overrides; the staged grants in `e15130e0`.
- **Baseline:** 23 designed gates in 396 active minutes over 13 runs. Script `2026-11-14-orchestrate-vs-pstack-prep/2026-11-14-orchestrate-vs-pstack-join.py`.
- **Measure:** human interventions.
- **Worked if:** over at least 20 runs, designed gates fall below 2 per active hour and corrections do not rise above the baseline of 0.76 per active hour. The baseline rests on 5 events, so fewer than 20 runs decides nothing.
- **Honest limit:** a grant file is more text, and section 3 shows that text alone does not hold. The gate ledger of O3 counts whether agents still ask.
- **Owner decision needed:** the grants must be reconciled with `hold-until-go-ahead.md` and `get-merge-approval.md`. The owner wrote both, so the owner sets which classes they still cover.

**O2. Write one record per run.**
- **What:** each run appends one line when it ends: mode, start and end, each gate that fired by name, human turns, corrections the agent can detect, PR numbers, and cost by requested and served model.
- **Options considered:** rebuild from transcripts at each audit, as today; one record per run (recommended); a full event trace.
- **Evidence:** "Missing: any run record" (observability section 3, question d); two unreconciled counts of unattended runs.
- **Measure:** enabler for all five. It is the source for the Orchestration rows of the scorecard.
- **Worked if:** the scorecard's Orchestration rows come from this record with no transcript scan.

**O3. Keep a gate ledger and prune by rule.**
- **What:** from the run record, count how often each gate fired and how often the owner's answer changed what happened next. A gate that the owner approved unchanged 10 times in a row becomes a standing-grant candidate. A new gate needs a recorded incident it would have prevented.
- **Evidence:** only the total of designed gates is known. No per-gate count exists (evidence sheet, orchestration).
- **Baseline:** eight attended stops in the current text (`SKILL.md:53-59`, `:66`, `:99`, `:113`, `:118`, `:157`, `:161`, `:168`).
- **Measure:** enabler for human interventions.
- **Worked if:** each gate in the text has a firing count and a last date on which it changed an outcome.
- **Depends on:** O2.

**O4. Support the shapes the work has.**
- **What:** three additions.
  - **Mid-run change:** a step that lets the owner change the goal, add or drop a stage, or widen authority without leaving the run. It replaces the stop "several items: ask the user to pick one", so the count of stops does not grow.
  - **Investigation path:** an explicit path for work that ends in an answer, with no PR expected.
  - **Coordinator trial with a deadline:** run the coordinator on the next three pieces of multi-item work within four weeks. If it has not run, or its PRs need consolidating by the owner, remove it and its text.

| Option | What it does | Gain | Cost or risk |
|---|---|---|---|
| O4-a. Keep one item, one PR | Today's design | Simple text | Delegated work stays outside |
| O4-b. Add the three shapes | Change step, investigation, trial | Fewer exits from the flow | More text, against the ceiling |
| O4-c. Remove the coordinator now | Delete unused text | Less to maintain | Multi-item work stays manual |

- **Recommended:** O4-b, with O4-c as the outcome if the trial fails.
- **Evidence:** 0 coordinator runs; one Orca run opened 8 PRs and 6 were closed on the owner's request; 39 of 90 auto runs changed no file; the owner left an orchestrate run for pstack once.
- **Baseline:** 74 PR-creating segments with 3 or more Agent calls never used orchestrate. Direct edits are excluded on purpose, because the design sends them outside. Script `s09_flex.py` (audit script folder, deleted 2026-12-08).
- **Measure:** human interventions and time.
- **Worked if:** the weekly count of such segments halves, and the coordinator has three real runs or is removed.

**O5. Require a model and an effort at every spawn, and record what served it.**
- **What:** a guard blocks an Agent call with no model or no effort, in every session, not only inside orchestrate. The run record of O2 stores the requested and the served model.
- **Options considered:** advice in `pick-model`, as today; a guard on spawn plus recording (recommended); a dollar budget per run.
- **Why no run budget yet:** no cost per run exists to set one from. O2 produces it, and an alert line can follow from four weeks of records.
- **Evidence:** the 8 spawns with no model ran on the session's model, in one case the strongest (`33b27df0` event 0); the owner corrected model choice in two sessions; requested and served models differed.
- **Baseline:** 8 of 236 Agent calls with no model across the 16 sessions compared, all 8 outside orchestrate.
- **Measure:** cost.
- **Worked if:** no Agent call runs without a named model and effort over two weeks, and each run record carries the served model.

**O6. Label the cause of corrections.**
- **What:** for the next 20 corrections in orchestrate runs, record one cause: the flow required the wrong step, the agent judged wrongly inside a correct step, the brief lacked something, or the model was too weak. It starts in phase 1, so the labels exist before O1 and O4 change the flow.
- **Evidence:** the five corrections after settling were an implementer's config change, a claim with no probe, local research where online was asked, repeated research rounds, and planning from a stale state (Comparison section 3). None is plainly a flow error, and five cases are too few to conclude.
- **Baseline:** 0.76 corrections per active hour.
- **Measure:** corrections.
- **Worked if:** the owner can say which cause holds the largest share.

**O7. Hold the cheaper model mix, with a quality check.**
- **What:** two steps.
  - **Check:** label a sample of human-side events from the week of 2026-11-02 and the week of 2026-11-09, 100 each, two raters, and compare corrections per session.
  - **Hold:** if corrections did not rise, record that week's mix as the default per role in `pick-model`, for main threads and subagents, and add dollars per day by session class to the scorecard with an alert line at 100 dollars a day.
- **Options considered:** leave the mix to each session, as today; fix one model for everything; hold the measured mix with an alert line (recommended).
- **Evidence:** dollars per day halved between the two weeks while tokens per day fell by a fifth, and interrupts per session did not rise. This covers both large classes, because the mix applies to main threads too.
- **Baseline:** 174.3 dollars per day in the week of 2026-11-02 and 84.0 in the week of 2026-11-09. Script `2026-11-14-system-proposal-goal-frame/2026-11-14-system-proposal-cost-weekly.py`.
- **Measure:** cost.
- **Worked if:** dollars per day stay at or below 100 over four weeks, and corrections per session in the monthly labelled sample do not rise above the week of 2026-11-02.
- **Honest limit:** the two weeks did different work, and the second has five days. The labelled sample is the check, and it is still not a controlled test.

### Growth limits

- **Add:** a gate or stage needs a recorded incident it would have prevented.
- **Remove:** the rule of O3. A path with no real use in four weeks, such as the coordinator, is removed.
- **Ceiling:** the text loaded at invocation does not grow past 46,885 characters, and attended stops do not grow past eight. Adding one requires removing one.
- **Reported by:** the scorecard of C1.

## 6. Control

### Goal

At any time the owner can see the five measures with their history, and every change states what it expects to move and is checked against that.

### Current state

- **Raw data is complete for Claude Code:** about 6,100 transcript files, over 1,000 stubs, every guard run, and the 9router call log (Audit section 7).
- **Aggregation is missing:** none of eight operating questions is answered by one command. Five need an ad-hoc script, and compliance against a baseline cannot be answered at all (same source).
- **After a change:** 19 of 33 sampled behaviour-changing PRs had no check beyond the unit suite, a dry eval or review (improvement-basis section 3, sampled, one rater).
- **Eval:** the last full live session eval ran on 2026-10-25, and 268 PRs merged after it. `eval/results/` is ignored by git and holds 14 files (Audit section 2).
- **Guards:** 0 of 1,901 block and inject fires carry a result (Audit section 2).
- **Findings:** 36 of 70 reports are cited by a PR or a backlog item. Of 15 sampled, 9 show findings acted on (Audit section 2).
- **Follow-ups:** re-measures promised in PRs 365, 406 and 351 are open or dropped (Audit section 8).
- **Dead instrument:** the cost ledger and dashboard froze on 2026-10-31 when PR 199 closed unmerged (Audit section 7).
- **Signals not read:** 248 of 1,036 log stubs carry a `signals:` block, and no command aggregates them (Audit section 7).
- **No scheduler:** nothing in the framework runs on a calendar. Background curate starts from the session-start hook (`bin/feature/curate/bg.mjs`).
- **Audit coverage:** the 2026-11-14 audit had no area for curate, cost over time, opencode or pi.
- **An audit standard was written on 2026-11-14, in another session:** `docs/proposals/2026-11-14-audit-standard-spec.md` defines the charter and the process of one audit, and `docs/proposals/2026-11-14-audit-inputs-spec.md` names the inputs for four domains: session cost, curate, bank-memory retrieval and the orchestrate process. Backlog item `standing-audit-practice` owns putting them into practice.
- **The audit's own figures:** 8 figures across 4 area reports needed a correction or a caveat when the scripts were re-run (figure-recheck report).

Baselines per measure today:

| Measure | Baseline that exists | Source |
|---|---|---|
| Human interventions | Gates and human turns per run, sampled | Comparison, orchestration report |
| Corrections | Labelled samples; interrupts per session as a proxy | Comparison, bank-effect section 6 |
| Time | Open-to-merge time; active minutes per session | improvement-basis, event script |
| Bugs the owner has to fix | None | not measured |
| Cost | Dollars per week by class and model | `2026-11-14-system-proposal-goal-frame/2026-11-14-system-proposal-cost-weekly.py` |

### Gap

- **No history.** Each audit starts from zero and writes its own scripts. Hits time.
- **Changes are not checked against an expected effect.** Hits bugs.
- **Follow-ups and findings depend on the owner's memory.** Hits time.
- **One measure has no baseline at all.** Bugs the owner has to fix.
- **Audits follow the owner's feelings.** A part with no feeling behind it is skipped.

### Recommendations

**C1. Produce a weekly scorecard and keep every row.**
- **What:** one command appends one dated row per week to a history file in the bank. The row holds the five measures and each part's position against its ceiling.
- **Trigger:** the session-start hook starts the command in the background when the last row is older than 7 days, the way it starts curate today. Nothing depends on the owner remembering.

| Measure | How the row counts it |
|---|---|
| Human interventions | Designed gates and human turns per active hour, from the run record (O2) |
| Corrections | Interrupts per session each week; a labelled sample of 100 events each month, two raters |
| Time | Active minutes per merged PR |
| Bugs the owner has to fix | Fix PRs and reverts that touch code merged in the prior 14 days |
| Cost | Dollars per week by session class and by served model |

| Option | What it does | Gain | Cost or risk |
|---|---|---|---|
| C1-a. Audit when a feeling arises | Today's practice | No standing cost | No history, scripts rewritten |
| C1-b. Weekly scripted row | Audit scripts promoted to `tools/` | History at low cost | Weekly, not live |
| C1-c. Record at hook time | Counters updated per event | Live figures | New code on every hook |

- **Recommended:** C1-b. The row also aggregates the stub `signals:` blocks, which exist and are unread.
- **Evidence:** the audit wrote ad-hoc scripts in every area; the one standing instrument is dead.
- **Baseline:** no history. The first row is the baseline for "bugs the owner has to fix".
- **Measure:** enabler for all five.
- **Worked if:** four weekly rows exist, and the next question about the system is answered from them with no new script.
- **Relation to `standing-audit-practice`:** that item records baselines as lines in backlog Notes and log `Facts:`, one domain at a time. C1 records them as rows of one history file. Its four recording steps overlap C1, K6 and O5. Both should not exist, so the owner picks one place (question 6 in section 7).
- **Known limits:** the bug count is a proxy. The audit day must be excluded from usage counts, because audit commands contain the strings being counted (Audit section 8).

**C2. State the expected effect and the check in every behaviour-changing PR.**
- **What:** the PR body names the measure the change should move, the check that ran (live smoke, eval with a control, or none with a reason), and a re-check date when the effect shows only later. The scorecard counts PRs with no check. Nothing blocks the merge. It starts in phase 1, so it covers the changes of this proposal.
- **Options considered:** template only; template plus a weekly count (recommended); a guard that blocks the merge.
- **Evidence:** 19 of 33 with no after-check; PR bodies that state a live check rose from 9 to 38 percent over four weeks without enforcement (Audit section 3).
- **Baseline:** 19 of 33. The classification is hand-made, so a re-measure needs a new sample.
- **Measure:** bugs the owner has to fix.
- **Worked if:** fewer than 1 in 4 behaviour-changing PRs has no after-check in the next sample.
- **Why not a block:** it would add a gate for every change, and section 5 argues for fewer. K1 states the one case where a block is proposed.

**C3. Raise dated follow-ups at session start.**
- **What:** a backlog line can carry a date. Session start lists follow-ups that are due. At most 10 dated follow-ups are open at once.
- **Evidence:** three promised re-measures are open or dropped. In the friend's system 12 of 27 reminders are two weeks or more overdue, which is why the limit is part of the change (Audit section 9).
- **Measure:** time.
- **Worked if:** no follow-up is more than 7 days overdue in the scorecard.

**C4. Keep a register from finding to decision.**
- **What:** each finding of a report or audit gets one row: the finding, the owner's decision (accept, reject or defer), the date, and the backlog item. The agent presenting a report asks for the decisions before the session ends. The summary table of this doc is the first register.
- **Evidence:** 9 of 15 sampled reports acted on. The friend's decision column is empty on all 373 rows, so the decisions are asked when the report is presented and are not left for later.
- **Measure:** time.
- **Worked if:** every finding of the next audit has a decision within 7 days.

**C5. Adopt an audit policy with a coverage table.**
- **Relation to the audit standard:** the standard owns how one audit runs: a charter, a bar the owner approves before data is read, verdicts, recorded changes. C5 adds what the standard does not hold: the list of parts and a cadence for each. Each audit in the table runs by the standard's charter.
- **What:** every part of the framework has a row with its last audit date and its cadence. An audit starts from the table. The scorecard of C1 lists each part that is past its cadence, so the same trigger raises it. The cadences below are proposals.

| Part | In the 2026-11-14 audit | Proposed cadence |
|---|---|---|
| Rules, skills, notes: form and truth | Covered, sampled | Every 8 weeks, sampled |
| Start text and index | Covered | Weekly, scorecard |
| Guards: fires and effect | Fires only | Weekly, scorecard |
| Curate: runs, yield, verdict quality | No area report | Runs weekly; verdicts every 8 weeks |
| Orchestrate: gates, corrections | Covered, sampled | Weekly counts; labels monthly |
| Coordinator and Orca dispatch | Probes only | At the end of the O4 trial |
| Agents and hooks | No eval for 7 of 8 hook events | Every 8 weeks |
| Eval harness | Dry run only | Weekly live subset (C7) |
| Cost over time | Added after the audit | Weekly, scorecard |
| opencode and pi sessions | Outside every figure | Owner decision, see section 7 |

- **Evidence:** the audit skipped four parts; 104 of 429 guard signal files carry an opencode-style session id, so the missing share is not small (Audit section 10).
- **Measure:** enabler for bugs and cost.
- **Worked if:** no part is older than its cadence in the table.

**C6. Record the outcome of a guard fire.**
- **What:** for a block guard, the dispatcher records whether the next action of the agent complied. For an inject guard, it records whether the behaviour the guard names occurred within the next five tool calls.
- **Evidence:** 0 of 1,901 fires carry a result.
- **Measure:** enabler for corrections.
- **Worked if:** each guard has a compliance rate in the scorecard, and change B3 can be judged.

**C7. Keep eval results and run a live subset each week.**
- **What:** eval results are written to the bank history, not to an ignored folder. A live subset runs with the weekly scorecard, on the cases that the week's PRs touch, with a spend limit. The pass rate enters the scorecard.
- **Evidence:** 268 PRs since the last full live eval; the baseline is a literal in a README (Audit section 7).
- **Baseline:** `node eval/run.mjs --dry` passes 36 of 36 and calls no model. No live baseline is kept.
- **Measure:** enabler for bugs the owner has to fix.
- **Worked if:** a live pass rate exists for each of four weeks in a row.
- **Unknown:** the cost of a live eval run was not measured. The spend limit is set after the first run.

### Growth limits

- **Add:** a metric enters the scorecard only with the decision it informs named beside it.
- **Remove:** a metric that informed no decision in 8 weeks is dropped.
- **Ceiling:** the scorecard holds the five measures and one row per part ceiling. Control's own weekly spend is a line in its cost row.
- **Reported by:** the scorecard itself.

## 7. Decisions for the owner

Each row of the summary table in section 1 is one decision.
"Accept" means the change becomes a backlog item, "reject" closes it, and "defer" gives it a date under C3.
Accepted changes run in the order of the phase table in section 2.

Two pairs stand or fall together.
- **K4 needs K3.** Routing lessons by kind is designed from the verdict audit.
- **O3 needs O2.** The gate ledger reads the run record.

Six questions need the owner's answer before the related change can be designed.
1. **O1:** which classes of action do `hold-until-go-ahead.md` and `get-merge-approval.md` still cover once standing grants exist?
2. **K2:** the daily curate spend cap was removed on the owner's order. Is a weekly report with an alert line and no stop acceptable?
3. **C5:** are opencode and pi sessions in scope for measurement, or declared outside?
4. **Targets:** are the proposed targets acceptable, in particular fewer than 2 designed gates per active hour (O1), 100 dollars per day (O7) and the 50 dollar weekly alert line for curate (K2)?
5. **Larger options:** does the owner want any of the three options in section 2 instead of, or beside, the related changes?
6. **C1:** where do baselines live: rows of one history file (C1), or lines in backlog Notes and log `Facts:` (`standing-audit-practice`)?

## 8. Limits of this proposal

- **One author, two reviewers.** The recommendations are one reading of the evidence. A figure review and a goal review checked the first draft, and this version applies their findings. Both reviews are saved beside this doc. The figure review did not cover every figure.
- **Small samples.** The orchestrate figures rest on 13 runs and 7 pstack sessions over three days of different work.
- **One rater.** Most sampled figures in the area reports are one rater's judgement.
- **Evidence sheets.** The four sheets quote the area reports. The figures used here were opened at their source report or counted again, except where a line says otherwise.
- **Feasibility.** The code paths for O1, C6 and K5 were not read. Their effort grades are the least certain.
- **Effort and targets** are estimates and proposals, not measurements.
- **No effect is promised.** Each change states how to tell whether it worked, because none is proven in advance.

## Files

All in `work/luna-bank-framework/docs/` in the bank.
- **Audit doc:** `system-audit-and-proposal/2026-11-14-system-audit-audit.md`.
- **Area reports:** `2026-11-14-system-audit-<area>-report.md` for observability, bank-usage, improvement-basis, cost, bank-effect, orchestration, bank-quality, and `system-audit-and-proposal/2026-11-14-system-audit-figure-recheck-report.md`.
- **Comparisons with the friend's system:** `2026-11-14-syzon-gap-<area>-report.md` for memory, guards, orchestration.
- **Orchestrate versus pstack:** `system-audit-and-proposal/2026-11-14-orchestrate-vs-pstack-report.md` and the scripts its Files section lists.
- **Cost by week:** `2026-11-14-system-proposal-goal-frame/2026-11-14-system-proposal-cost-weekly.py` and its `.out.txt`.
- **Evidence sheets:** `2026-11-14-system-proposal-evidence-<part>-report.md` for bank, curate, orchestration, control.
- **Audit standard, written in another session:** `docs/proposals/2026-11-14-audit-standard-spec.md`, `docs/proposals/2026-11-14-audit-inputs-spec.md`, and backlog item `standing-audit-practice`.
- **Reviews of the first draft:** `2026-11-14-orchestrate-vs-pstack-prep/2026-11-14-system-improvement-proposal-review-figures-report.md` and `2026-11-14-orchestrate-vs-pstack-prep/2026-11-14-system-improvement-proposal-review-goal-report.md`.
- **Audit scripts:** the 2026-11-14 audit script folder per area, deleted 2026-12-08.
