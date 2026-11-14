# Audit framework spec

Status: draft for owner review (2026-11-14); nothing changes in code or the bank until the owner answers the decisions at the end.
On approval this file is the one definition of the audit practice and supersedes the two bank specs it was written from.
Source decision record: bank `work/luna-bank-framework/docs/2026-11-14-audit-topic-owner-proposal.md`.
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
2. A repeatable script reads the data and produces the number; a judge model labels only what a script cannot, on a stated sample.
3. Readers independent of the audited work read the evidence; the coordinating context holds only their reports.
4. One verdict per claim: justified, partial, or not; every verdict cites evidence.
5. Findings are ranked by impact; each carries a number and its proof.
6. Changes are recorded in a durable place: rule, guard, backlog item, or protocol edit.
7. The new baseline is written where the old one lives.

A line with a measure and no bar shows its number and no verdict.

Routing, when it is not an audit:

| Situation | Activity | Home |
|---|---|---|
| A bar can be named and a claim stated | Audit | this spec |
| No bar exists yet; a number is needed first | Eval | `eval/` |
| "Why does it keep failing" | Diagnosis | the diagnosing loop |
| "How should it work" | Design review | `settle-decision`, ADR |

## Piece 2: the audit set

One row per success line of `docs/goals.md`; the line's value tag decides its group.
Columns:

- **Claim:** the falsifiable sentence an audit judges.
- **Measure:** the number, as a formula.
- **Data:** where the evidence lives today.
- **Recorded:** `yes` (a script can compute it now), `partial` (a field is missing), `no` (needs a recorder from Piece 3, named by its id).
- **Baseline method:** how the first number is taken; `script` means no model, `judge` means a model labels a sample.

Shared data sources, named once:

- **Transcripts:** Claude Code session files under `~/.claude/projects/**` (subagents under `<session>/subagents/`); opencode in `~/.local/share/opencode/`; pi in `~/.pi/agent/sessions/`.
- **Router DB:** `~/.9router/db/data.sqlite`, table `usageHistory` (cost per request, rows from 2026-10-16), read by `tools/session-analysis/`.
- **PR history:** merged PRs and their bodies, read with `gh`.
- **Bank history:** the bank git repo: logs (`work/<p>/log/`, `log/archive/`), stubs, `backlog/done/`, `invalid_at:` fields, `CORRECTS` lines, curate commit bodies (`run:` commits), `curate/decisions.jsonl`.
- **Curate cache:** `~/bank/.cache/curate/<run>/` (`apply.json`, `drafts.json`, `status.json`, `roles.jsonl`) and `runs.jsonl`; gitignored.
- **Guard signals:** `~/bank/.cache/guards/<p>/<date>-<sid8>.jsonl` (`docs/spec/memory/guards.md` "Signal file"); per machine, gitignored.
- **Eval:** `eval/run.mjs` with the `--no-bank` control arm; results in gitignored `eval/results/`.

### Quality

| Line | Claim | Measure | Data | Recorded | Baseline method |
|---|---|---|---|---|---|
| orchestrate / High quality | A result meets the task's goal on first delivery | deliveries accepted with no rework / deliveries; proxy until R2 records acceptance: merged PRs with no fix PR on the same files within 14 days | PR history, `git log` file overlap, `backlog/done/` | partial: acceptance not recorded (R2) | script for the proxy over 30 days of merged PRs |
| orchestrate / Verified | No result is called done before a check on the final head; unchecked parts are named | PRs whose body names the suite, its result and the head it ran on, and lists what was not tested / orchestrate PRs | PR bodies; transcript test calls after the last commit | partial | script for test-after-last-commit, judge for the body, 20 PRs |
| orchestrate / No bugs from the process | Bugs found after merge that the process should have caught fall | catchable fix items / merged PRs, per month | `kind: fix` backlog items, fix PRs | no: needs R5 | judge triage of 30 days of fix PRs, then R5 forward |
| orchestrate / Consistency | The same task kind yields the same shape and quality on any model or platform, and the steps are known before the run | runs matching the kind's expected PR sections and steps / runs, split by model and platform, read beside High quality per split; runs whose plan named the steps before running / runs | transcripts calling orchestrate; PR bodies against `agent-skills/orchestration/pr/SKILL.md` | partial: kind, model, platform per run not recorded (R2) | script over 20 runs |
| bank-memory / No repeated mistakes | A mistake recorded in `Failures:` or `Lessons:` does not recur after its date | recurrences / recorded mistakes, per 100 later sessions | bank history logs and stubs | partial: no link from a later correction to the recorded mistake | script pulls dated mistakes, judge scans later stubs |
| bank-memory / Followed | A behaviour required every time holds in every session | violations / sessions, per guard or rule | guard signals; eval rule-compliance questions | partial: signals not synced, not aggregated (R6) | script over guard signals plus eval rule questions |
| bank-memory / Right requirement | A task needing business context the bank holds meets the requirement on first delivery | first-pass deliveries / deliveries whose task used bank context | transcripts, backlog Done lines | no: needs R2 and R3 | judge on 20 closed items: did the task use bank context, was the first delivery accepted |
| bank-memory / Not misled | No wrong result traces to a wrong or stale bank item | `CORRECTS` lines that caused a wrong result, per month | `CORRECTS` lines in bank history | partial: harm not recorded (R5) | script count of `CORRECTS`, judge labels harm on all |
| curate / Survives | The share of written content later corrected or invalidated falls | items with `invalid_at:` or a path-naming `CORRECTS` / items written by curate, per write month | bank history: curate `run:` commits, `invalid_at:`, `CORRECTS` | partial: some `CORRECTS` name no path | script over all curate commits |
| curate / Reliable | Runs complete without failure; the user fixes no pipeline bug | failed runs / ended runs by `class` and `step`; `fix:` PRs touching `bin/feature/curate/` per month | `runs.jsonl` (from 2026-11-12), `roles.jsonl`, PR history | yes, from 2026-11-12 | script over the last 30 run ends and 30 days of PRs |

### Cost

| Line | Claim | Measure | Data | Recorded | Baseline method |
|---|---|---|---|---|---|
| orchestrate / Lower cost at kept quality | Cost per deliverable falls while the quality lines hold | USD per merged PR, read only beside the same period's High quality and Verified rates; avoidable waste share of session cost as the diagnostic | router DB via `tools/session-analysis/session-analysis.mjs`, PR history | partial: no run-to-PR link (R2) | script over orchestrate sessions joined to their PRs |
| orchestrate / Time | Time from request to accepted result falls | median hours from the request to acceptance; proxy until R2 records the request time: PR `createdAt` to `mergedAt` | PR `createdAt`/`mergedAt`, transcript timestamps | partial: request time not recorded, backlog `created:` has the date only (R2) | script over all merged PRs |
| orchestrate / Lean process | Instructions orchestrate loads stay small and shrink while the quality lines hold | bytes of orchestrate skills loaded per run, read beside the same period's High quality and Verified rates | git history of `agent-skills/orchestration/` (skill at `agent-skills/orchestration/orchestrate/`); transcripts for skills loaded | yes | script: `wc -c` per commit |
| bank-memory / Faster | A bank-covered task takes less research time, checking the knowledge included, than without the bank | with-bank / no-bank median of research tool calls and seconds before the first answer or edit | eval with `--no-bank` | partial: results keep tool calls, not time (R7) | script on research tool calls now, time after R7; eval knowledge questions, `--repeat 3`, both arms |
| bank-memory / Worth its context | The share of bank items that help no task falls | items with no use in 90 days / items | per-session used items | no: needs R3 | script once R3 has 90 days |
| bank-memory / Lean context | Context loaded at session start stays within a ceiling | session-start chars per project, against `CONTEXT_WARN` (`bin/feature/context.mjs:21`) | `bank check` output | partial: current value only, no history (R6) | script: `bank check` per project |
| curate / Valuable | What curate writes helps an agent do a task, not only gets loaded | eval pass rate with the curated item minus without it, over curated items | eval cases built from curated items; per-session used items to pick them | no: needs R3 and eval cases | judge, eval on about 20 curated items, with and without each |
| curate / Cost per kept item | Cost per accepted rule or skill, and per surviving note, falls | run `costUsd` / (accepted rules and skills plus surviving notes) | `runs.jsonl`, `status.json`, `apply.json`, Survives result | partial: cost before 2026-11-12 only in run dirs not yet pruned | script joining `runs.jsonl` to curate commits |

### Automation

| Line | Claim | Measure | Data | Recorded | Baseline method |
|---|---|---|---|---|---|
| orchestrate / Autonomy | The user steps in only for decisions the process assigns | unassigned user turns / user turns, per run | transcripts; stub `user turns:` | partial: turns not classed (R2) | script splits runs, judge classes turns, 20 runs |
| orchestrate / Flexibility | Each kind of work runs through the one process without workarounds or unwanted stops | runs with an unwanted stop or workaround / runs, per kind | transcripts | no: stop reasons not recorded (R2) | judge on 20 runs |
| orchestrate / High confidence | Each claim in a result carries its evidence | cited claims / claims, sampled | PR bodies; bank reports | partial: text exists, not graded | judge on 20 PRs and 10 reports |
| curate / Captured | Something the user gave once is not given again in a later session | repeats / curated items | curate commit bodies, `claims-lesson.json`, later logs | partial: no repeat link | judge, 30 curated items against the next 30 days of logs |
| curate / Good drafts | The user's review time per draft falls and the accepted share rises | accepted / (accepted + declined + skipped); review seconds per draft | `apply.json`, `curate/decisions.jsonl`, curate commit bodies | partial: accept share yes, review time no (R4) | script for accept share; review time after R4 |

### Precondition

| Line | Claim | Measure | Data | Recorded | Baseline method |
|---|---|---|---|---|---|
| bank-memory / Used | Sessions use the rules, skills and notes that apply to their work | items used / items that applied, per session | transcripts (`Read`, `Skill`, `bank search` on bank paths); stub `files read:` | partial: injected rules leave no read trace (R3) | script over 30 days, judge decides which items applied |
| bank-memory / Every platform | Each bank-memory line holds on Claude Code, opencode and pi | each measure above, split by platform | transcripts of all three; readers in `bin/source/` | partial: eval runs on Claude Code only | rerun the line scripts per platform source |

## Piece 3: the recorders

Most rows need no new code, only data that is kept.
The rows marked `no` or `partial` share seven recorders; build them in the order of the policy.

| Id | Records | Serves | Smallest form |
|---|---|---|---|
| R1 | Transcripts kept past 30 days | every row reading transcripts | Raise `cleanupPeriodDays`, or copy transcripts weekly to a kept store |
| R2 | One run record per orchestrate run | High quality, Consistency, Right requirement, Lower cost, Time, Autonomy, Flexibility | run id, item, kind, model, platform, request time, steps planned, stops with reasons, user decision points, verified head, PR, accepted on first delivery (yes or no) |
| R3 | Bank items used per session | Used, Worth its context, Right requirement, Valuable | a `bank items used:` section in the stub (stubs are kept in the bank) |
| R4 | Review time per curate draft | Good drafts | `shownAt` and `appliedAt` per draft in `apply.json` |
| R5 | Cause and harm fields | No bugs from the process, Not misled | `Cause: PR <n>` and `catchable: yes|no` on fix items; `harm:` on `CORRECTS` lines |
| R6 | Weekly snapshot of gitignored and per-machine data | Followed, Lean context, Reliable, Cost per kept item | one history file in the bank: guard counts per guard, `bank check` sizes, `runs.jsonl` rows, curate run summaries |
| R7 | Research time per eval question | Faster | duration and token fields of the `claude -p` result kept in eval results |

Retention of each source, and what is lost without a recorder:

| Source | Kept | Evidence | Without a recorder |
|---|---|---|---|
| Claude Code transcripts | 30 days by default | `cleanupPeriodDays` default `30` (code.claude.com settings reference); unset in `~/.claude/settings.json` | every judge baseline older than 30 days |
| opencode, pi sessions | unverified | - | unverified |
| Router DB `usageHistory` | unverified; rows from 2026-10-16 | `sqlite3` row count | cost history, if 9router prunes |
| Curate run dirs | 30 days after failed or reviewed | `PRUNE_AFTER_MS` (`bin/entity/run-state.mjs:11`) | per-run cost, timing, drafts |
| `runs.jsonl` | gitignored, one machine | `.cache/.gitignore` | Reliable and cost history on disk loss |
| Guard signals | per machine; 30-day deletion settled, not built | `docs/spec/memory/guards.md` "Signal file" | Followed history |
| Bank history | forever | bank git | nothing |
| PR history | forever | GitHub | nothing |

The bank file `~/bank/.cache/cost/ledger.jsonl` was last written 2026-10-31 and no producer exists in this repo; the router DB replaces it as the cost source.

## Piece 4: the policy and register

**Order.** Build in this order, each step ending in a check:

1. **Keep the data (R1, R6).** Without them, every later baseline loses its history; check: a transcript older than 30 days still exists, and the first snapshot row is in the bank.
2. **Take the script baselines.** Every row whose method starts with `script` and whose data exists today: Reliable, Lean process, Survives, Good drafts accept share, Lean context, and the proxies of High quality and Time; a `partial` row's number is labelled with the field it lacks; check: each number sits in the history file with its date and script.
3. **Add the cheap fields (R4, R5, R7).** They change one file each; check: the next curate run and the next fix item carry the field.
4. **Add the run record and used items (R2, R3).** They unlock the remaining cost and automation rows; check: one orchestrate run and one session carry them.
5. **Take the judge baselines.** Sampled, each with its stated sample size.

**Cadence.** Script rows re-measure weekly into the history file.
Judge rows re-audit every 8 weeks on a fresh sample.
A row whose number informed no decision in 8 weeks leaves the weekly run.

**Trigger.** The session-start hook starts the weekly re-measure when the last history row is older than 7 days, the way it starts curate today.

**Where the numbers live.** The weekly rows live in one history file in the bank.
The Measure, Baseline and Bar cells of `docs/project-index.md` point at this spec for the measure and at the latest history row for the baseline.
Each bar the owner sets lands in this spec, in the row's part, with its date.

**Register.** Each audit doc ends with a findings table: one row per finding, with its impact, the owner's decision (accept, reject or defer), the date, and the backlog item for an accepted finding.
The agent presenting an audit asks for every decision before the session ends and records them in the same turn.

- **Accept:** the finding becomes a backlog item, named in the register row.
- **Reject:** the row records it; nothing follows.
- **Defer:** the finding becomes a backlog Todo line `<action> when <date>`; session start lists the ones due.

## Owner decisions

1. **Transcript retention (R1):** raise `cleanupPeriodDays` in `~/.claude/settings.json` (recommended: no code, keeps raw data for judge rows), or copy transcripts weekly to a kept store.
2. **Bars:** no row has a bar today; the owner sets bars per row before its first baseline is read, starting with the script rows of step 2.
   The earlier "avoidable waste below 15 percent" bar becomes the diagnostic bar of Lower cost, or is dropped.
3. **Order:** accept the five-step order, or move a row forward.
4. **Trigger:** the session-start hook (recommended, the curate-bg pattern), or the owner runs the re-measure by hand.
5. **Scope:** audits only, with routing to eval, diagnosis and design review (recommended), or all four defined here.

## Worked if

At the first weekly re-measure after step 2, every row marked `yes` or `partial` with a `script` method has a dated number in the history file, and no new doc was written to make it true.

## Rejected

- **Audit by mechanism (waste share, spawn bands, retrieval hit rate) instead of by success line:** it covered three lines of 25 and left most quality and automation lines with no audit.
- **Baselines computed in this spec:** this spec sets direction; numbers come from scripts into the history file.
- **The bank cost ledger as cost source:** it stopped on 2026-10-31 and has no producer in this repo.
- **A separate scorecard doc:** the history file and the project-index cells hold the numbers; a second doc would restate them.
- **Keeping the settled definition in the bank:** the bank work layer is disposable; the spec lives in the repo next to the code that implements it.
