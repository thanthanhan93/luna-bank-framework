# Audit framework spec

Status: approved by the owner (2026-11-15) except the bars, which a separate session proposes (Owner decisions 2).
The Ground truth and Out of scope columns are proposals pending the owner's review.
On approval this file is the one definition of the audit practice and supersedes the two bank specs it was written from.
Source decision record: bank `docs/proposals/2026-11-14-audit-topic-owner-proposal.md`.
Bank paths start at `~/bank/`; repo paths are relative to this repo.

## Purpose

Say, for every success line of `docs/goals.md`, what is audited, how its first baseline is taken, and which data proves it and how that data stays recoverable.
The framework values (quality, cost, automation) decide what is audited; no audit exists for a mechanism that serves no success line.

Four pieces:

1. **The standard:** how one audit runs.
2. **The audit set:** one claim, measure, data source and baseline method per success line, grouped by the value it serves.
3. **The recorders:** the few records the audit set needs that do not exist today, and how each data source is kept.
4. **The policy and register:** order, cadence, trigger, and how each finding reaches a decision.

## Piece 1: the standard

An audit verifies a stated claim against a bar with evidence, and ends in recorded changes.

Charter, filled before any data is read:

- **Claim:** one falsifiable sentence, taken from the audit set row.
- **Bar:** thresholds that decide pass or fail, set by the owner before the data is read.
- **Data:** named paths the audit will read, from the audit set row.
- **Ground truth:** at least one source independent of the claim's author.
- **Baseline:** a prior measurement on the same instrument, or a comparison arm.
- **Out of scope:** what this audit will not judge.

Process:

1. The owner approves the charter; the bar is the owner's call, never the auditor's.
2. A repeatable script reads the data and produces the number; a judge model labels only what a script cannot, on a stated sample (judge rules below).
3. Readers independent of the audited work read the evidence; the coordinating context holds only their reports.
4. One verdict per claim: justified, partial, or not; every verdict cites evidence.
5. Findings are ranked by impact; each carries a number and its proof.
6. Changes are recorded in a durable place: rule, guard, backlog item, or protocol edit.
7. The new baseline is written where the old one lives.

A line with a measure and no bar shows its number and no verdict.

Judge rules, for every number a judge model helps produce:

1. **Labels in a file:** the judge writes one line per item (id, label, quoted evidence); a script reads that file and computes the number.
2. **Fixed instrument:** the judge prompt, the model and the sample size are recorded with the number, so the next measure uses the same instrument.
3. **Independent judge:** the judge model differs from the model that produced the work being judged.
4. **Owner check:** the owner labels 5 of each 20 sampled items; this is the ground truth, and a number whose judge labels disagree with the owner's is not used.
5. **Instrument change breaks the baseline:** a new prompt or model starts a new baseline; it is never compared with the old one.

Eval, diagnosis and design review are not audits; `docs/spec/practices/README.md` defines when each starts and what it outputs.

## Piece 2: the audit set

One row per success line of `docs/goals.md`; the line's value tag decides its group.
`instruments.md` holds, per row, the script inputs and steps, the judge labels and prompts, and what the 2026-11-14 audit can reuse (proposal pending the owner's review).
Columns:

- **Claim:** the falsifiable sentence an audit judges.
- **Measure:** the number, as a formula.
- **Data:** where the evidence lives today.
- **Readiness:** how far today's data answers the claim:
  - `ready`: a script computes it now.
  - `ready, judge`: the data exists; a judge labels a sample, then a script counts the labels.
  - `proxy`: a script computes a stand-in number, named in the measure, until a recorder lands.
  - `partial`: part of the measure is computable; the rest needs the named recorder.
  - `missing`: no data; needs the named recorder.
- **Baseline method:** how the first number is taken; `script` means no model, `judge` means a model labels a sample.

Shared data sources, named once:

- **Transcripts:** Claude Code session files under `~/.claude/projects/**` (subagents under `<session>/subagents/`); opencode in `~/.local/share/opencode/`. (Historical: the pi adapter and `~/.pi/agent/sessions/` were active `2026-10-02`–`2026-11-21` through `2026-W47` and removed afterward with no live reader.)
- **Router DB:** `~/.9router/db/data.sqlite`, table `usageHistory` (cost per request, rows from 2026-10-16), read by `tools/session-analysis/`.
- **PR history:** merged PRs and their bodies, read with `gh`.
- **Bank history:** the bank git repo: logs (`work/<p>/log/`, `log/archive/`), stubs, `backlog/done/`, `invalid_at:` fields, `CORRECTS` lines, curate commit bodies (`run:` commits), `curate/decisions.jsonl`.
- **Curate cache:** `~/bank/.cache/curate/<run>/`, one folder per step (`apply/apply.json`, `draft/drafts.json`, `validate/claims-lesson.json`; names owned by `runFiles()` in `bin/entity/run.mjs`), with `status.json`, `roles.jsonl` and `findings.jsonl` at run level, and `runs.jsonl`; gitignored.
- **Guard signals:** `~/bank/.cache/guards/<p>/<date>-<sid8>.jsonl` (`docs/spec/memory/guards.md` "Signal file"); per machine, gitignored.
- **Eval:** `eval/run.mjs` with the `--no-bank` control arm; results in gitignored `eval/results/`.

### Quality

| Line | Claim | Measure | Data | Readiness | Baseline method |
|---|---|---|---|---|---|
| orchestrate / High quality | A result meets the task's goal on first delivery | deliveries accepted with no rework / deliveries; proxy until R2 records acceptance: merged PRs with no fix PR on the same files within 14 days | PR history, `git log` file overlap, `backlog/done/` | proxy: acceptance not recorded (R2) | script for the proxy over 30 days of merged PRs |
| orchestrate / Verified | No result is called done before a check on the final head; unchecked parts are named | PRs whose body names the suite, its result and the head it ran on, and lists what was not tested / orchestrate PRs | PR bodies; transcript test calls after the last commit | ready, judge | script for test-after-last-commit, judge for the body, 20 PRs |
| orchestrate / No bugs from the process | Bugs found after merge that the process should have caught fall | catchable fix items / merged PRs, per month | `kind: fix` backlog items, fix PRs | missing: needs R5 | judge triage of 30 days of fix PRs, then R5 forward |
| orchestrate / Consistency | The same task kind yields the same shape and quality on any model or platform, and the steps are known before the run | runs matching the kind's expected PR sections and steps / runs, split by model and platform, read beside High quality per split; runs whose plan named the steps before running / runs | transcripts calling orchestrate; PR bodies against `agent-skills/orchestration/pr/SKILL.md` | partial: kind, model, platform per run not recorded (R2) | script over 20 runs |
| bank-memory / No repeated mistakes | A mistake recorded in `Failures:` or `Lessons:` does not recur after its date | recurrences / recorded mistakes, per 100 later sessions | bank history logs and stubs | ready, judge: the judge links later corrections to the recorded mistake | script pulls dated mistakes, judge scans later stubs |
| bank-memory / Followed | A behaviour required every time holds in every session | violations / sessions, per guard or rule | guard signals; eval rule-compliance questions | partial: signals not synced, not aggregated (R6) | script over guard signals plus eval rule questions |
| bank-memory / Right requirement | A task needing business context the bank holds meets the requirement on first delivery | first-pass deliveries / deliveries whose task used bank context | transcripts, backlog Done lines | missing: needs R2 and R3 | judge on 20 closed items: did the task use bank context, was the first delivery accepted |
| bank-memory / Not misled | No wrong result traces to a wrong or stale bank item | `CORRECTS` lines that caused a wrong result, per month | `CORRECTS` lines in bank history | ready, judge: the judge labels harm until R5 records it | script count of `CORRECTS`, judge labels harm on all |
| curate / Survives | The share of written content later corrected or invalidated falls | items with `invalid_at:` or a path-naming `CORRECTS` / items written by curate, per write month | bank history: curate `run:` commits, `invalid_at:`, `CORRECTS` | ready: undercounts `CORRECTS` lines that name no path | script over all curate commits |
| curate / Reliable | Runs complete without failure, the dropped items per run fall, and the user fixes no pipeline bug | failed runs / ended runs by `class` and `step`; per run, `findings.jsonl` lines by `severity` and `class` (dropped items are `severity: dropped`, accepted omissions `class: omission`; a run that does not fail may still drop items); `fix:` PRs touching `bin/feature/curate/` per month | `runs.jsonl` (from 2026-11-12), `roles.jsonl`, `findings.jsonl` (from 2026-11-15), PR history | ready | script over the last 30 run ends and 30 days of PRs |

### Cost

| Line | Claim | Measure | Data | Readiness | Baseline method |
|---|---|---|---|---|---|
| orchestrate / Lower cost at kept quality | Cost per deliverable falls while the quality lines hold | USD per merged PR, read only beside the same period's High quality and Verified rates; avoidable waste share of session cost as the diagnostic | router DB via `tools/session-analysis/session-analysis.mjs`, PR history | partial: no run-to-PR link (R2) | script over orchestrate sessions joined to their PRs |
| orchestrate / Time | Time from request to accepted result falls | median hours from the request to acceptance; proxy until R2 records the request time: PR `createdAt` to `mergedAt` | PR `createdAt`/`mergedAt`, transcript timestamps | proxy: request time not recorded, backlog `created:` has the date only (R2) | script over all merged PRs |
| orchestrate / Lean process | Instructions orchestrate loads stay small and shrink while the quality lines hold | bytes of orchestrate skills loaded per run, read beside the same period's High quality and Verified rates | git history of `agent-skills/orchestration/` (skill at `agent-skills/orchestration/orchestrate/`); transcripts for skills loaded | ready | script: `wc -c` per commit |
| bank-memory / Faster | A bank-covered task takes less research time, checking the knowledge included, than without the bank | with-bank / no-bank median of research tool calls and seconds before the first answer or edit | eval with `--no-bank` | partial: results keep tool calls, not time (R7) | script on research tool calls now, time after R7; eval knowledge questions, `--repeat 3`, both arms |
| bank-memory / Worth its context | The share of bank items that help no task falls | items with no use in 90 days / items | per-session used items | missing: needs R3 | script once R3 has 90 days |
| bank-memory / Lean context | Context loaded at session start stays within a ceiling | session-start chars per project, against `CONTEXT_WARN` (`bin/feature/context.mjs:21`) | `bank check` output | ready: current value only, no history (R6) | script: `bank check` per project |
| curate / Valuable | What curate writes helps an agent do a task, not only gets loaded | eval pass rate with the curated item minus without it, over curated items | eval cases built from curated items; per-session used items to pick them | missing: needs R3 and eval cases | judge, eval on about 20 curated items, with and without each |
| curate / Cost per kept item | Cost per accepted rule or skill, and per surviving note, falls | run `costUsd` / (accepted rules and skills plus surviving notes) | `runs.jsonl`, `status.json`, `apply.json`, Survives result | partial: cost before 2026-11-12 only in run dirs not yet pruned | script joining `runs.jsonl` to curate commits |

### Automation

| Line | Claim | Measure | Data | Readiness | Baseline method |
|---|---|---|---|---|---|
| orchestrate / Autonomy | The user steps in only for decisions the process assigns | unassigned user turns / user turns, per run | transcripts; stub `user turns:` | ready, judge: the judge classes turns until R2 records decision points | script splits runs, judge classes turns, 20 runs |
| orchestrate / Flexibility | Each kind of work runs through the one process without workarounds or unwanted stops | runs with an unwanted stop or workaround / runs, per kind | transcripts | missing: stop reasons not recorded (R2) | judge on 20 runs |
| orchestrate / High confidence | Each claim in a result carries its evidence | cited claims / claims, sampled | PR bodies; bank reports | ready, judge: the judge grades the text | judge on 20 PRs and 10 reports |
| curate / Captured | Something the user gave once is not given again in a later session | repeats / curated items | curate commit bodies, `claims-lesson.json`, later logs | ready, judge: the judge links repeats to curated items | judge, 30 curated items against the next 30 days of logs |
| curate / Good drafts | The user's review time per draft falls and the accepted share rises | accepted / (accepted + declined + skipped); review seconds per draft | `apply.json`, `curate/decisions.jsonl`, curate commit bodies | partial: accept share ready; review time needs R4 | script for accept share; review time after R4 |

### Precondition

| Line | Claim | Measure | Data | Readiness | Baseline method |
|---|---|---|---|---|---|
| bank-memory / Used | Sessions use the rules, skills and notes that apply to their work | items used / items that applied, per session | transcripts (`Read`, `Skill`, `bank search` on bank paths); stub `files read:` | R3 `bank items used:` in the stub (injected rules: global and project rule files present when the stub is written; reads count `Read` and `cat`/`head`/`tail`/`bat` of bank paths) | script over 30 days, judge decides which items applied |
| bank-memory / Every platform | Each bank-memory line holds on Claude Code and opencode | each measure above, split by platform | transcripts of both; readers in `bin/source/` | partial: eval runs on Claude Code only | rerun the line scripts per platform source |

### Charter proposals: ground truth and out of scope

Proposed per row (owner review pending); a charter copies its row.
Ground truth is a source independent of whoever made the claim, usually the owner's reaction or an outside record.

| Line | Ground truth | Out of scope |
|---|---|---|
| bank-memory / Used | a judge on another model, sample approved by the owner | whether the item's content is right |
| bank-memory / Faster | the eval's `--no-bank` arm | answer quality |
| bank-memory / No repeated mistakes | owner corrections in later sessions | mistakes never recorded |
| bank-memory / Followed | owner corrections, not guard signals | whether the guard's design is right |
| bank-memory / Right requirement | the owner accepting or asking for rework | tasks that need no bank context |
| bank-memory / Not misled | `CORRECTS` lines the owner raised | wrong items nobody has found |
| bank-memory / Worth its context | R3 data, not the bank's own rating | the quality of each item |
| bank-memory / Lean context | character count by script | whether the loaded text helps |
| bank-memory / Every platform | the same script run per platform source | features only one CLI has |
| curate / Captured | owner turns in later sessions | things never curated |
| curate / Good drafts | owner review decisions (`apply.json`) | notes written without review |
| curate / Survives | `CORRECTS` and `invalid_at:` written by the owner or another session | wrong notes not yet found |
| curate / Valuable | eval with and without the item | items with no eval case |
| curate / Reliable | run state and fix PRs | failures of the model provider, such as timeouts |
| curate / Cost per kept item | router or `status.json` cost | the value of each item |
| orchestrate / High quality | later fix PRs, owner rework requests | work that ends in no PR |
| orchestrate / Verified | test commands in the transcript, not the PR body | whether the tests cover enough |
| orchestrate / No bugs from the process | the owner's `catchable` mark | bugs caused by a wrong request |
| orchestrate / Consistency | PR template comparison, judged | task kinds run only once |
| orchestrate / Lower cost at kept quality | router DB, not the agent's estimate | cost outside 9router |
| orchestrate / Time | GitHub timestamps | time waiting on the owner's reply |
| orchestrate / Lean process | byte count in git | the quality of the skill text |
| orchestrate / Autonomy | the owner classing a sample of turns | turns outside orchestrate |
| orchestrate / Flexibility | stop reasons in R2, sample checked by the owner | stops the owner chose |
| orchestrate / High confidence | a judge on another model, sample checked by the owner | whether the evidence is true |

## Piece 3: the recorders

Most rows need no new code, only data that is kept.
Rows not marked `ready` share seven recorders; build them in the order of the policy.
R2 and R3 are also backfilled from kept data in step 2 of the policy.

| Id | Records | Serves | Smallest form |
|---|---|---|---|
| R1 | Transcripts kept past 30 days | every row reading transcripts | `cleanupPeriodDays: 100` in `~/.claude/settings.json` |
| R2 | One run record per orchestrate run | High quality, Consistency, Right requirement, Lower cost, Time, Autonomy, Flexibility | run id, item, kind, model, platform, request time, steps planned, stops with reasons, user decision points, verified head, PR, accepted on first delivery (yes or no) |
| R3 | Bank items used per session | Used, Worth its context, Right requirement, Valuable | a `bank items used:` section in the stub (stubs are kept in the bank) |
| R4 | Review time per curate draft | Good drafts | `shownAt` and `appliedAt` per draft in `apply.json` |
| R5 | Cause and harm fields | No bugs from the process, Not misled | `Cause: <path:line or PR n>` and `catchable: yes` or `no` on fix items (`docs/spec/practices/README.md` "Diagnosis"); `harm:` on `CORRECTS` lines |
| R6 | Weekly snapshot of gitignored and per-machine data | Followed, Lean context, Reliable, Cost per kept item, Used | one history file in the bank: guard counts per guard, `bank check` sizes, `runs.jsonl` rows, curate run summaries, per-run `findings.jsonl` counts by `severity` and `class`, learned-skill loads (subagent-only loads as `subLoads`) and misses per week from Claude Code and opencode v2 sessions (kind `skill-use`) |
| R7 | Research time per eval question | Faster | duration and token fields of the `claude -p` result kept in eval results |

Retention of each source, and what is lost without a recorder:

| Source | Kept | Evidence | Without a recorder |
|---|---|---|---|
| Claude Code transcripts | 100 days (owner 2026-11-15; default 30) | `cleanupPeriodDays` in `~/.claude/settings.json`; default `30` (code.claude.com settings reference) | every judge baseline older than 100 days |
| opencode sessions | until deleted by hand; only tool-output files are cleaned after 7 days | oldest session 2026-09-21 present on 2026-11-15 in `~/.local/share/opencode/opencode.db` | nothing, unless deleted by hand |
| Router DB `usageHistory` | not pruned; rows from 2026-10-16 | no `DELETE FROM usageHistory` in the 9router 0.5.119 bundle; only `requestDetails` is capped | nothing, unless 9router starts pruning |
| Curate run dirs | 30 days after failed or reviewed | `PRUNE_AFTER_MS` (`bin/entity/run-state.mjs:11`) | per-run cost, timing, drafts, findings (dropped items, accepted omissions) |
| `runs.jsonl` | gitignored, one machine | `.cache/.gitignore` | Reliable and cost history on disk loss |
| Guard signals | per machine; 30-day deletion settled, not built | `docs/spec/memory/guards.md` "Signal file" | Followed history |
| Bank history | forever | bank git | nothing |
| PR history | forever | GitHub | nothing |

The bank file `~/bank/.cache/cost/ledger.jsonl` was last written 2026-10-31 and no producer exists in this repo; the router DB replaces it as the cost source.
The `pi` adapter (`~/.pi/agent/sessions/`, active `2026-10-02`–`2026-11-21`, `2026-W40`–`2026-W47`) was removed after `2026-W47` (`2026-11`). Pre-removal periods (`<= 2026-W47` / `<= 2026-11`, and `knowledge-notes-unread-90d` while its 13-week rolling window overlaps `<= 2026-W47`) preserve `missing: ["pi"]` (or `"pi-split"` on `.claude-code` guard rows) so historical completeness is not rewritten on read; periods after `2026-W47` / `2026-11` omit it. Historical pi stubs (`# Log stub (pi ...)` or `/.pi/agent/sessions/` transcript paths) classify as `unknown` in `logPlatform()`, while pre-removal guard signals from pi UUIDs (`<= 2026-W47`) remain folded into `claude-code` in `signalPlatform()` and `audit/history.jsonl`.

## Piece 4: the policy and register

**Order.** Build in this order, each step ending in a check:

1. **Keep the data (R1, R6).** Without them, every later baseline loses its history; check: a transcript older than the 30-day default still exists, and the first snapshot row is in the bank.
2. **Take the script baselines.** Every row marked `ready`, `proxy` or `partial` whose baseline method starts with `script`; a `proxy` or `partial` row's number is labelled with the field it lacks; check: each number sits in the history file with its date and script.
   In the same step, backfill R2 and R3 from kept transcripts and PRs (run records for past orchestrate sessions; bank items read per session, injected rules excepted), so the rows that wait on them have past data; acceptance on first delivery stays a judge label.
3. **Add the cheap fields (R4, R5, R7).** They change one file each; check: the next curate run and the next fix item carry the field.
4. **Add the run record and used items (R2, R3).** They unlock the remaining cost and automation rows; check: one orchestrate run and one session carry them.
5. **Take the judge baselines.** Sampled, each with its stated sample size.

**Cadence.** Script rows re-measure weekly into the history file.
Judge rows re-audit every 8 weeks on a fresh sample.
A row whose number informed no decision in 8 weeks leaves the weekly run.

**Trigger.** The session-start hook starts the weekly re-measure when the last history row is older than 7 days, the way it starts curate today: `bank audit snapshot --due --bg` (window `audit.snapshot_days`).

**Where the numbers live.** The weekly rows live in one history file in the bank: `audit/history.jsonl`, written by `bank audit snapshot`; its kinds and row schemas are owned by `bin/entity/audit-kinds.mjs`; `bin/entity/audit-history.mjs` reads, appends and migrates.
Measures are registered in `bin/feature/audit/measures.mjs`, computed by `bank audit report` from the collected rows and forever loaders, and stored nowhere.
Collectors are files in `bin/feature/audit/collect/`.
`instruments.md` defines each measure id.
The Measure, Baseline and Bar cells of `docs/project-index.md` point at this spec for the measure and at the latest history row for the baseline.
Each bar the owner sets lands in this spec, in the row's part, with its date.

**Register.** Each audit doc ends with a findings table: one row per finding, with its impact, the owner's decision (accept, reject or defer), the date, and the backlog item for an accepted finding.
The agent presenting an audit asks for every decision before the session ends and records them in the same turn.

- **Accept:** the finding becomes a backlog item, named in the register row.
- **Reject:** the row records it; nothing follows.
- **Defer:** the finding becomes a backlog item in `status: todo` with `waits-on: <date or condition>` (`backlog add ... --waits-on ...`).

## Owner decisions

Answered 2026-11-15:

1. **Transcript retention (R1):** `cleanupPeriodDays: 100`.
2. **Bars:** not set; a separate session proposes a bar per row, and the owner approves each before that row's next measure.
   Until then every row shows its number and no verdict.
3. **Order:** the five steps stand; R2 and R3 are backfilled from kept data in step 2, and their forward recorders stay in step 4.
4. **Trigger:** the session-start hook.
5. **Scope:** this spec covers audits only; eval, diagnosis and design review have their own policy in `docs/spec/practices/README.md`.

## Worked if

At the first weekly re-measure after step 2, every row marked `ready`, `proxy` or `partial` whose baseline method starts with `script` has a dated number in the history file, and no new doc was written to make it true.

## Rejected

- **Audit by mechanism (waste share, spawn bands, retrieval hit rate) instead of by success line:** it covered three lines of 25 and left most quality and automation lines with no audit.
- **Baselines computed in this spec:** this spec sets direction; numbers come from scripts into the history file.
- **The bank cost ledger as cost source:** it stopped on 2026-10-31 and has no producer in this repo.
- **A separate scorecard doc:** the history file and the project-index cells hold the numbers; a second doc would restate them.
- **Keeping the settled definition in the bank:** the bank work layer is disposable; the spec lives in the repo next to the code that implements it.
