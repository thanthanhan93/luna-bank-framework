# Bank UI CRUD

Bank UI CRUD covers the local `bank ui` web server (`bin/feature/live/serve.mjs` and `bin/feature/ui/`): state inspection, security headers, backlog status updates, file deletion to trash, restore, and bank snapshot commits.

## Sub-features

- `ui-security` rejects foreign `Host` headers and non-GET requests missing `x-bank: 1` with HTTP `403`.
- `ui-state` serves `/` HTML and `GET /api/state` JSON with `.bank` matching `realpath "$MEMORY_BANK"`.
- `ui-backlog-status` updates an open backlog item status via `POST /api/backlog-status`.
- `ui-trash-restore` deletes a note to `$BANK_TRASH/<ts>/...` (`DELETE /api/file`, refusing `work/*/log/*.md` with `403`) and restores it (`POST /api/restore`).
- `ui-commit` snapshots bank changes via `POST /api/commit` and increments `git -C "$MEMORY_BANK" rev-list --count HEAD`.

## How to get to it (user POV)

- Start `node bin/bank.mjs ui [port] [--no-open]` and open `http://127.0.0.1:<PORT>/` in a browser.
- Key DOM selectors in `bin/feature/ui/index.html`:
  - Navigation tabs in `#views`: `button[data-view="dash"]`, `button[data-view="files"]`, `button[data-view="kanban"]`, `button[data-view="guards"]`, `button[data-view="trash"]`.
  - Status & commit: `#status-chip`, `#status-text`, `#status-commit` (`Commit` button).
  - Search & filters: `#q` (`aria-label="Filter path or summary"`), `#sem` (`Search` button), `#kinds button[data-val="..."]`, `#pj` (`Filter by project`), `#s` (`Sort files`), `#hd` (`hide dead`), `#uc` (`uncurated only`).
  - File tree & reader: `#t` (file list), `#r` (main content pane).
  - Kanban columns: `.kanban-col[data-state="triage|todo|ready|running|review|blocked|done"]`.

## Driving it with curl and browser

Preconditions:

- `verify.mjs launch --run-id "$RUN_ID" --ui` and `verify.mjs doctor --run-id "$RUN_ID"` succeeded; `PORT` read from `state.json` `uiPort`.
- Every non-GET `curl` call includes `-H "Host: 127.0.0.1:$PORT"` and `-H "x-bank: 1"`.

- **Verify security gates.** Run `curl -s -o /dev/null -w '%{http_code}' -H "Host: evil.local" "http://127.0.0.1:$PORT/api/state"` (expect `403`) and `curl -s -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$PORT/api/commit"` without `x-bank: 1` (expect `403`).
- **Inspect HTML and state.** Run `curl -sf "http://127.0.0.1:$PORT/"` (contains `<title>Memory bank</title>` and `#views`) and `curl -sf "http://127.0.0.1:$PORT/api/state"` (JSON `.bank` equals `realpath "$MEMORY_BANK"`).
- **Update backlog status.** Run `curl -sf -X POST -H "Host: 127.0.0.1:$PORT" -H "x-bank: 1" "http://127.0.0.1:$PORT/api/backlog-status?p=work/repo/backlog/sample-item.md&status=todo"`. Returns `200` with `{"id":"sample-item","from":"ready","status":"todo"}`.
- **Delete to trash and restore.** Run `curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "Host: 127.0.0.1:$PORT" -H "x-bank: 1" "http://127.0.0.1:$PORT/api/file?p=knowledge/repo/sample-note.md"` (expect `204`). Verify `$BANK_TRASH/<ts>/knowledge/repo/sample-note.md` exists and `$MEMORY_BANK/knowledge/repo/sample-note.md` is gone. Then `curl -s -o /dev/null -w '%{http_code}' -X POST -H "Host: 127.0.0.1:$PORT" -H "x-bank: 1" "http://127.0.0.1:$PORT/api/restore?id=<ts>&p=knowledge/repo/sample-note.md"` (expect `204`) and confirm the note is back.
- **Snapshot commit.** Record `git -C "$MEMORY_BANK" rev-list --count HEAD` before, call `POST /api/commit` with `x-bank: 1` (expect `200`, `committed: true`), and verify `rev-list --count HEAD` increased by `1`.
- **Proof.** Save HTTP status/bodies, `$BANK_TRASH` listing, and `git -C "$MEMORY_BANK" log -2 --stat` under `/tmp/bank-verify-evidence-$RUN_ID/bank-ui-crud/`.

## Gotchas

- `curl` without `-H "x-bank: 1"` on `POST`/`DELETE` returns `403 missing x-bank header`.
- `DELETE /api/file` on `work/*/log/*.md` intentionally returns `403`.
- Driving via `curl` verifies HTTP/API behavior only; if you do not also drive `/` in Playwright/Orca browser, report DOM interactions as unverified in the proof summary.
