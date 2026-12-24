# Memory: bank ui

## Purpose

The `bank ui` browser server and views serve `docs/goals.md` "bank-memory" by letting the owner browse and manage bank files, work the Kanban board, inspect checks and guards, and keep view choices across reloads.

## Terms

- **Freshness chip**: the header `#status-chip` showing dirty and ahead state, plus the age of the last audit snapshot and background curate run (detailed in `docs/audit/ui-lenses.md`).
- **Swimlane**: a Kanban row grouping open items by parent (coloured by its `color:` hue) or by tag, with a collapsed `CLOSED` section at the bottom for groups with nothing open.

## Owners

- `docs/policies/dashboard-standards.md` owns dashboard structure, text, chart, colour and data rules.
- `docs/audit/ui-lenses.md` owns the Live and Audit dashboard lenses, freshness chip details, and dashboard API endpoints.
- `docs/map/bank-ui.md` owns the module layout and where to change what.

## Interfaces

- **User**: `bank ui [port] [--no-open]`, default port 4777 on `127.0.0.1`, opened in the browser at `http://127.0.0.1:<port>/`.
- **Bank**: reads and manages files in the bank, trash directory (`paths.trash_dir`), backlog items and tags, check state, context switch, and guard signals.
- **External**: serves the built MkDocs guide at `/guide/` when requested.

## Steps

### 1. Server and security gates

**Trigger/Input**: `bank ui [port] [--no-open]`, default port 4777 on `127.0.0.1`; the bank; trash dir `paths.trash_dir`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| browser | normal | lists bank files with item state, search, check card, context switch, guards, kanban, and trash | - |
| request | `Host` not the loopback port, or a mutation without `x-bank: 1` | 403 | none |
| `GET /guide/` | normal | serves the built guide site from `site/` with per-extension content types; the header Guide button opens it in a new tab; builds `site/` first when `site/index.html` is missing, and rebuilds in the background while serving the existing site when `mkdocs.yml` or a guide source file is newer than it; 404 with the build hint when that build fails, 404 on traversal outside the site root | - |
| port | in use | prints busy, opens that URL | old server keeps serving |
| bank | missing | exits non-zero, no server | none |

### 2. Shared shell, theme and persistence

**Trigger/Input**: page load or a hash change; browser `localStorage`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| theme picker | nothing stored | `data-theme="indigo"`; the popover lists `indigo`, `light`, `dark`, `terminal`, opens on the button, closes on a second click or an outside click | - |
| theme picker | a theme clicked | `data-theme` switches, `bank-ui-theme` holds it, the entry is marked `on` | - |
| left panel `#l` | `#dash`, `#kanban`, `#config` or `#trash` | panel auto-collapses; a toggle there is temporary, survives a same-view reload and is never stored | - |
| left panel `#l` | toggle on `#files` | `bank-ui-panel:<bank>` stores `collapsed`; `#files` reopens in that state | - |
| Files filters | `bank-ui-filters:<bank>` stored | search, sort and switches restore; a stored `kanban` kind resets to all and is rewritten empty | - |
| Kanban board | board state changed | saved per bank and restored on load; a repeat restore on the same bank is ignored | - |

### 3. Kanban board, sidebar and drawer

**Trigger/Input**: `#kanban`; Kanban drag, tag actions, right rail tabs, card click, or drop on `blocked`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| open `#kanban` | normal | swimlane board by default (saved view wins; remembers columns, hidden columns, view, swimlane axis, collapsed groups, parent and tag filters, sidebar state and active tab; ignores legacy `group` and `stale` keys): a row per parent with open work coloured by its `color:` (one of the 12 named palette hues; any other value leaves the row uncoloured), a collapsed `CLOSED` section at the bottom for groups with nothing open (done within 14 days), `Parent \| Tag` swimlanes, parent colour chips and tag chips as filters | - |
| open item | idle at `idle.amber_days` (7) or more | `idle <n>d` chip in the card footer row beside the kind and assignee chips, tiered amber 7d / orange 14d / red 30d (configurable, env-overridable); done items never carry one | - |
| `running` or `review` item | Orca available | `/api/state` carries `workers: { leads, flags }` (served from an in-memory cache refreshed in the background after `serve.worker_cache_ttl_ms`; the first request after start carries none; the worker-list scan stops after `backlog.worker_list_stop_pages_count` consecutive pages with no worker of a `running`/`review` item); Kanban card shows one collapsed summary line per lead (alerted when lead or child is `failed` or `stopped`), toggling the child list without opening the card | omitted when Orca absent or fails (fail-open) |
| Kanban drag | `POST /api/backlog-status?p=<item>&status=<lane>` | runs the `backlog status` logic, updates file `status:`, reload shows the new column | - |
| Kanban drop | on `done`, unknown or done item, foreign Host, or missing `x-bank` header | 400 / 404 / 403, drop snaps back with an error | item file unchanged |
| Kanban card tag | `+ tag` (Enter) or `×` on a tag chip: `POST /api/backlog-tag?p=<item>&action=add\|rm&tag=<slug>` | runs the `backlog tag` logic, updates the item's `tags:` field, reloads board with the chip; a done item is tagged through its own key | bad action or non-slug tag 400, unknown item 404, foreign Host or missing `x-bank` header 403; item file unchanged |
| right rail | open `#kanban` | rail closed by default, opens on the clicked tab, state persists; under 1600px it folds triage and done without changing saved columns | - |
| rail buttons | clicked | quota rail button, tab and close button trigger their corresponding actions | - |
| Quota tab | `/api/quota` rows | grouped CLI blocks, bar colour by threshold, rail dot at 90% or more, 30 s cache | one row error stays isolated; fetch failure shows an error |
| card click | opens drawer | drawer with breadcrumb, Intent, children, Todo and Comments sections; ref chips navigate; backdrop click or Esc closes | - |
| card click | `/api/file` fails, or an older response arrives late | error state shown; the stale response is ignored | - |
| drop on `blocked` | prompt shown | `Why blocked? (optional)` prompt: Save posts the comment, Skip omits it, Escape cancels | a refused move alerts `move failed: <server text>` |

### 4. Reading and managing bank files

**Trigger/Input**: `#files`, `#config`, `#guards`, `#trash`; `POST /api/commit`, `POST /api/purge`, delete and restore actions.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| `#files` | tree, filters, refs, open file | maintains files tree, search/sort/filter state, referenced-by badges (loaded after first render via `GET /api/refs`), and selected file view | - |
| delete | normal | file moved to the trash; restore moves it back | - |
| trash entry | older than `trash.max_age_days` | purged automatically when the UI loads state | entries under the limit stay |
| purge now | kind valid and `x-bank: 1` sent | trash entries of that kind purged | missing header 403, bad or missing kind 400 |
| delete | a log or stub in `work/<p>/log/` (not archive) | 403 | file unchanged |
| delete, read | traversal, symlink, not a bank file | 404 | file unchanged |
| restore | bad id or path / not in trash / target exists / symlinked dir | 400 / 404 / 409 / 400 | trash copy stays |
| commit | normal | local snapshot commit, never pushed; secret files held back | - |
| commit | not a repo, detached HEAD, merge in progress, commit fails | 500 or 409 with the sync message | nothing committed |
| state | unpushed commits | `ahead` count; null without upstream | - |
| `#config` | open | Bank check and Session context cards, Dead knowledge count, context toggles post `POST /api/context` | `/api/check` or `/api/context` failure shows a message, never an empty row |
| `#guards` | open | guards grouped by moment with effect chips and closed declarations (from `GET /api/guards`) | `/api/guards` failure shown; stale responses ignored; unreadable signals leave zero counts |
| `#trash` | open | entries grouped with age and purge text; purge and restore buttons trigger their actions | - |

## Invariants

- Non-loopback `Host` headers and mutation requests without `x-bank: 1` are rejected with 403.
- Logs and stubs in `work/<p>/log/` (outside `archive/`) cannot be deleted through the UI.
- Traversal paths and symlinks outside the bank are rejected with 404 on read and delete.
- UI snapshot commits stay local and never push; files matching secret-detection patterns are held back.

## Reference

- `docs/audit/ui-lenses.md`: Live and Audit dashboard lenses, freshness chip details, and dashboard API.
- `docs/map/bank-ui.md`: module layout and serving path.
- `docs/policies/dashboard-standards.md`: dashboard rules.
- [Memory README](README.md): bank CLI commands and invariants.
