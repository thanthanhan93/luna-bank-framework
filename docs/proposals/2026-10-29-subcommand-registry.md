# Subcommand registry: one file per bank command

Status: proposed.
Date: 2026-10-29.
Backlog: `subcommand-registry-one-file-per-bank-command`.
Branch: `command-registry-1029`.
Scope: `bin/bank.mjs`, `bin/registry.mjs`, `bin/cmd/*.mjs` (or existing `bin/*.mjs`), `bin/map.test.mjs`, `docs/map.md`.

## Problem

`bin/bank.mjs` is a 123-line flat `if (cmd === ...)` chain where adding or removing a command touches 6 hand-kept places: top-level import, `USAGE` string (`:22`), `NO_BANK` pre-check (`:34`, plus duplicate checks inside `search` `:42` and `recent` `:97`), stdin TTY list (`:55`), `if (cmd === ...)` dispatch branch, and the fall-through allowlist (`:120`).
`bin/map.test.mjs:50` regex-scrapes `^if \(cmd === '([a-z-]+)'` from `bin/bank.mjs` to check `docs/map.md`.
Decided 2026-10-29 (design A): one file per command declaring `help`, `needsBank`, `stdin`, and `run`; `bin/bank.mjs` only loops the registry.

## Decision

### Contract

`bin/registry.mjs` exports an ordered array `COMMANDS` of 14 command descriptors.
It holds static metadata and a `run` wrapper so `USAGE`, `NO_BANK`, stdin checks, and `map.test.mjs` read `COMMANDS` without importing heavy modules at hook startup.

Each entry in `COMMANDS` has shape:
```js
{
  name,      // string, e.g. 'check'
  help,      // string[], segments joined by ' | ' into USAGE
  needsBank, // false | 1 | 2: exit code when !existsSync(BANK) before run()
  stdin,     // boolean: if true and process.stdin.isTTY, print 'usage: bank <name> (reads JSON from stdin)' and exit 2
  run,       // async (args, { rawStdin }) => number | undefined (exit code; undefined = keep running)
}
```

How each `bin/bank.mjs` hand-kept list derives from `COMMANDS`:
- `USAGE`: `'usage: bank.mjs ' + COMMANDS.flatMap(c => c.help).join(' | ')` in exact current command order (`context`, `log-stub`, `log-close`, `context-guard`, `git-guard`, `check`, `backlog`, `recent`, `curate`, `search`, `sync`, `ui`, `setup`, `uninstall`).
- Unknown command fall-through (`:120`): `!COMMANDS.find(c => c.name === cmd)` prints `USAGE` to stderr and exits 2 (`context` is in `COMMANDS` and always exits 0 inside its own `run`).
- `NO_BANK` check (`:34`, `:97`): before `run()`, if `c.needsBank && !existsSync(BANK)`, print `NO_BANK` to stderr and `process.exit(c.needsBank)`.
`check` sets `needsBank: 1`; `backlog` and `recent` set `needsBank: 2`.
`curate` checks subcommand validity first (`:113`) and `search` parses flags before checking `BANK` (`:42`) so `search` with invalid `--k` still prints its warning before `NO_BANK`; both keep their `BANK` check at the exact point in their `run()` (or `curate` sets `needsBank: 2` since `:34` currently runs before `:113`).
- `stdin` check (`:55`): if `c.stdin`, check `process.stdin.isTTY` (exit 2 with `usage: bank ${c.name} (reads JSON from stdin)`) and pass `readFileSync(0, 'utf8')` to `run`.
- Lazy commands (`setup`, `uninstall`, `ui`, `curate`, `search`): their `run` uses dynamic `await import('./setup.mjs')` etc., so hook invocations (`context`, `log-stub`, `context-guard`, `git-guard`, `sync --bg`) never parse `search.mjs`, `curate.mjs`, `serve.mjs`, `setup.mjs`, or `uninstall.mjs`.
`setup`, `uninstall`, and `ui` return `undefined` from `run` so the event loop stays open (matching current top-level side-effect `import()`).
- Decided 2026-10-29: 1B - one file per command under bin/cmd/<name>.mjs, listed by bin/registry.mjs; this is the literal reading of the user's design A (one file per bank command). Lazy commands keep dynamic import inside run.

### Behaviour preserved

- `USAGE` string, all `usage:` error messages, `NO_BANK` text, stdout, and stderr stay byte-identical.
- Exit codes stay identical per command (`context`, `log-stub`, `log-close`, `context-guard`, `git-guard` always exit 0; `check` exits 1 on missing bank; `backlog`, `curate`, `search`, `recent` exit 2 on missing bank; usage errors exit 0 on `context`, `log-close`, `search` and 2 on others).
- Hook startup cost is unchanged: eager imports only load tiny `bin/cmd/*.mjs` wrappers and fast hook modules; `search`, `curate`, `ui`, `setup`, `uninstall` remain dynamic imports.
- External callers (`hooks/hooks.json`, `bin/setup.mjs:40`, `adapters/opencode/bank.js:8`) still invoke `bin/bank.mjs <cmd>` unchanged.

### Test change

- `bin/map.test.mjs:50` imports `COMMANDS` from `./registry.mjs` and checks `COMMANDS.map(c => c.name)` against `docs/map.md` `## Entry points and external dependencies`, replacing the `^if \(cmd === '...'` regex on `bin/bank.mjs`.
- `docs/map.md` keeps every command listed under `bin/bank.mjs` and adds `bin/registry.mjs` / `bin/cmd/`.

### Rejected alternative

- Central dispatch table inside `bin/bank.mjs`: rejected 2026-10-29 in favour of design A (one file per command) so adding a command does not edit `bin/bank.mjs` logic.

### Risk

- Hooks (`hooks/hooks.json`) invoke `bin/bank.mjs` from the main checkout (`~/.config/luna-bank/framework/bin/bank.mjs`), so merging to `main` makes any registry bug live immediately across all sessions.
- Mitigation: before merge, run the full unit test suite and one live smoke on real inputs for each hook command (`context rules|index|glossary|protocol`, `log-stub`, `context-guard`, `git-guard`, `sync --bg`).
