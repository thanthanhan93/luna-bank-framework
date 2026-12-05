# luna-bank-framework verification map

Maintained source for verifying user-facing behavior of `luna-bank-framework` across the `bank` CLI, Claude hook handlers, and `bank ui`. Read this index before driving a feature, then follow the matching feature file.

## Baseline preconditions

- Launch an isolated workspace with `.claude/skills/verify/scripts/verify.mjs launch --run-id "$RUN_ID"` (add `--ui` for `bank ui` or HTTP checks).
- Set `MEMORY_BANK`, `HOME`, `BANK_TRASH`, `OLLAMA_HOST=http://127.0.0.1:1`, `BANK_DEPENDENCY_FETCH=off`, and unset `CLAUDE_CONFIG_DIR`, `ORCA_TERMINAL_HANDLE`, `ORCA_AGENT_LAUNCH`.
- Baseline seed in `$MEMORY_BANK`: `knowledge/repo/sample-note.md` (`QuokkaVerifyTerm`), `rules/global/sample-rule.md`, `work/repo/backlog/sample-item.md`, `guards/global/sample-guard/`.
- Run `.claude/skills/verify/scripts/verify.mjs doctor --run-id "$RUN_ID"` and require `ok: true` before driving any feature.
- Never drive `~/bank` or an instance not started by this verification run.

## Driving conventions

- Run CLI and hook commands from `REPO=/tmp/bank-verify-$RUN_ID/repo` against the checkout's `bin/bank.mjs` (`BANK_BIN="$PWD/bin/bank.mjs"` captured before `cd "$REPO"`).
- Prefer stable DOM IDs, `data-*` attributes, and ARIA labels from `bin/feature/ui/index.html` and `bin/feature/ui/views/` over CSS classes or positions.
- Always include `-H "Host: 127.0.0.1:$PORT"` and `-H "x-bank: 1"` on non-GET `bank ui` requests.
- Run `.claude/skills/verify/scripts/verify.mjs cleanup --run-id "$RUN_ID"` when done; never delete `/tmp/bank-verify-evidence-$RUN_ID/`.

## Proof and skip reporting

- Capture command, exit code, and stdout/stderr for every CLI/hook step; capture HTTP method, URL, status, and body for API steps.
- Pair every mutation with an independent read-only check of stored state (`$MEMORY_BANK` files, `git -C "$MEMORY_BANK" log`, `$BANK_TRASH`, or `.cache/`).
- Record the feature ID and entry point with every artifact under `/tmp/bank-verify-evidence-$RUN_ID/<feature-id>/`.
- Report any unreachable entry point with the attempted command and unmet precondition; never claim an entry point passed via a different path.

## Feature entry contract

Each feature file has an H1 title, one summary paragraph, and four H2 sections in order:

1. `Sub-features` — short IDs with one-line behavior descriptions.
2. `How to get to it (user POV)` — every user-facing entry point.
3. `Driving it with <harness>` — `Preconditions:` followed by labeled bullets pairing actions with exact commands and observable results.
4. `Gotchas` — traps that waste or invalidate a run.

## Features

- [Context and check](./context-and-check.md) covers `bank check`, context injection (`rules`, `glossary`, `protocol`, `skills`, `subagent`), and `context off|on` toggles.
- [Backlog lifecycle](./backlog-lifecycle.md) covers `bank backlog` create, list, show, claim, status, todo, and done transitions.
- [Hooks and guards](./hooks-and-guards.md) covers Claude hook stdin/stdout payloads for `git-guard`, `guard run`, and `ledger-hook`.
- [Bank UI CRUD](./bank-ui-crud.md) covers `bank ui` web/HTTP state, backlog status updates, trash/restore, and snapshot commits.
- [Search FTS fallback](./search-fts-fallback.md) covers `bank search --index`, FTS fallback when Ollama is unreachable, and `/api/search`.
