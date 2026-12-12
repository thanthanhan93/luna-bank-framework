# Memory: bank ui views

## Purpose

The `bank ui` browser views serve `docs/goals.md` "bank-memory" by showing the bank, its work and the Live and Audit dashboards to the owner, and by keeping each view choice across reloads.

## Terms

A **lens** is `Live` (current state, windows Today, 7 days, 2 weeks, 1 month) or `Audit` (ended periods); a **topic** is one of the eight rail entries in `docs/policies/dashboard-standards.md` § Structure.
A **window** is the `win` query value of a Live endpoint: `today`, `7d`, `2w` or `1m`.
The **freshness chip** is the header `#status-chip`: dirty and ahead state plus the age of the last audit snapshot and the last background curate run.

## Owners

- [Memory README](README.md) § 11 UI owns the server, its security gates (loopback `Host`, `x-bank: 1` on mutations), file list, delete, trash, commit, Kanban board drag and tag routes.
- `docs/policies/dashboard-standards.md` owns dashboard structure, text, chart, colour and data rules.
- `docs/map/bank-ui.md` owns the module layout and where to change what.

## Interfaces

- **User**: `bank ui`, then the browser at `http://127.0.0.1:<port>/`.
- **Server**: `bin/feature/live/serve.mjs` routes; JSON endpoints below.
- **Views**: `bin/feature/ui/main.mjs` wires `bin/feature/ui/views/*.mjs` and `bin/feature/ui/views/kanban/*.mjs`.

## Steps

### 1. Shell, theme and persistence

**Trigger/Input**: page load or a hash change; browser `localStorage`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| theme picker | nothing stored | `data-theme="indigo"`; the popover lists `indigo`, `light`, `dark`, `terminal`, opens on the button, closes on a second click or an outside click | - | test: bin/feature/live/serve.test.mjs "ui: theme picker defaults to indigo, switches and persists via localStorage, and toggles popover on button and outside click" |
| theme picker | a theme clicked | `data-theme` switches, `bank-ui-theme` holds it, the entry is marked `on` | - | test: bin/feature/live/serve.test.mjs "ui: theme picker defaults to indigo, switches and persists via localStorage, and toggles popover on button and outside click" |
| left panel `#l` | `#dash`, `#kanban`, `#config` or `#trash` | panel auto-collapses; a toggle there is temporary, survives a same-view reload and is never stored | - | test: bin/feature/live/serve.test.mjs "ui: left panel auto-collapses on kanban/trash without persisting toggle and keeps state on same-view reload" |
| left panel `#l` | toggle on `#files` | `bank-ui-panel:<bank>` stores `collapsed`; `#files` reopens in that state | - | test: bin/feature/live/serve.test.mjs "ui: left panel auto-collapses on kanban/trash without persisting toggle and keeps state on same-view reload" |
| Files filters | `bank-ui-filters:<bank>` stored | search, sort and switches restore; a stored `kanban` kind resets to all and is rewritten empty | - | test: bin/feature/live/serve.test.mjs "ui: restoreFilters resets stale kanban kind in localStorage to empty" |
| Kanban board | `kanbanState` changed | saved per bank by `saveKanbanState` and restored by `restoreKanbanState`; a repeat restore on the same bank is ignored | - | test: bin/feature/ui/views/kanban/board.test.mjs "saveKanbanState and restoreKanbanState persist per bank and ignore repeat restore on same bank" |

### 2. Freshness chip and Run now

**Trigger/Input**: `GET /api/state` `freshness` (`lastSnapshotAt()` against `audit.snapshot_hours`, `lastCurateAt()` against `curate.freshness_days`, lock and running state).

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| `/api/state` | snapshot and curate older than their periods | `freshness.snapshot` and `freshness.curate` carry `lastAt` and `periodMs`; `#status-chip` gets `stale`, text `snap <age> ago` and `curate <age> ago`; the Live Overview `#p-ov-needs` panel lists both with `Run now` buttons | - | test: bin/feature/live/serve.test.mjs "api & ui: freshness chip, Needs-you card, and POST /api/run-bg" |
| freshness state | fresh, stale, never run, running | `freshnessState`, `freshnessChipText` and `needsYouLines` give the matching chip text and Needs-you lines | - | test: bin/feature/ui/core/dashboard.test.mjs "freshnessState, freshnessChipText, and needsYouLines reflect fresh, stale, never, and running states" |
| stale lock or running record | holder process gone | freshness and Needs-you still report the stale run | - | test: bin/feature/live/serve.test.mjs "api: orphaned locks and stale running records do not suppress Needs-you or freshness" |
| `Run now` | button clicked | `POST /api/run-bg?kind=<kind>` with `x-bank: 1`, then the view's `onRunStarted` refresh | - | test: bin/feature/ui/views/dashboard.test.mjs "dash wires Run now buttons in Needs-you panel to POST /api/run-bg and onRunStarted" |
| `POST /api/run-bg` | `kind=curate` that cannot start | 409 `{ ok: false, kind, started: false, skipped: true, reason, message }` | missing `x-bank` header 403, a kind other than `snapshot` or `curate` 400 | test: bin/feature/live/serve.test.mjs "api & ui: freshness chip, Needs-you card, and POST /api/run-bg" |

### 3. Dashboard shell and Live lens

**Trigger/Input**: `#dash` or a `#live/<topic>` hash; window picker.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| `dashboard.mjs` | open | 8-topic rail in standards order; `Live \| Audit` switch keeps the topic; each lens offers its own windows | - | test: bin/feature/ui/views/dashboard.test.mjs "dashboard shell renders 8-topic rail, Live\|Audit lens switch preserving topic, and lens-specific windows" |
| `dashboard.mjs` | open | lens switch on top of `.mon-rail`, window picker in `.mon-head` | - | test: bin/feature/ui/views/dashboard.test.mjs "dash places Live/Audit on top of .mon-rail, window picker in .mon-head, and omits .mon-top and old stat cards" |
| `live-overview.mjs` | Live Overview | Needs-you, since-you-last-looked, who-worked-when and each-area panels from `/api/live-overview`, `/api/live-cost` and `/api/questions` | - | test: bin/feature/ui/views/live-overview.test.mjs "live overview screen renders needs-you, since-you-last-looked, who-worked-when, and each-area panels" |
| `live-tasks.mjs` | Live Tasks | race track, idle workers, open PR CI and done-in-window from `/api/live-tasks?win=`; window picker offers Today and 7 days only | - | test: bin/feature/ui/views/live-tasks.test.mjs "live tasks screen renders race track, idle workers with ch min-widths, open PR CI, and done in window", bin/feature/ui/views/dashboard.test.mjs "live tasks screen clamps window selector to Today and 7 days" |
| `live-workers.mjs`, `live-quota.mjs` | Live Workers | KPIs, Gantt, CLI liveness, silent exits, idle workers and the quota panel registered into the same screen | quota load failure shows an error state | test: bin/feature/ui/views/live-workers.test.mjs "live workers screen renders KPIs, Gantt with G7 column, CLI liveness, silent exits, idle workers, and quota", bin/feature/ui/views/live-quota.test.mjs "live-quota renders error state when ui.api fails" |
| `live-cost.mjs` | Live Cost | KPI strip, burn chart with the running day hollow and dashed, CLI columns, collapsed item x role table | - | test: bin/feature/ui/views/dashboard.test.mjs "live:cost renders KPI strip, burn chart with running day hollow/dashed, CLI columns, collapsed item x role table, and Today/7d windows" |
| `live-rules.mjs` | Live Rules, window changed | KPIs, invariants by role, violation feed, guard chart and finding kinds; refetches `/api/live-rules?win=` | - | test: bin/feature/ui/views/live-rules.test.mjs "live rules screen renders KPIs, invariants by role, violation feed, guard chart, and finding kinds", "live rules screen fetches /api/live-rules when window changes" |
| `live-reliability.mjs` | Live Reliability | loads `/api/adapters`, `/api/orca-errors`, `/api/hook-latency` and `/api/error-kinds`; tool and adapter counts | `/api/error-kinds` failure shows dashes, never 0 | test: bin/feature/ui/views/live-reliability.test.mjs "live reliability screen loads /api/adapters, /api/orca-errors, /api/hook-latency, and /api/error-kinds and shows tool and adapter counts without ghost tags", "errors by kind panel shows dashes instead of 0 when /api/error-kinds fails" |
| `live-bank.mjs` | Live Bank, window changed | KPIs, Bank sync, Left behind and Log stub coverage; refetches `/api/live-bank` and `/api/check` | - | test: bin/feature/ui/views/live-bank.test.mjs "live bank screen renders KPIs, Bank sync SVG, Left behind scrollBox, and real Log stub coverage", "live bank screen fetches /api/live-bank and /api/check when window changes" |
| `live-curate.mjs` | Live Curate, window changed | KPIs, current run pipeline, run funnel, batch time and last runs; refetches `/api/live-curate` | - | test: bin/feature/ui/views/live-curate.test.mjs "live curate screen renders KPIs, Current run pipeline, Run funnel SVG, Batch time, and Last runs SVG with failed glyph", "live curate screen fetches /api/live-curate when window changes" |

### 4. Audit lens

**Trigger/Input**: `#audit/<topic>`; period selector; `GET /api/audit-measures`, `GET /api/audit-measure?id=`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| `audit-overview.mjs`, `audit-tasks.mjs` | Audit Overview or Tasks | share one `/api/audit-measures` cache; report card, movers, changes and tasks panels | - | test: bin/feature/ui/views/dashboard.test.mjs "audit/overview and audit/tasks share /api/audit-measures cache and render report card, movers, changes, and tasks panels" |
| `audit-workers.mjs`, `audit-cost.mjs`, `audit-rules.mjs`, `audit-reliability.mjs` | Audit Workers, Cost, Rules or Reliability | KPIs, charts and gap tags per screen | - | test: bin/feature/ui/views/audit-topics.test.mjs "audit/workers, audit/cost, audit/rules, and audit/reliability screens render KPIs, charts, and gap tags" |
| `audit-rules.mjs` | Audit Rules, CLI filter changed | fetches measure results, KPI and stacked chart redraw for the CLI | - | test: bin/feature/ui/views/dashboard.test.mjs "audit/rules screen fetches measure results, renders KPI + stacked chart without needs G11, and switches CLI filter" |
| `audit-reliability.mjs` | Audit Reliability | loads `/api/orca-errors` into the error-kind stacked chart and table | load failure and empty state shown | test: bin/feature/ui/views/audit-reliability.test.mjs "audit reliability screen loads /api/orca-errors and renders a-errkind stacked chart and table", "audit reliability screen handles load failure and empty state" |
| `audit-bank.mjs`, `audit-curate.mjs` | Audit Bank or Curate | every topic panel; curate-cache breakdowns; empty measures drawn dashed | - | test: bin/feature/ui/views/audit-topics.test.mjs "audit/bank and audit/curate render all topic panels, restored curate-cache breakdowns, and empty dashed states" |
| `audit-curate.mjs` | period selector changed | retry, funnel and scope panels follow the period | - | test: bin/feature/ui/views/audit-topics.test.mjs "audit/curate retry, funnel and scope panels follow the period selector" |

### 5. Kanban sidebar and drawer

**Trigger/Input**: Kanban right rail tabs; a card click; a card drop on `blocked`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| right rail | open `#kanban` | rail closed by default, opens on the clicked tab, state persists; under 1600px it folds triage and done without changing saved columns | - | test: bin/feature/live/serve.test.mjs "ui: kanban right sidebar rail closed by default, opens on clicked tab, persists state, folds triage/done under 1600px without mutating cols" |
| rail buttons | clicked | tabs and close button call their callbacks | - | test: bin/feature/ui/views/kanban/sidebar.test.mjs "kanbanSidebarEls wires rail buttons, tabs, and close button through callbacks" |
| Quota tab | `/api/quota` rows | grouped CLI blocks, bar colour by threshold, rail dot at 90% or more, 30 s cache | one row error stays isolated; fetch failure shows an error | test: bin/feature/ui/views/kanban/sidebar.test.mjs "renderQuota and ensureQuotaLoaded group CLIs, show rail dot, cache 30s, and handle failure" |
| Questions tab | `/api/questions` rows | grouped by project and item, filtered by `#pj`, badges updated, 30 s cache | fetch failure shows a load error | test: bin/feature/ui/views/kanban/sidebar.test.mjs "renderQuestions and ensureQuestionsLoaded filter by #pj, update badges, cache 30s, and handle failure" |
| sidebar poll | DOM cleanup | poll timer cleared | - | test: bin/feature/live/serve.test.mjs "ui: kanban sidebar poll timer is cleared on DOM cleanup" |
| card click | `openDrawer` | drawer with breadcrumb, Intent, children, Todo and Comments sections; ref chips navigate; backdrop click or Esc closes | - | test: bin/feature/ui/views/kanban/drawer.test.mjs "openDrawer renders sections, toggles todo/comments, navigates ref chips, and closes on backdrop or Esc" |
| card click | `/api/file` fails, or an older response arrives late | `drawer-error` state; the stale response is ignored | - | test: bin/feature/ui/views/kanban/drawer.test.mjs "openDrawer renders drawer-error when /api/file fails and ignores stale responses" |
| drop on `blocked` | `blockedPromptEl` | `Why blocked? (optional)` prompt: Save posts the comment, Skip omits it, Escape cancels | a refused move alerts `move failed: <server text>` | test: bin/feature/ui/views/kanban/drawer.test.mjs "moveCard and blockedPromptEl handle blocked prompt, Save, Skip, Escape, and move failures" |

### 6. Files, Config, Guards and Trash views

**Trigger/Input**: `#files`, `#config`, `#guards`, `#trash`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| `files.mjs` | tree, filters, refs, open file | `filterFiles`, `draw`, `buildRefs` and `show` keep the files view state | - | test: bin/feature/ui/views/files.test.mjs "scopeChip, group, baseSort, filterFiles, draw, buildRefs, and show manage files view state" |
| `config.mjs` | open `#config` | Bank check and Session context cards, Dead knowledge count, context toggles post `POST /api/context` | `/api/check` or `/api/context` failure shows a message, never an empty row | test: bin/feature/ui/views/config.test.mjs "checkCard, contextCard, healthRow, and configView render both cards, Dead knowledge, and toggle POST", "healthRow shows a visible message when /api/check or /api/context fails, never an empty row" |
| `guards.mjs` | open `#guards` | guards grouped by moment with effect chips and closed declarations | `/api/guards` failure shown; stale responses ignored | test: bin/feature/ui/views/guards.test.mjs "guardsView groups rows by moment, renders chips and closed declarations", "openGuards fetches /api/guards, handles failure, and ignores stale responses" |
| `trash.mjs` | open `#trash` | entries grouped with age and purge text; purge and restore buttons call their callbacks | - | test: bin/feature/ui/views/trash.test.mjs "trashView renders grouped entries with age/purge text and wires purge/restore callbacks" |

### 7. Dashboard and sidebar API

**Trigger/Input**: `GET` requests from the views; `POST` with `x-bank: 1`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| `GET /api/live-cost?win=` | `today`, `7d`, `2w`, `1m` | JSON `{ win, rows, missing, now }` for that window | - | test: bin/feature/live/serve.test.mjs "serve: GET /api/live-cost returns live per-session cost JSON for today and 7d windows" |
| `GET /api/live-tasks?win=` | `7d` | JSON `{ win, now, byItem, merges }` for 7 days | any other `win` is `today` | test: bin/feature/live/serve.test.mjs "serve: GET /api/live-tasks, live-workers, live-overview, live-rules and live-bank return JSON for the requested window; tasks clamp to today\|7d, an unknown win is today" |
| `GET /api/live-workers`, `/api/live-overview`, `/api/live-rules`, `/api/live-bank` `?win=` | `today`, `7d`, `2w`, `1m` | JSON with that `win` and `now`; Bank carries `sync`, `leftovers`, `stubs`; Workers carries `dispatches` | an unknown `win` is `today` | test: bin/feature/live/serve.test.mjs "serve: GET /api/live-tasks, live-workers, live-overview, live-rules and live-bank return JSON for the requested window; tasks clamp to today\|7d, an unknown win is today" |
| `GET /api/live-curate?win=` | curate runs in the window | JSON with that `win` and `summary.runs`, `summary.accepted` | - | test: bin/feature/live/serve.test.mjs "serve: GET /api/live-curate returns live curate JSON for today and 7d windows" |
| `GET /api/quota` | 9router or Orca absent | 200 `{ rows, errors }` | - | test: bin/feature/live/serve.test.mjs "serve: GET /api/quota returns 200 with { rows, errors } even when 9router and orca are absent" |
| `GET /api/questions` | open questions in items and `work/<p>/questions.md` | rows across projects; `rec` as `<LETTER>. <label>` plus `recLetter` | - | test: bin/feature/live/serve.test.mjs "serve: GET /api/questions returns rows from item ## Questions and work/<p>/questions.md across projects" |
| `POST /api/questions/answer?proj=&n=&answer=` | open question; `X` skips | settles or skips it, JSON with `status`, `sent` and `sendReason` (no dispatcher role file: not sent); `GET /api/questions/done` lists settled and skipped | unknown project 404, bad `n` or blank answer 400, already answered 409, missing header 403 | test: bin/feature/live/serve.test.mjs "serve: POST /api/questions/answer settles or skips an open question, /api/questions/done lists both, POST /api/questions/unskip reopens skipped ones; bad input and headerless calls are refused" |
| `POST /api/questions/unskip?proj=&item=` | item with skipped questions | reopens them; JSON `reopened`; they list in `GET /api/questions` again | unknown project 404, unknown item 409 | test: bin/feature/live/serve.test.mjs "serve: POST /api/questions/answer settles or skips an open question, /api/questions/done lists both, POST /api/questions/unskip reopens skipped ones; bad input and headerless calls are refused" |
| `GET /api/adapters` | normal | JSON `{ clis, events, matrix, errors, updatedAt }` from `adapterStatus()` | - | test: bin/feature/live/serve.test.mjs "serve: GET /api/adapters returns the CLI x hook-event matrix with error counts" |
| `GET /api/orca-errors` | normal | JSON `{ rows, byClass, total }`, newest first | - | test: bin/feature/live/serve.test.mjs "serve: GET /api/orca-errors returns { rows, byClass, total } sorted newest first" |
| `GET /api/hook-latency?win=` | normal | JSON `{ win, rows }` sorted by CLI then event | - | test: bin/feature/live/serve.test.mjs "serve: GET /api/hook-latency returns { win, rows } sorted by cli then event" |
| `GET /api/error-kinds?win=` | normal | JSON `{ win, tool, adapter }` for the window | - | test: bin/feature/live/serve.test.mjs "serve: GET /api/error-kinds returns { win, tool, adapter } for the requested window" |
| `GET /api/audit-measures` | normal | kept measure results without dropped measures, plus cached merged PRs tagged `prompt` or `guard` | - | test: bin/feature/live/serve.test.mjs "serve: GET /api/audit-measures returns kept measure results, excludes dropped measures, and includes cached PRs" |

## Reference

- `docs/map/bank-ui.md`: module layout and serving path.
- `docs/policies/dashboard-standards.md`: dashboard rules.
- [Memory README](README.md) § 11 UI: server and Kanban board rows.
