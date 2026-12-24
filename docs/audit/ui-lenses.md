# Audit: UI lenses and dashboard API

Behaviour contract for the `bank ui` Live and Audit dashboard lenses, freshness chip, and dashboard API endpoints moved from `docs/spec/memory/ui.md`.

## Terms

A **lens** is `Live` (current state, windows Today, 7 days, 2 weeks, 1 month) or `Audit` (ended periods); a **topic** is one of the eight rail entries in `docs/policies/dashboard-standards.md` § Structure.
A **window** is the `win` query value of a Live endpoint: `today`, `7d`, `2w` or `1m`.
The **freshness chip** is the header `#status-chip`: dirty and ahead state plus the age of the last audit snapshot and the last background curate run.

## Freshness chip and Run now

**Trigger/Input**: `GET /api/state` `freshness` (last snapshot time against `audit.snapshot_hours`, last curate time against `curate.freshness_days`, lock and running state).

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| `/api/state` | snapshot and curate older than their periods | `freshness.snapshot` and `freshness.curate` carry `lastAt` and `periodMs`; `#status-chip` gets `stale`, text `snap <age> ago` and `curate <age> ago`; the Live Overview `#p-ov-needs` panel lists both with `Run now` buttons | - |
| freshness state | fresh, stale, never run, running | chip text and Needs-you lines match the state (fresh, stale, never run, or running) | - |
| stale lock or running record | holder process gone | freshness and Needs-you still report the stale run | - |
| `Run now` | button clicked | `POST /api/run-bg?kind=<kind>` with `x-bank: 1`, then the view refreshes | - |
| `POST /api/run-bg` | `kind=curate` that cannot start | 409 `{ ok: false, kind, started: false, skipped: true, reason, message }` | missing `x-bank` header 403, a kind other than `snapshot` or `curate` 400 |

## Dashboard shell and Live lens

**Trigger/Input**: `#dash` or a `#live/<topic>` hash; window picker.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| dashboard view | open | 8-topic rail in standards order; `Live \| Audit` switch keeps the topic; each lens offers its own windows | - |
| dashboard view | open | lens switch on top of `.mon-rail`, window picker in `.mon-head` | - |
| Live Overview | open | Needs-you, since-you-last-looked, who-worked-when and each-area panels from `/api/live-overview` and `/api/live-cost` | - |
| Live Tasks | open | race track, idle workers, open PR CI and done-in-window from `/api/live-tasks?win=`; window picker offers Today and 7 days only | - |
| Live Workers | open | KPIs, Gantt, CLI liveness, silent exits, idle workers and the quota panel registered into the same screen | quota load failure shows an error state |
| Live Cost | open | KPI strip, burn chart with the running day hollow and dashed, CLI columns, collapsed item x role table | - |
| Live Rules | open or window changed | KPIs, guard chart, graphify use and finding kinds; refetches `/api/live-rules?win=` | - |
| Live Reliability | open | loads `/api/adapters`, `/api/orca-errors`, `/api/hook-latency` and `/api/error-kinds`; tool and adapter counts | `/api/error-kinds` failure shows dashes, never 0 |
| Live Bank | open or window changed | KPIs, Bank sync, Left behind and Log stub coverage; refetches `/api/live-bank` and `/api/check` | - |
| Live Curate | open or window changed | KPIs, current run pipeline, run funnel, batch time and last runs; refetches `/api/live-curate` | - |

## Audit lens

**Trigger/Input**: `#audit/<topic>`; period selector; `GET /api/audit-measures`, `GET /api/audit-measure?id=`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| Audit Overview or Tasks | open | share one `/api/audit-measures` cache; report card, movers, changes and tasks panels | - |
| Audit Workers, Cost, Rules or Reliability | open | KPIs, charts and gap tags per screen | - |
| Audit Rules | CLI filter changed | fetches measure results, KPI and stacked chart redraw for the CLI | - |
| Audit Reliability | open | loads `/api/orca-errors` into the error-kind stacked chart and table | load failure and empty state shown |
| Audit Bank or Curate | open | every topic panel; curate-cache breakdowns; empty measures drawn dashed | - |
| Audit Curate | period selector changed | retry, funnel and scope panels follow the period | - |

## Dashboard and sidebar API

**Trigger/Input**: `GET` requests from the views; `POST` with `x-bank: 1`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| `GET /api/live-cost?win=` | `today`, `7d`, `2w`, `1m` | JSON `{ win, rows, missing, now }` for that window | - |
| `GET /api/live-tasks?win=` | `7d` | JSON `{ win, now, byItem, merges }` for 7 days | any other `win` is `today` |
| `GET /api/live-workers`, `/api/live-overview`, `/api/live-rules`, `/api/live-bank` `?win=` | `today`, `7d`, `2w`, `1m` | JSON with that `win` and `now`; Bank carries `sync`, `leftovers`, `stubs`; Workers carries `dispatches` | an unknown `win` is `today` |
| `GET /api/live-curate?win=` | curate runs in the window | JSON with that `win` and `summary.runs`, `summary.accepted` | - |
| `GET /api/quota` | 9router or Orca absent | 200 `{ rows, errors }` | - |
| `GET /api/adapters` | normal | JSON `{ clis, events, matrix, errors, updatedAt }` | - |
| `GET /api/orca-errors` | normal | JSON `{ rows, byClass, total }`, newest first | - |
| `GET /api/hook-latency?win=` | normal | JSON `{ win, rows }` sorted by CLI then event | - |
| `GET /api/error-kinds?win=` | normal | JSON `{ win, tool, adapter }` for the window | - |
| `GET /api/audit-measures` | normal | kept measure results without dropped measures, plus cached merged PRs tagged `prompt` or `guard` | - |
| `GET /api/audit-measure?id=<measure id>` | valid measure id | JSON `{ results }` for that measure; consumed by Audit dashboard screens (`#audit/rules`) | unknown or missing id returns 400 |

## Reference

- `docs/audit/README.md`: audit command and snapshot contract.
- `docs/audit/instruments.md`: measure definitions and sources.
- `docs/policies/dashboard-standards.md`: dashboard structure, text, chart, colour and data rules.
- `docs/spec/memory/ui.md`: shared shell, Kanban, file management, trash and server security gates.
