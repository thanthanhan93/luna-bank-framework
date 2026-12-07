# Monitoring dashboard: Live and Audit lenses in bank ui

Date: 2026-12-08
Owner: than.an
Item: LBF-120 `lbf-120-live-monitoring-view`
Mock: `~/bank/work/luna-bank-framework/docs/2026-12-06-live-monitoring-dashboard/2026-12-08-live-monitoring-dashboard-mock-v9.html` (mocks v1–v8 and the panel inventory in the same folder are history).
Standard: `docs/policies/dashboard-standards.md` owns the layout, chart, colour and data rules; this proposal holds the design decisions and the work split.

## Problem

The owner has no single place to see what the agent system is doing now or whether last week went better.
The audit dashboard (`tools/audit-dashboard/`, a static HTML file regenerated on demand) shows 58 weekly measures grouped by source, with long captions and one-colour charts; it has no live view.
Live questions (which item is stuck, which worker went silent, which hook stopped firing, what needs the owner) are answered today by reading Orca, the ledger and transcripts by hand.
The owner often breaks CLI adapter code (claude, opencode, agy) and has no monitoring for it: guard signals carry no `cli` field (`bin/entity/guard-signal.mjs:11`) and adapter `console.error` output is not stored.

## Decisions settled by the owner (2026-12-07)

- **Two lenses, eight topics:** Live (current state, windows Today / 7 days / 2 weeks / 1 month) and Audit (ended periods, Daily / Weekly / Monthly) over Overview, Tasks, Workers, Cost, Rules, Reliability, Bank, Curate.
- **Snapshot runs daily;** data stays on this machine.
- **LLM-as-judge is disabled;** its code stays unused; rule checks come from code invariants, tests and policies.
- **Pulse / system map dropped;** Overview kept as the highlights screen.
- **Cost on Live stays visible,** drawn as planned until live cost data (G1) exists.
- **Tasks Live is a race track by phase,** loops drawn as marks inside phase cells; the per-item time swimlane opens in a drawer.
- **Dropped measures:** the 4 judge measures (`verified-body-complete`, `consistency-run-kind-share`, `unwanted-stop-or-workaround-share`, `autonomy-turn-class-share`), `tokens-by-role-week`, `knowledge-summary-defects-share`, `curate-finding-share-by-kind` (owner 2026-12-07); `guard-pass-fail-and-top-5`, `recorded-mistakes`, `corrects-lines-per-month` (owner 2026-12-08, see Rejected).
- **Every other measure stays:** 48 of the 58 in `tools/audit-dashboard/collect.mjs`. Mock v9 draws 45 of them; the Audit lens item adds `orchestrate-prompt-bytes` (Bank KPI tile beside Session-start context), `curate-omissions-per-run` (Curate card) and `curate-usd-per-kept-item` (Curate KPI tile).
- **Background runs keep their hook triggers:** audit snapshot runs no model; curate-bg keeps its hook and gate (owner 2026-12-07); bank ui shows the last run of each and offers Run now when one is missed.

## Design by topic

| Topic | Live answers | Audit answers |
|---|---|---|
| Overview | What needs me, what changed since I last looked, which area is unhealthy, who worked when | Report card per topic, biggest wins and regressions, did my last prompt/guard PRs help |
| Tasks | Which phase each item is in, review/CI loops, stuck items, open PRs and merge gate, done in window | Merges and time to merge, first-pass review approval, fix PRs per merged PR, owner turns per run, CI rounds |
| Workers | Session Gantt by item with context fill, liveness by CLI, idle worker age, silent exits, quota | Sessions by CLI and role, unit minutes by role, compactions by role, idle time by role and cache cost of waits |
| Cost | Burn rate, cost by CLI, item × role, per merged PR, cache saving (USD / tokens) | Weekly cost, per merged PR, by CLI, role, model, project, item; cache; subagent share |
| Rules | Invariants by role or by protocol topic, violation feed, guard fire rate against runs | Violations by role and topic, invariant precision, guard blocks and injects, reviewer finding kinds |
| Reliability | Hooks firing per CLI with expected traces, adapter errors, hook latency, errors by kind, failing tests | Adapter fix-commit rate, tool errors, silent exits, role-map misses, hook latency, flaky tests |
| Bank | Bank sync, left-behind worktrees/claims/branches, log stub coverage | Session-start context, rule/skill stock and cleanup, reads, search calls and zero hits, skill misses, never-loaded skills, notes never read |
| Curate | Current run, run funnel, batch time, last runs | Failure classes, run time manual vs automatic, kept share and kept vs declined by layer, funnel, accepted scope, fix PRs, cost per run and per kept item, retry money and role cost |

Measured on 2026-12-07, inputs for new panels:
- Claude transcripts record `durationMs` per hook run; 7 days in this project: bank `SessionStart` hook p50 5.1 s, p95 5.4 s (n 477); bank `PostToolUse` p50 161 ms, p95 977 ms.
- Gaps between two assistant turns of one Claude session versus the next turn's `cache_creation_input_tokens`: under 5 min 2.7k tokens on average, 5–60 min 25k, over 60 min 74k.
- Ledger review verdicts exist (`bin/feature/ledger-hook.mjs:358-372`); first-pass approval W48 65.6% (42/64), W49 56.0% (65/116).
- Compactions: Claude transcripts carry `compact_boundary` with pre/post tokens; opencode has a `compaction` hook (`adapters/opencode/bank.js:362`); agy has none.
- Invariants exist for lead (L1–L11), dispatcher (D1–D3, D5, D6, D8–D11) and brainstormer (B1–B3, B5–B7) in `bin/feature/audit/role-invariants.mjs:745,1139,1347`; none for implementer, reviewer or the memory protocol.

## Data defects to fix before grading

- `backlog-throughput-and-merge-time` counts every ledger `merge`, including `merge origin/main` (242 vs 122 real merges in W49): `bin/feature/audit/measure/backlog-throughput-and-merge-time.mjs:23`.
- `curate-usd-burned` sums failed runs only; rename to money lost on failed runs: `curate-usd-burned.mjs:1`.
- `curate-accept-share` and `curate-usd-per-kept-item` use all history: `curate-accept-share.mjs:32`.
- `curate-omissions-per-run` uses the last 30 runs, not a period: `curate-omissions-per-run.mjs:20`.
- `orchestrate-usd-per-run` headlines the running week (reviewer finding, not yet verified).
- Silent exits count running dispatches: `unit-minutes-by-role.mjs:10-31`.
- `role-invariants` writes the open week; its row key has no week: `audit-kinds.mjs:104`.
- Daily snapshot: collectors whose row key has no date must not freeze a partial mid-session row.

## Gaps (data not collected yet)

G1 live tokens and cost per session; G2 CI status per PR; G4 role and item attribution in the ledger; G5 live tool calls and errors; G6 main-session start/end; G7 context fill and compactions (partly available, see above); G8 account quota; G9 hook latency for opencode and agy; G10 local test results; G11 reviewer finding kinds; G12 Orca runtime errors; adapter monitoring: `cli` on guard signals, adapter errors as signals, expected-trace check per CLI.

## Work split

LBF-120 is the parent; each child lands its own PR (backlog `work/luna-bank-framework/backlog/`).

| Item | Scope | Waits on |
|---|---|---|
| LBF-124 Background run triggers and freshness | Daily snapshot from hooks, partial-row check, curate-bg hook kept, freshness chip, missed-run Needs-you line and Run now | none |
| LBF-130 Audit measure defects fix | The data defects above, judge off, the 10 dropped measures removed | none |
| LBF-131 Dashboard UI shell | Lens switch, rail, windows, KPI strip, chart engine, (i) popovers, per the standard | none |
| LBF-132 Audit lens in shell | Every kept measure in its topic, Bank and Curate breakdowns, Report card | LBF-130, LBF-131 |
| LBF-133 Live lens existing data | Overview, Tasks, Workers, Rules, Bank, Curate on data written today | LBF-131 |
| LBF-134 Audit measures from existing data | First-pass review, idle time by role, compactions by role, hook latency, adapter fix-commit rate, cost by CLI and per merged PR | none |
| LBF-135 Invariant topics and precision | Protocol topic label per invariant, precision sample | none |
| LBF-136 CLI adapter monitoring | `cli` on guard signals, adapter errors as signals, CLI x hook-event matrix | none |
| LBF-137..LBF-142 | Gaps G4, G1, G2, G5, G8, G10 (G4 first) | none |
| LBF-143..LBF-145 (triage) | Gaps G9, G11, G12 | owner |

## Rejected

- **Pulse / system map:** carried no decision (owner 2026-12-07).
- **Time-axis swimlane as the main Tasks view:** items run for days, a time axis compresses them; it stays in the item drawer.
- **LLM-as-judge measures:** cost without matching value (owner 2026-12-07).
- **`guard-pass-fail-and-top-5`:** its pass/fail reads the guard signal `result` field, which no guard writes (0 of 839,810 signals in the bank cache, 2026-12-07); its top 5 repeats the Rules per-guard fires, blocks and injects table (owner 2026-12-08).
- **`recorded-mistakes`, `corrects-lines-per-month`:** a count of logged `Failures:`/`Lessons:` or `CORRECTS` lines rises with diligence as much as with mistakes, so it has no good direction; `CORRECTS` lines are too sparse to trend (owner 2026-12-08).

ADR: not needed now; the decisions are reversible UI and measure choices recorded here and in the standard.

Status: accepted 2026-12-08 (owner settled mock v9).
