# Audit

## Purpose

Audit serves `docs/goals.md` by measuring the framework's quality, cost, automation and preconditions against its success lines.

## Terms

Shared terms are in `prompts/protocol/glossary.md`.
- **Audit**: a check of a claim against a user-set bar using evidence.
- **Snapshot**: collected source rows and a snapshot marker in the bank's audit history.
- **Measure**: a computation over named fields and a stated population; its definition and limitations are in [instruments](instruments.md).
- **Bar**: the value the user sets before reading the data; without a bar, show the number without a verdict.

## Owners

- `prompts/skills/audit/audit-knowledge/SKILL.md`: knowledge audit questions and procedure.
- [Instruments](instruments.md): measures, sources, baseline methods and proposed audit set.
- `docs/spec/practices/README.md`: eval, diagnosis and design review.
- `tools/dashboard-recompute/dashboard-recompute.mjs`: recomputes dashboard figures from the stored bank data (history, ledger, run log, transcripts, GitHub) with code that shares nothing with the dashboard, and prints `verified`, `wrong` or `unverifiable` per check with the dashboard and recomputed figures.

## Interfaces

- **Inputs**: bank history, curate run records, guard signals, session and cost records, eval results, repository history and merged PRs; available fields and limitations are in [instruments](instruments.md).
- **Writes**: `audit/history.jsonl` in the bank contains source and snapshot rows; reports compute measures on read; `bank ui` Audit lens renders them.
- **Consumers**: the user reads reports and decides bars and findings; a session-start adapter requests a due background snapshot.

## Steps

### 1. Collect a snapshot

**Trigger/Input**: `bank audit snapshot [--due] [--bg]`; bank, source records and prior history.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| source records | normal | append collected source rows and a snapshot marker; repeat collection does not append duplicate rows | - | test: bin/feature/audit/audit-snapshot.test.mjs "audit snapshot: a run dir with only apply.json, drafts.json and committed.txt still yields a row; a rerun adds nothing" |
| source records | claude-code session already has rows of a collector's kind in history | the `session-cost`, `session-idle`, `compactions` and `hook-latency` collectors skip that transcript without reading it (the skip derives from history only, no cache file); deleting a kind's rows re-collects them on the next run; `hook-latency` still rescans sessions with no bank hook samples | - | test: bin/feature/audit/audit-session-telemetry.test.mjs "telemetry collectors skip claude-code sessions their kind already has in history, even for unwritten agents or hook events"; bin/feature/audit/audit-session-cost.test.mjs "session-cost collector skips claude-code sessions its kind already has in history, even for an unwritten agent" |
| source records | an ended week holds `session-cost` rows | the `context-turns` collector writes one row per session for the `audit.context_turns_top_count` costliest sessions of each week (context tokens of every model call and the call index of each compaction, all three CLIs); a repeat run writes nothing new and a session whose transcript is gone gets no row | - | test: bin/feature/audit/collect/context-turns.test.mjs "context-turns collect(): per week the top N session roots by their own cost get one row per CLI with the context of every call and the call index of each compaction"; bin/feature/audit/collect/context-turns.test.mjs "context-turns collect(): a re-run writes nothing new, and a larger N adds only the sessions it newly reaches" |
| `--due` | last snapshot is fresh | print not due, exit 0; history unchanged | retry when due | test: bin/feature/audit/audit-snapshot.test.mjs "audit snapshot --due: skips when the last snapshot is fresh, runs when it is older than audit.snapshot_hours" |
| `--due --bg` | snapshot due and `audit.bg_snapshot` is `on` (default; 16h freshness via `audit.snapshot_hours`) | start a detached snapshot with no model from SessionStart hooks (`hooks/hooks.json`, `adapters/opencode/bank.js`, `adapters/agy/bank.mjs`), exit 0 | background errors are not shown to the session | test: bin/feature/audit/audit-snapshot.test.mjs "audit snapshot --due --bg: a due bank starts a detached child that writes rows" |
| `--bg` | the session is a worker role (Orca bot home or terminal handle mapped to a worker) | exit 0, no snapshot starts, history unchanged; a main-role session still starts it | - | test: bin/feature/audit/audit-snapshot.test.mjs "audit snapshot --due --bg: a worker-role bot home starts no snapshot; a dispatcher bot home does" |
| `--bg` | `audit.bg_snapshot` is `off` | exit 0, no snapshot starts, history unchanged; a foreground snapshot still runs | - | test: bin/feature/audit/audit-snapshot.test.mjs "audit snapshot --due --bg: audit.bg_snapshot defaults on (16h freshness); off starts no snapshot while foreground still runs" |
| daily repeat | snapshots on consecutive days in the same week | `snapshot`, `context-size` and `rule-skill-stock` key by day so daily runs record fresh rows; `role-invariants` skips the open week so no partial mid-session row is frozen | - | test: bin/feature/audit/audit-snapshot.test.mjs "audit snapshot: runs on consecutive days of one week each record fresh snapshot, context-size and rule-skill-stock rows"; bin/feature/audit/collect/role-invariants.test.mjs "role-invariants collector walks mapped transcripts, normalizes, runs role checks, skips the open week, and skips history duplicates" |
| bank | missing | foreground prints an error and exits 1; background exits 0 silently | no snapshot; restore the bank and retry | test: bin/feature/audit/audit-snapshot.test.mjs "audit snapshot: missing bank errors and exits 1 in foreground, exits 0 silently under --bg" |
| snapshot lock | held | foreground reports the lock and exits 1 | no second snapshot; retry after the lock clears | test: bin/feature/audit/audit-snapshot.test.mjs "audit snapshot: a held lock refuses a second snapshot; no bank exits 0 under --bg" |
| one collector | fails | other collectors continue; snapshot marker records a partial run; foreground reports the failure and exits 0 | failed source is missing; retry collection | test: bin/feature/audit/audit-snapshot.test.mjs "audit snapshot: one failing collector lets others continue, marks snapshot partial, reports failure on stderr and exits 0" |
| snapshot | other failure | foreground reports the error and exits 1; background exits 0 | earlier writes may remain; retry after repair | test: bin/feature/audit/audit-snapshot.test.mjs "audit snapshot: unexpected snapshot failure reports error and exits 1 in foreground, exits 0 silently under --bg" |

### 2. Read a report

**Trigger/Input**: `bank audit report [--id x] [--all] [--json] [--offline] | --pr <n> [--json]`; snapshot history and available source data.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| measures | normal | print the newest period per measure family, with value, sample size, unit and missing data; `--all` includes earlier periods | - | test: bin/feature/audit/report.test.mjs "audit report prints newest period per measure family by default and includes earlier periods with --all" |
| `--id` | missing value or unknown measure | usage or unknown-id error on stderr, exit 2 | no report; retry with a known id | test: bin/feature/audit/report.test.mjs "audit report --id: missing value or unknown measure prints error to stderr and exits 2" |
| `--offline` | a measure requires merged PRs | skip that measure and name it; other measures run | retry without `--offline` when PR data is available | test: bin/feature/audit/forever.test.mjs "offline skips and names measures requiring merged PRs while other measures still run"; bin/feature/audit/report.test.mjs "text report --offline names each skipped measure on stderr and still prints the other measures" |
| `--json --offline` | measures skipped | JSON includes results and skipped measure ids, exit 0 | skipped measures have no result | test: bin/feature/audit/report.test.mjs "JSON report names offline skipped measures" |
| source loader | fails | report an error for its measure; continue other measures | repair the source and rerun | test: bin/feature/audit/forever.test.mjs "loader failure is reported for its measure without stopping other measures" |
| several measures | share a forever loader | the loader runs once per report run; every measure reads the same value | - | test: bin/feature/audit/forever.test.mjs "a forever loader runs once per report run and every measure reads the same value" |
| merged PRs loader | the repo's cache file `.cache/audit/gh-merged-prs-<repo hash>.json` (one per repo root) younger than `gh.merged_prs_cache_ttl_ms` | serve the cached PRs without calling `gh`; a failed live fetch falls back to the stale cache | delete the repo's cache file to force a refetch | test: bin/feature/audit/forever.test.mjs "cachedPrs: fresh cache skips the fetch, stale refetches, failed fetch falls back to the stale cache, corrupt cache refetches" |
| history row | malformed or invalid | warn on stderr for malformed lines and skip the bad row | valid rows remain available; repair the source and rerun | test: bin/feature/audit/report.test.mjs "audit report skips malformed and schema-invalid history rows while keeping valid rows" |
| change impact (`--pr <n>`) | merged or unmerged PR | print PR metadata, change type, ledger item/CLI/sessions, item kind, target measure ended before/after periods (excluding merge period) with `n` (or `no dated series`), session cost per platform, same-period PRs (read through the merged-PRs cache; `--offline` names them missing), and fix items citing the PR; missing fields are named | invalid `--pr` or `--pr` with `--id`/`--all` prints usage on stderr and exits 2 | test: bin/feature/audit/pr-impact.test.mjs "full happy path: prints all fields, before/after series around merge, session costs, same-period PRs, and citing fix items" |

### 3. Record an audit

**Trigger/Input**: an audit question, its measure, evidence and user-set bar.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| charter | normal: the user approves the claim, bar, data, independent ground truth, baseline and exclusions before data is read | compute the measure, present a verdict with evidence and record each finding's impact and user decision | - | none |
| finding | accepted, rejected or deferred | record the decision and date; accepted and deferred findings get a backlog item | - | none |
| measure | no approved bar | show its number without a verdict | user may set a bar before the next measurement | test: bin/feature/audit/report.test.mjs "audit report without a user-set bar shows each measure number with no pass or fail verdict" |

## Invariants

| Behaviour | Proven by |
|---|---|
| Snapshot collection does not append the same source row again. | test: bin/feature/audit/audit-snapshot.test.mjs "audit snapshot: a run dir with only apply.json, drafts.json and committed.txt still yields a row; a rerun adds nothing" |
| A torn history line does not prevent reading the next complete row. | test: bin/feature/audit/audit-snapshot.test.mjs "audit history: a torn last line is skipped by the reader and does not swallow the next row" |
| A measure without a user-set bar has no pass or fail verdict. | test: bin/feature/audit/report.test.mjs "audit report without a user-set bar shows each measure number with no pass or fail verdict" |
| Test-run week collector writes one row per day and counts flakes only on the same clean commit head within the day. | test: bin/feature/audit/collect/test-run-week.test.mjs "test-run-week: one row per day of an ended week, skips the current week, and detects flakyHeads only on the same clean head within the day" |
| Test-run week collector records the day's maximum orphan-process count (not the sum) and omits it for a day no run measured. | test: bin/feature/audit/collect/test-run-week.test.mjs "test-run-week: orphansMax is the max of the day records that carry orphans, and absent when none does" |
| A curate-run row carries claims, drafts by kind and accepted items by kind and scope from the run dir, and nulls for a ledger-only run. | test: bin/feature/audit/collect/curate-run.test.mjs "a run dir carries claims, drafts by kind and accepted items by kind and scope; a ledger-only run carries nulls" |
| A curate-role row is filed under the day its run ended. | test: bin/feature/audit/collect/curate-role.test.mjs "each row is filed under the day its run ended, from the ledger, else the day the run id says it started" |
| A stored curate-role row moves to its run's end day by the snapshot migration. | test: bin/feature/audit/curate-run-day-migrate.test.mjs "a stored curate-role row filed under its write day moves to the day its run ended and stays a valid v1 row" |
| A stored v3 curate-run row whose run dir still exists is re-filed as v4 with the dir fields by the snapshot migration; a ledger-only row stays v3. | test: bin/feature/audit/curate-run-v4-migrate.test.mjs "a stored v3 curate-run row whose run dir exists is re-filed as v4 with the dir fields and its stored identity kept" |

## Reference

- `docs/map.md`: audit data and code map.
- `docs/proposals/2026-11-16-audit-snapshot-topic-measures.md`: snapshot measure decisions.
- [Instruments](instruments.md): measure definitions, proposed baseline methods.
- [UI](../memory/ui.md): Audit lens screens, freshness chip and `Run now` rows.

## Open

### Code versus intent

- None identified.

### Undecided

- Instruments spec settled 2026-11-27 (owner reviewed it). Bars remain unset: out of scope, owner decision.
- Background triggers settled 2026-12-07 (LBF-124): `audit snapshot --due --bg` (daily at the time, no model, `audit.bg_snapshot` default `on` — cadence is now 16h freshness via `audit.snapshot_hours`) and `curate-bg --quiet` keep their SessionStart hook triggers on every CLI; no cron or Orca automation; `bank ui` shows last snapshot and curate run in the freshness chip, raises a Needs-you line when either is older than its period, and offers Run now (`POST /api/run-bg`).
