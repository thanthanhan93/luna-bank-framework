# Bank UI: local web interface

!!! abstract "10-second summary"
    `bank ui` opens a local web app at `http://127.0.0.1:4777` to browse bank files, inspect context health, manage the backlog Kanban, view Guards, and open documentation.
    The UI only creates local snapshot commits in the bank (never pushes) and moves deleted files to trash for recovery.
    Authoritative sources: `docs/map/bank-ui.md`, `bin/feature/live/serve.mjs`, and `bin/feature/ui/`.

## Opening the UI

```sh
bank ui                  # open http://127.0.0.1:4777 in the browser
bank ui 4800 --no-open   # use another port without auto-opening a browser
```

The server binds only to `127.0.0.1` (default port from `serve.http_port` in `config/defaults.json`). If a `bank ui` instance is already listening on that port, the command only re-opens the browser.

## Main areas

### Header bar

- **Curate notice**: status line from `curateNoticeLine()` showing how many logs in the current project are waiting for `/curate`.
- **Unpushed badge**: shows unpushed commits in the bank (`git rev-list --count @{u}..HEAD`); hidden when no upstream is set or count is `0`.
- **Action buttons**: open the **Guards** view (`#guards`), open **Guide** (`/guide/`), and **Commit** (`POST /api/commit`) to create a local snapshot commit without pushing (suspected secrets are held back).

### Dashboard cards

<div class="grid cards" markdown>

-   :material-heart-pulse:{ .lg } **Bank check (`GET /api/check`)**

    ---

    Shows `bank check` errors/warnings and an 8-part stacked bar (`z.session`) comparing next-session context size against the configured `context.total_warn_chars` limit (default `60,000` chars).

-   :material-tune-variant:{ .lg } **Session context (`GET /api/context`)**

    ---

    Lists always-loaded parts (`protocol`, `glossary`, global rules/skills) and toggles (`rules`, `index`, `skills`, `works`), plus a subagent row (`rules`, `skills`).

</div>

Toggling switches on the Dashboard writes the same flag file as `bank context off|on` (scoped to the current project when launched from a git repo, otherwise global).

### Navigation tabs

The tabs are **All**, **Rules**, **Knowledge**, **Work**, **Docs**, **Skills**, and **Kanban**:

- **Tree and filters**: filter by project, run semantic search (on `knowledge/`), filter by `curated`/`dead`, backlog status, `@assignee`, `waits-on:`, `drift:`, and doc type. `.html` files under `work/<p>/docs/` or `docs/` get an Open in browser button (`GET /api/open`, CSP sandbox).
- **Kanban**: groups backlog items by status column. Dragging a card to another column — **never `done`** — posts `POST /api/backlog-status`; lane rules and why `done` cannot be dragged to are in [Backlog](backlog.md). The board opens as a swimlane by parent (switch to columns or to swimlanes by tag in the toolbar); in the swimlane the toolbar `⚙ Columns n/7 ▾` menu hides individual state columns (each state shows its item count, `Show all` brings them all back); a hidden column leaves the grid, the last shown column cannot be hidden, lane header counts still list hidden states with a dashed outline, and the choice is remembered per bank; cards carry tag chips you can add or remove on the card. Long-open cards show an `idle <n>d` chip.
- **Guards view (`#guards`)**: opened from the header **Guards** button (read-only). Guards are grouped by hook moment with red `block` or blue `inject` chips, signal counts, behavior summary, and a collapsed Declaration; guard authoring and execution rules are in [Guards](guards.md).

## Trash and Restore

Deleting a file in `bank ui` moves it to per-bank trash at `<bank>/.cache/ui-trash` (overridable via `BANK_TRASH`). The UI provides **Restore** to return a file if the destination is free, or purge by kind. Trash entries auto-purge after `trash.max_age_days` in `config/defaults.json`.

## Serving `/guide/` and `/overview/`

- **`/guide/`**: serves the static guide site in `site/`. When `site/` is missing or source files in `docs/guide/` or `mkdocs.yml` are newer, `bank ui` attempts `uvx --with mkdocs-material --with mkdocs-static-i18n mkdocs build`; if `uvx` is unavailable, build `site/` manually before opening `/guide/`.
- **`/overview/`**: serves the 10 self-contained HTML diagrams directly from `docs/overview/` (single source, no duplication into `docs/guide/`).
