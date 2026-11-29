# Search FTS fallback

Search FTS fallback verifies `bank search --index`, keyword (`bm25`) search when `OLLAMA_HOST` is unreachable, empty-query handling, and `GET /api/search`.

## Sub-features

- `search-index` builds `$MEMORY_BANK/.cache/bank.db` without hanging when Ollama is unreachable.
- `search-fts-cli` returns matching note paths with a `bm25` field via `bank search <term> --fts-only --json`.
- `search-http` returns matching `hits` for `GET /api/search?q=<term>` and `{ status: "", hits: [] }` for empty `q`.

## How to get to it (user POV)

- Run `node bin/bank.mjs search --index` and `node bin/bank.mjs search <terms...> [--fts-only] [--json]` from a project repo.
- Type a query in `#q` and press Enter (or click `#sem`) in `bank ui`, or query `GET /api/search?q=<terms>`.

## Driving it with bank CLI and curl

Preconditions:

- `verify.mjs launch --run-id "$RUN_ID" --ui` and `verify.mjs doctor --run-id "$RUN_ID"` succeeded.
- `OLLAMA_HOST=http://127.0.0.1:1` is exported in the isolated env.
- Baseline note `knowledge/repo/sample-note.md` contains `QuokkaVerifyTerm`.

- **Build index.** Run `node "$BANK_BIN" search --index` from `$REPO`. Exits `0`, prints `indexed <n> notes, <m> chunks embedded`, and creates `$MEMORY_BANK/.cache/bank.db`.
- **Search via CLI.** Run `node "$BANK_BIN" search QuokkaVerifyTerm --fts-only --json`. Exits `0` and JSON `results` includes `knowledge/repo/sample-note.md`.
- **Search via HTTP.** Run `curl -sf "http://127.0.0.1:$PORT/api/search?q=QuokkaVerifyTerm"` and `curl -sf "http://127.0.0.1:$PORT/api/search?q="`. First returns `hits` containing `knowledge/repo/sample-note.md`; second returns `{"status":"","hits":[]}`.
- **Proof.** Save CLI stdout, HTTP JSON responses, exit codes, and `ls -la "$MEMORY_BANK/.cache/bank.db"` under `/tmp/bank-verify-evidence-$RUN_ID/search-fts-fallback/`.

## Gotchas

- Always set `OLLAMA_HOST=http://127.0.0.1:1` (never a non-loopback host) so `search` fails fast on embeddings and falls back to FTS without network calls.
- `bank search` with no terms exits `0` (usage error exits `0`, unexpected error exits `2`).
