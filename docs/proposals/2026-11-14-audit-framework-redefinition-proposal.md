# Audit framework redefinition (proposal, 2026-11-14)

Purpose: one definition of the audit practice in four pieces, for the owner to review; on approval it replaces the two audit specs.
Nothing changes before the owner approves it; the two specs stand until then.
Current text under review: repo `docs/spec/audit/README.md`, placed on main by the owner's order (2026-11-14); this file is the record copy and points there.
Decision that asked for it: `docs/proposals/2026-11-14-audit-topic-owner-proposal.md` (owner 2026-11-14): the audit topic has one owner, backlog item `standing-audit-practice`, and changes C1, C3, C4 and C5 of `docs/proposals/2026-11-14-system-improvement-proposal.md` move into it.
Inputs read: `docs/proposals/2026-11-14-audit-standard-spec.md`, `docs/proposals/2026-11-14-audit-inputs-spec.md`, `2026-11-14-orchestrate-vs-pstack-prep/2026-11-14-system-proposal-spec-check-report.md` (section 6 and the Control verdicts), the Control part of `docs/proposals/2026-11-14-system-improvement-proposal.md`, repo `docs/goals.md`, repo `docs/project-index.md`.
All bank paths are in `work/luna-bank-framework/docs/` unless a repo path is named.

## The four pieces

1. **The standard:** how one audit runs.
2. **The inputs:** what each part records, and where.
3. **The policy:** which parts are audited, how often, and what starts it.
4. **The register:** how each finding reaches a decision.

## Piece 1: the standard

Carried over from `docs/proposals/2026-11-14-audit-standard-spec.md`, unchanged in substance.

An audit verifies a stated claim against a bar with evidence, and ends in recorded changes.

Charter, filled before any data is read:

- **Claim:** one falsifiable sentence, the thing being judged.
- **Bar:** thresholds that decide pass or fail, frozen before any data is read, approved by the owner.
- **Data:** named paths of telemetry the audit will read.
- **Ground truth:** at least one source independent of the claim's author.
- **Baseline:** a prior measurement on the same instrument, or a comparison arm.
- **Out of scope:** what this audit will not judge.

Process:

1. Charter approved by the owner; the bar is the owner's call, never the auditor's.
2. Measurement by a repeatable script, never ad-hoc greps.
3. Evidence read by someone independent of the audited work (isolated readers; the coordinating context holds only their reports).
4. One verdict per claim: justified, partial, or not; every verdict cites evidence.
5. Findings ranked by impact; each carries a number and its proof.
6. Changes recorded in a durable place: rule, guard, backlog item, or protocol edit.
7. New baseline written where the old one lives.

Output contract, all four required: verdicts per claim, findings ranked by impact, recorded changes, new baseline.

Routing, when it is not an audit:

| Situation | Activity | Input | Output |
|---|---|---|---|
| A bar can be named and a claim stated | Audit | claim, bar, data, ground truth, baseline | verdict |
| No bar exists yet; need a number first | Eval | self-set bar plus measurement cases | measured rate |
| "Why does it keep failing" | Diagnosis | repeated symptom | root cause |
| "How should it work" | Design review | a design plus alternatives | decision or ADR |

Scope of this framework: it owns audits; the routing table sends the other three activities to homes that already exist (the eval harness, the diagnosing loop, `settle-decision`).
This is owner decision 1 below.

## Piece 2: the inputs

Five inputs, one set per part; an audit of a part runs only when all five exist at named paths.
The four domains of `docs/proposals/2026-11-14-audit-inputs-spec.md` fold into the three parts of repo `docs/goals.md`.

### Part: orchestrate

- **Claims it will judge:** avoidable waste below its bar; spawns run on their `pick-model` band; cost per deliverable within N times a single-agent run on the same task class.
- **Telemetry:** `tools/session-analysis/session-analysis.mjs` over `~/.claude/projects/**`, cost join from the 9router DB, the run record (instrument O2).
- **Ground truth:** merged PRs, `backlog/done/`, work docs.
- **Baseline:** one day, 2026-11-14, about $374 top sessions and 25-35 percent avoidable waste, in `backlog/session-cost-discipline.md` Notes.
- **To start:** a weekly re-measure on every orchestrate day; the spawn-band conformance count beside the cost totals; one single-agent comparison run of the same task class.

### Part: curate

- **Claims it will judge:** of notes written in a period, at most N percent are later corrected or invalidated; at most M percent of runs fail on pipeline bugs.
- **Bar:** the protocol's four rule conditions, the knowledge test, the log format rules (exists).
- **Telemetry:** curate run outputs (claims, drafts, `apply.json`), the run ledger, the curate history (instrument K6), `CORRECTS` lines, `invalid_at:` fields.
- **Baseline:** missing; the first monthly defect count is the baseline.
- **To start:** one log `Facts:` line per curate run (date, claims in, notes/rules out, failures); the monthly count of CORRECTS plus invalidations against notes written.

### Part: bank-memory

- **Claims it will judge:** retrieval hit rate at least H percent on the eval case set; reviewer verdicts flip in at most R percent of cases with rules injected versus not; no wrong result traces to a wrong or stale item.
- **Telemetry:** session transcripts (retrieval misses), guard signal files, the eval harness (instrument C7), `eval/search.mjs`.
- **Ground truth:** merged PRs, corrections, artifacts.
- **Baseline:** partial, rule eval 77 of 81 on 2026-10-24 (`eval/README.md` "Baseline"); no retrieval-in-sessions baseline.
- **To start:** one log `Facts:` line per retrieval miss (session guessed where a note should have been found), about 20 collected, then the hit definition, the eval set and the bar from that data; guard fires aggregated weekly, before the 30-day deletion of signal files.

### Where the numbers live

A bar named only in chat dies with the session.
Each bar lands in exactly one of: `protocol/` (behaviour spec), `rules/` (bank rule), or the part's section of this doc; the project overview points at it.
The Measure, Baseline and Bar cells of repo `docs/project-index.md` show each part's current numbers (owner decision record, 2026-11-14).
The weekly rows live in one history file in the bank; the cells point at the latest row (owner decision 5).

## Piece 3: the policy

Which parts and components are audited, how often, and what starts it.

**Trigger:** the session-start hook starts the weekly re-measure when the last row is older than 7 days, the way it starts curate today; nothing depends on the owner remembering.
The row fills every input of the part it re-measures and lists each part past its cadence.
The same trigger starts the audit when a part is past its cadence (owner decision 4).

**Coverage table** (cadences are proposals; owner decision 3):

| Part and component | Last audit | Proposed cadence |
|---|---|---|
| bank-memory / rules, skills, notes: form and truth | 2026-11-14, sampled | Every 8 weeks, sampled |
| bank-memory / start text and index | 2026-11-14 | Weekly, by the row |
| bank-memory / guards: fires | 2026-11-14, fires only | Weekly, by the row; effect when C6 lands |
| bank-memory / adapters and hooks | No eval for 7 of 8 hook events | Every 8 weeks |
| bank-memory / eval harness | Dry run only | Weekly live subset (instrument C7) |
| curate / runs and yield | No area report | Weekly, by the row |
| curate / verdict quality | 2026-11-02 skip audits, pre-fix | Every 8 weeks, as a re-audit (instrument K3) |
| orchestrate / gates and corrections | 2026-11-14, sampled | Weekly counts; labels monthly |
| orchestrate / cost over time | Added after the audit | Weekly, by the row |
| orchestrate / coordinator and Orca dispatch | Probes only | At the end of the O4 trial (owner question) |

**Growth limits:** a metric enters the weekly row only with the decision it informs named beside it; a metric that informed no decision in 8 weeks is dropped; the row holds the part's measures and one line per ceiling.

## Piece 4: the register

Each audit doc ends with a findings table: one row per finding - the finding, its impact, the owner's decision (accept, reject or defer), the date, and the backlog item for accepted findings.
The agent presenting an audit asks for every decision before the session ends, and records them in the same turn.
- **Accept:** the finding becomes a backlog item, named in the register row.
- **Reject:** the row records it; nothing follows.
- **Defer:** the finding becomes a dated follow-up, a backlog Todo line `<action> when <date>`; session start lists the ones due, and at most 10 dated follow-ups are open at once (`bin/entity/backlog.mjs` already reads ` when ` as a trigger).

## Retention

Auditable-in-future fails silently if records are pruned.
Keep: the 9router DB, Claude transcripts under `~/.claude/projects/`, bank correction records (`CORRECTS`, `invalid_at:`, `backlog/done/`), and the session-analysis totals.
Aggregate before deletion: guard signal files are deleted after 30 days (owner 2026-11-14, guards spec U2), so the weekly row counts them first.
Open: whether Claude Code deletes transcripts after 30 days by default (`cleanupPeriodDays` is unset; the oldest main transcript was 29 days old at the spec check); if it does, the owner picks what is copied and where.

## Instruments this framework reads but does not own

From `docs/proposals/2026-11-14-system-improvement-proposal.md`, each stays in its part and names the input it feeds:

- **C2** effect check per behaviour-changing PR - feeds the measure and baseline cells.
- **C6** guard fire outcome - feeds the guards input of bank-memory.
- **C7** eval history and weekly live subset - feeds the bank-memory eval baseline.
- **O2** orchestrate run record - feeds the orchestrate telemetry.
- **K6** curate history - feeds the curate telemetry.

## Owner decisions

1. **Scope:** audits only, with routing to the existing homes of eval, diagnosis and design review (recommended), or all four activities defined here.
2. **The orchestrate bar:** accept avoidable waste below 15 percent of session cost (the inputs spec states it; repo `docs/project-index.md` says the bar is missing, so one of the two is wrong today), or name another value now.
3. **The cadences** of the coverage table: accept as proposed, or change rows.
4. **The trigger:** the session-start hook starts the weekly re-measure when the last row is older than 7 days (recommended, the curate-bg pattern), or the owner runs it by hand.
5. **Where the weekly rows live:** one history file in the bank, with the project-index cells pointing at the latest row (recommended: no weekly repo commit), or the cells are edited weekly in the repo.
6. **Measures per success line:** this definition sets the mechanism - one measure, one baseline, one bar per success line of repo `docs/goals.md`, shown in the project-index cells - and the owner picks the measures when the sixth Todo of this item runs.

## Worked if

At the first weekly re-measure after the inputs start, every input of every part is filled at a named path with a baseline, and no new doc was written to make it true.
(the item's Intent, as a check)

## Rejected

- **A fifth piece for control:** the proposal's Control part is not a part of the framework (owner 2026-11-14); its measurement half is the project-index cells, its audit half is this definition.
- **All four activities in one framework:** each of eval, diagnosis and design review already has a standing home; defining them again here would give the same decision two owners.
- **A separate scorecard doc:** the weekly rows fill the parts' input table and the project-index cells; a second doc would restate them.

## Files

- Replaced on approval: `docs/proposals/2026-11-14-audit-standard-spec.md`, `docs/proposals/2026-11-14-audit-inputs-spec.md` (both this folder).
- Decision record: `docs/proposals/2026-11-14-audit-topic-owner-proposal.md`.
- Coverage verdicts behind the take-overs: `2026-11-14-orchestrate-vs-pstack-prep/2026-11-14-system-proposal-spec-check-report.md` sections 2 (Control) and 6.
- Source of the moved changes: `docs/proposals/2026-11-14-system-improvement-proposal.md` section 6 (Control).
- Backlog item: `backlog/standing-audit-practice.md`.
