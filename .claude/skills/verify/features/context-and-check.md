# Context and check

Context and check verifies session-start context injection (`rules`, `glossary`, `protocol`, `skills`, `subagent`), persistent `context off|on` toggles, and `bank check` lint/size reporting.

## Sub-features

- `check-lint` runs `bank check` and reports `0` errors plus `SIZE (chars)` for `rules`, `index`, `lines`, `skills`, `glossary`, and `protocol`.
- `context-inject` prints `rules`, `glossary`, `protocol`, `skills`, and `subagent --cli claude` payloads.
- `context-toggle` persists `context off rules` and `context on rules` and reflects the toggle in `context rules` and `/api/context`.

## How to get to it (user POV)

- Run `node bin/bank.mjs check` from a project repo.
- Run `node bin/bank.mjs context <rules [--global]|glossary|protocol|skills|subagent --cli claude|off rules|on rules|status>`.
- Trigger `SessionStart` or `SubagentStart` hooks in Claude Code (`hooks/hooks.json`).
- View check/context state in `bank ui` (`GET /api/check`, `GET /api/context`, `POST /api/context`).

## Driving it with bank CLI

Preconditions:

- `verify.mjs launch --run-id "$RUN_ID"` and `verify.mjs doctor --run-id "$RUN_ID"` succeeded (with `--ui` if also checking `/api/context`).
- `cd "$REPO"` with `BANK_BIN` pointing to the checkout's `bin/bank.mjs` and isolated env exported.

- **Run bank check.** Run `node "$BANK_BIN" check`. Exit code `0`, output includes `SIZE (chars)` and `glossary <n>, protocol <m>`.
- **Inject context.** Run `node "$BANK_BIN" context rules --global`, `node "$BANK_BIN" context glossary`, `node "$BANK_BIN" context protocol`, `node "$BANK_BIN" context skills`, and `node "$BANK_BIN" context subagent --cli claude`. Each exits `0`; `context rules --global` includes `Keep verification isolated.` from the seeded rule.
- **Toggle rules off.** Run `node "$BANK_BIN" context off rules`, then `node "$BANK_BIN" context rules --global` and `node "$BANK_BIN" context status`. `context rules --global` omits `Keep verification isolated.`, and `context status` (and `GET /api/context` `.off` if `--ui` is running) lists `rules`.
- **Toggle rules on.** Run `node "$BANK_BIN" context on rules`, then `node "$BANK_BIN" context rules --global`. `Keep verification isolated.` is printed again.
- **Proof.** Save stdout and exit codes of `check`, `context off rules`, `context rules --global` (off), `context status`, and `context on rules` under `/tmp/bank-verify-evidence-$RUN_ID/context-and-check/`.

## Gotchas

- `bank check` warns `luna-bank plugin not installed` in an isolated `$HOME`; this is a warning (`exit 0`), not an error.
- `context subagent` requires `--cli <claude|opencode>`.
- Always restore `context on rules` after testing `context off rules` so subsequent features in the same run see normal rules.
