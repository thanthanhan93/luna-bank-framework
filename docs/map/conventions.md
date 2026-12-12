# Boundaries, Conventions, and Gotchas

Router: [docs/map.md](../map.md)

## Boundaries and conventions

- `adapters/opencode/bank.js` talks to the bank by spawning `node bin/bank.mjs`; its one import from `bin/` is `bin/infra/detach.mjs`. The 5 s timeout (`timeouts.adapter_ms` in `config/defaults.json`, env `BANK_ADAPTER_TIMEOUT_MS`, read by the adapter) applies to the awaited `bin/bank.mjs` spawns only; detached spawns (`log-stub`, `log-sweep --bg`, `backlog sync --bg`, `sync --bg`) run without a timeout. If `config/defaults.json` is missing or unparsable, the adapter logs one `bank: config:` error line once per process and skips every `bin/bank.mjs` spawn.
- Hook commands (`log-stub`, `context-check`, `git-guard`; `log-sweep --bg` takes no stdin) read JSON from stdin; `git-guard` answers by JSON on stdout. `guard run` also reads hook JSON on stdin and answers by JSON on stdout.
- Exit codes:
  - `check`: 1 on problems or a missing bank.
  - Other commands that need a bank (`backlog`, `curate`, `recent`): 2 when it is missing, and 2 on usage errors; `backlog` also 1 on runtime failure (gh failed, main checkout refused).
  - `recent`: also 1 when `recent()` throws.
  - `search`: 2 on a missing bank or an unexpected error; 0 on a usage error (message to stderr).
  - `sync`: 1 only for not-a-repo, detached HEAD, unreadable `--msg`; 0 otherwise, including runtime failures such as a failed fetch (one stderr line).
  - Hook commands: 2 only when stdin is a TTY, otherwise 0 even on error (error to stderr).
  - `skills-sync`: always 0 (`syncSkills` swallows errors; nothing goes to stderr).
  - `log-close`: always 0.
  - `log-sweep`: always 0, no stdout.
- Tests: `*.test.mjs` next to the code, `node:test`; `node tools/test-run/test-run.mjs` (serialized across worktrees via lock, custom reporter with per-file timings), `node tools/test-run/test-run.mjs --changed` (import-graph scoped, unserialized unless full fallback), raw `node --test --test-reporter=dot bin/ adapters/ tools/` (valid, unserialized); `bin/map.test.mjs` guards this map.
- Workflow rules (worktrees, PRs) are in `CLAUDE.md`; code rules (Node version, imports, owners) are in `docs/policies/coding-standards.md`.

## Invariants and gotchas

- `bin/feature/setup/setup.mjs`, `bin/feature/setup/uninstall.mjs`, `bin/feature/live/serve.mjs`, `bin/feature/curate/index.mjs`, and `bin/feature/bank/search.mjs` are loaded from `bin/cmd/setup.mjs`, `bin/cmd/uninstall.mjs`, `bin/cmd/ui.mjs`, `bin/cmd/curate.mjs`, and `bin/cmd/search.mjs` by dynamic import (lazy: hook startup cost) and import leaf modules directly; no module imports `bin/bank.mjs`.
- `NO_BANK` lives in `bin/infra/roots.mjs`; the bank check of `context`, `recent` and `search` runs in `contextMain()`, `recentMain()` and `searchMain()` (feature layer), which import it without touching `bin/registry.mjs`.
- `gitGuard()` denies `git checkout|switch` only on a main checkout (git dir equals common dir); worktrees are free.
- `gitGuard()` denies `git push` on a non-main branch whose PRs per `prsByHead()` include a `MERGED` and no `OPEN`; with no `gh`, a gh error or no PR it allows.
- `git-guard` checks the hook `cwd`, ignoring a preceding `cd` in the command.
- Claude Code cuts each hook command's stdout at 10,000 chars, so `cap()` (`bin/infra/fs.mjs`) truncates Claude Code hook `context` output below `OUT_MAX`; `context rules --global` (opencode: no per-command cap) prints uncapped, and the whole session-start load (glossary, protocol, rules, index, skills, works) is a warn (`context.total_warn_chars`, default 60,000), not a limit; Claude Code `rules` never cut a rule: rules past `OUT_MAX` are listed by path. New text in rules or INDEX can hit these caps; `check()` warns before it does.
