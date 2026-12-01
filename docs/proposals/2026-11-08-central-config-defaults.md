# Proposal: central config defaults file

- Date: 2026-11-08
- Item: central-threshold-config-module
- Artifact: `config/defaults.json` (new), `bin/infra/config.mjs` (new), `adapters/pi/bank.ts`, `adapters/opencode/bank.js`
- Evidence: `/Users/than.an/bank/docs/luna-bank-framework/reports/2026-11-08-config-kinds-report.md`, sections `## Report 1: adapter boundary`, `## Report 2: inventory of tunable values` and `## Decision`.

## Decision record

Options (full inventory and rejected approaches are in the report's `## Decision`):

| Option | What moves | Gain | Cost/risk |
|---|---|---|---|
| Narrow | Only duplicated values (`CTX_WARN`, adapter timeout) | Smallest diff, about 8 files | About 100 values stay scattered |
| Middle | Kinds a, b, d, f into one file | One place, env override per key | About 20-25 files, one new reader |
| Wide | Every named constant, about 60 more | Everything overridable | Dumping ground, pinned values break |

Middle won (user, 2026-11-08: "đồng ý phương án 2").
It meets "gom lại 1 chỗ, override được" without overriding about 60 caps nobody tunes.
The full decision with rejected approaches is in the report's `## Decision`.

## Problem

User, 2026-11-08: "các config nên gom lại 1 chỗ, các variable override đc".
Today the tunables sit in about 130 places with 3 env parse rules: `envMs` (`bin/infra/env.mjs:2`), `posInt` (`bin/feature/guard-limits.mjs:6`) and inline `Number(process.env.X) || n` (`bin/feature/guard-check.mjs:19`, `adapters/opencode/bank.js:14`, `adapters/pi/bank.ts:16`).
`CTX_WARN` has no env override and two copies (`bin/feature/context-check.mjs:9`, `adapters/pi/bank.ts:130`).
The adapter timeout 5000 has two copies and `hooks/hooks.json` carries a third timeout copy.
Adapters never import `bin/` (`rules/CODING_STANDARDS.md:16`, enforced `bin/map.test.mjs:617-637`), so a shared value must be a file they read themselves.

## Change

Membership rule: a value is in when an operator would tune it per machine or deploy; a value is out when it is an internal bound.

1. New `config/defaults.json` at the repo root, grouped `context`, `timeouts`, `windows`, `paths`.
   Each key is `{ "default": <value>, "env": "<NAME>" }`; the unit is in the key name (`_ms`, `_days`, `_tokens`, `_turns`, `_sessions`).
2. New `bin/infra/config.mjs`, the only reader in `bin/`.
   It imports node builtins only (leaf: `bin/infra/roots.mjs` imports it, so it must not import `roots.mjs`) and resolves the file by `new URL('../../config/defaults.json', import.meta.url)`.
   It parses the file once per process, at the first `cfg` call, and reads env on every call: `cfg(key, env = process.env)`.
   It also exports `cfgDefault(key)`, the file value without env, for the exported pins in item 4.
   Numeric rule: env wins when it is a positive integer, else the default.
   String rule: env wins when non-empty, else the default.
   The positive-integer parse is stricter than today: `envMs` accepts any finite number > 0 (`bin/infra/env.mjs:3-4`, so `BANK_SWEEP_DAYS=0.5` works now) and `checkTimeoutMs` accepts negatives (`bin/feature/guard-check.mjs:19`); no test sets a fraction.
   This is an accepted behaviour change.
   `envMs` (`bin/infra/env.mjs`), `posInt` (`guard-limits.mjs:6`) and the inline `Number(process.env.X) || n` at `guard-check.mjs:19` are replaced by `cfg`; `env.mjs` and `bin/infra/env.test.mjs` are deleted with it once `envMs` has no caller, and the `envMs` cases (`env.test.mjs:5-8`: positive wins; `''`, `abc`, `0`, `-3` fall back; unset falls back) are re-covered in `config.test.mjs`.
   The repeated `864e5` becomes an exported `DAY_MS` in `config.mjs` (code constant, not a key: a day is not tunable).
   Its sites: `bin/entity/log-list.mjs:38`, `bin/entity/backlog.mjs:39`, `bin/entity/ledger.mjs:137`, `bin/feature/log-sweep.mjs:90`.
3. String keys whose real fallback is derived (a symlink, `git rev-parse`, an injected `home`) hold `default: ""`; the owner keeps the derived fallback, for example `BANK = cfg('paths.memory_bank') || cfgBank() || join(HOME, 'bank')` (`bin/infra/roots.mjs:12`).
   For these keys the file is the env-name registry.
4. Exported names that tests import (`SWEEP_DAYS`, `SWEEP_CAP`, `SLICE_DAYS`) stay exported with `cfgDefault(key)` as value, so test pins hold; no reader uses them for the live value.
   Every reader of a moved key reads `cfg(key)` per call; these sites switch (each opened):
   - `windows.slice_days`: `bin/entity/ledger.mjs:137,142` (replace `SLICE_DAYS`; export at `:127` keeps the default).
   - `windows.transcript_fresh_ms` (superseded: renamed to `windows.session_idle_ms` / `BANK_SESSION_IDLE_MS`): `bin/entity/log-list.mjs` (`sessionEnded()` 2h idle fallback for sessions with no pid file, shared by `curate prep`, `curate-bg` and `log-sweep`). (`windows.log_fresh_ms` was removed when session-end gating moved to pid liveness + 2h no-pid fallback.)
   - `windows.sweep_days`, `windows.sweep_cap_sessions`: `bin/feature/log-sweep.mjs:90,95` (replace `envMs(..., SWEEP_DAYS)` and `envMs(..., SWEEP_CAP)`).
   - `timeouts.sweep_lock_stale_ms`: `bin/feature/log-sweep.mjs:69` (replace `envMs(..., LOCK_STALE_MS)`; export at `:22` keeps the default).
   - `context.warn_tokens`, `context.turn_nudge_turns`: item 7.
   - Timeout readers: `bin/infra/git.mjs:7,8`, `bin/infra/gh.mjs:5`, `bin/source/opencode.mjs:15`, `bin/feature/curate/repo-grep.mjs:16`, `bin/feature/search.mjs:15,260,273`, `bin/feature/guard-limits.mjs:6-7`, `bin/feature/guard-check.mjs:19`; `search.mjs:115` (`PRAGMA busy_timeout=5000`) interpolates `cfg('timeouts.sqlite_busy_ms')`.
   - String keys read with an injected `env`: `bin/entity/skill.mjs:14,56` become `cfg('paths.claude_config_dir', env)`; the `env` and `home` arguments stay.
   `DONE_DAYS` and `CLOSED_TOLERANCE` are not moved: `DONE_DAYS` is "internal to worksOutput" (`bin/feature/context.mjs:17`), and `CLOSED_TOLERANCE` (`log-list.mjs:16`; readers `log-list.mjs:28`, `log-sweep.mjs:19`) is an mtime slack, an internal bound under the membership rule.
   Both stay beside their owner with no env.
5. Adapters `readFileSync` the same JSON and apply `Number(process.env.X) || fileValue`; adapters hold no literal copy of any default.
   - Path: `join(ROOT, 'config', 'defaults.json')`.
     pi already holds `ROOT` from `realpathSync` of itself (`adapters/pi/bank.ts:14`).
     opencode builds `SCRIPT` the same way (`adapters/opencode/bank.js:10`); the config path uses the same `new URL('../../config/defaults.json', 'file://' + realpathSync(...))` form.
   - Symlink: `bank setup` links the adapter files, not copies (`bin/feature/setup.mjs:87,95`), and `realpathSync` resolves to the checkout, so the file is found with no extra link.
   - Failure rule (one rule): a missing or unparsable file means the checkout is broken; an adapter never throws and keeps no private copy of any default.
     It logs one error line (once per process) and skips its `bin/bank.mjs` spawns for that event, so the session runs with no injection.
     The file is read once, lazily, inside `try`.
   - pi: `CTX_WARN` (`bank.ts:130`) becomes `Number(process.env.BANK_CTX_WARN_TOKENS) || fileValue`; pi keeps its gate at `:165`, so no extra spawn per turn.
   - Both adapters: the timeout is `Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || fileValue` (`bank.js:14`, `bank.ts:16`).
   - String envs `MEMORY_BANK` (`bank.ts:23`) and `BANK_DUMP_EVENTS` (`bank.js:18`, `bank.ts:126`) have `default: ""`, so the adapters keep their plain `process.env` reads.
6. Bin failure rule: a missing or unparsable `config/defaults.json` means the checkout is broken; `bin` throws with a one-line error naming the file (no second copy of defaults in `bin/`; the file is tracked and tested).
   `bin/infra/roots.mjs:12` computes `BANK` at module top and so calls `cfg` at import: every `bin/bank.mjs` spawn fails, `context` included.
   `context` is not exempt: `rules/CODING_STANDARDS.md:15` ("`context` always exits 0") covers runtime errors, not a broken checkout, and that line gets the exception (see Docs to update).
7. `bin/feature/context-check.mjs`: `CTX_WARN` (`:9,44`) and the turn nudge (`% 10` at `:19`, the "10" in the message at `:25`, comment at `:12`) read `context.warn_tokens` and `context.turn_nudge_turns`; the message interpolates the value.
8. Hook timeouts in `hooks/hooks.json`:
   - The five `guard run` hooks (5 s, lines 85, 96, 115, 136, 156) mirror `timeouts.adapter_ms`: both are the outer bound above the 4000 ms dispatch deadline (`docs/spec/memory/guards.md:45`, `bin/feature/guard-limits.test.mjs:14`).
     Inferred: no code ties them.
   - The `SessionEnd` hook (10 s, line 62) runs `log-stub` then `sync --bg`, two commands, and mirrors no key; it is independent.
9. Unknown key: `cfg` with a key not in `defaults.json` throws a one-line error naming the key (a programming error, same class as the broken-file throw in item 6).

### Key table

Defaults are unchanged. "new" marks an env name added by this change.

| Key | Default | Env | Owner today |
|---|---|---|---|
| `context.warn_tokens` | 185000 | `BANK_CTX_WARN_TOKENS` (new) | `bin/feature/context-check.mjs:9,44`; `adapters/pi/bank.ts:130,165` |
| `context.turn_nudge_turns` | 10 | `BANK_TURN_NUDGE_TURNS` (new) | `bin/feature/context-check.mjs:19,25` |
| `timeouts.git_ms` | 2000 | `BANK_GIT_TIMEOUT_MS` | `bin/infra/git.mjs:7` |
| `timeouts.git_long_ms` | 60000 | `BANK_GIT_LONG_TIMEOUT_MS` | `bin/infra/git.mjs:8` |
| `timeouts.gh_ms` | 5000 | `BANK_GH_TIMEOUT_MS` | `bin/infra/gh.mjs:5` |
| `timeouts.opencode_ms` | 10000 | `BANK_OPENCODE_TIMEOUT_MS` | `bin/source/opencode.mjs:15` |
| `timeouts.grep_ms` | 10000 | `BANK_GREP_TIMEOUT_MS` | `bin/feature/curate/repo-grep.mjs:16` |
| `timeouts.embed_budget_ms` | 5000 | `BANK_EMBED_BUDGET_MS` | `bin/feature/search.mjs:15,260` |
| `timeouts.embed_index_ms` | 120000 | `BANK_EMBED_INDEX_TIMEOUT_MS` | `bin/feature/search.mjs:273` |
| `timeouts.guard_dispatch_ms` | 4000 | `BANK_GUARD_DISPATCH_TIMEOUT_MS` | `bin/feature/guard-limits.mjs:6-7` |
| `timeouts.guard_check_ms` | 2000 | `BANK_GUARD_CHECK_TIMEOUT_MS` | `bin/feature/guard-check.mjs:19` |
| `timeouts.adapter_ms` | 5000 | `BANK_ADAPTER_TIMEOUT_MS` | `adapters/opencode/bank.js:14`; `adapters/pi/bank.ts:16` |
| `timeouts.sweep_lock_stale_ms` | 600000 | `BANK_SWEEP_LOCK_STALE_MS` | `bin/feature/log-sweep.mjs:22,69` |
| `timeouts.sqlite_busy_ms` | 5000 | `BANK_SQLITE_BUSY_MS` (new) | `bin/feature/search.mjs:115` (`PRAGMA busy_timeout`) |
| `windows.slice_days` | 90 | `BANK_SLICE_DAYS` (new) | `bin/entity/ledger.mjs:127,137,142` |
| `windows.transcript_fresh_ms` (superseded by `windows.session_idle_ms`) | 7200000 | `BANK_TRANSCRIPT_FRESH_MS` (superseded by `BANK_SESSION_IDLE_MS`) | `bin/entity/log-list.mjs` (`sessionEnded()`, shared with `bin/feature/log-sweep.mjs`) |
| `windows.sweep_days` | 7 | `BANK_SWEEP_DAYS` | `bin/feature/log-sweep.mjs:22,90` |
| `windows.sweep_cap_sessions` | 20 | `BANK_SWEEP_CAP` | `bin/feature/log-sweep.mjs:22,95` |
| `paths.memory_bank` | "" | `MEMORY_BANK` | `bin/infra/roots.mjs:12`; `adapters/pi/bank.ts:23` |
| `paths.ollama_host` | `http://127.0.0.1:11434` | `OLLAMA_HOST` | `bin/feature/search.mjs:20` |
| `paths.embed_model` | `bge-m3` | `BANK_EMBED_MODEL` | `bin/feature/search.mjs:16` |
| `paths.git_hooks_dir` | "" | `BANK_GIT_HOOKS_DIR` | `bin/feature/setup.mjs:97` |
| `paths.dump_events_dir` | "" | `BANK_DUMP_EVENTS` | `adapters/opencode/bank.js:18`; `adapters/pi/bank.ts:126` |
| `paths.claude_config_dir` | "" | `CLAUDE_CONFIG_DIR` | `bin/entity/skill.mjs:14,56`; `bin/feature/check.mjs:123,161` |
| `paths.trash_dir` | "" | `BANK_TRASH` | `bin/feature/serve.mjs:22` |

Why `sweep_cap_sessions` is in: it is a count, but it already has an env and an operator tunes it per machine.
Why `sqlite_busy_ms` is in: a load-dependent wait like `git_ms`; its comment at `search.mjs:103` (retry "~5 s") stays as is.
Why `paths.trash_dir` is in: same kind as the other paths and passes the membership rule; it was not in the settled list.

Stays out, kept beside the owner, no env added:
- Caps (kind c): `ID_MAX`, `GUARD_ID_MAX`, `SKILL_DESC_MAX`, `OUT_MAX`, `INDEX_MAX` and the like.
- Analysis thresholds (kind e): `tools/`, including `HIGH_CTX` with its `SA_*` env.
- Layout constants (kind g).
- `CTX_TAIL` (`context-check.mjs:9`): a read window, not a threshold.
- `DONE_DAYS` (`context.mjs:17,43`) and `CLOSED_TOLERANCE` (`log-list.mjs:16`): internal to their owner (item 4).
- Derived or internal literals: the `0.75 *` dispatch deadline (`bin/feature/guard-dispatch.mjs:75`, a ratio of `guard_dispatch_ms`), the 50 ms sleeps (`bin/cmd/sync.mjs:17`, `bin/feature/backlog.mjs:156`), `eval/` literals.
- `BANK_GUARD_STATE_DIR`: the dispatcher sets it for each child (`bin/feature/guard-dispatch.mjs:62`) and fixtures set it (`guard-check.mjs:118`), so an operator env would be overwritten; the child reads it in an inline script (`guard-check.mjs:31`).
- `BANK_FRAMEWORK`, `BANK_REF`: shell-level, not read in `bin/`.

## Consumers

Readers of a moved value or env name today: the owner column of the key table.
Callers of the exported getters keep working unchanged: `gitMs()`/`gitLongMs()` (`bin/infra/git.mjs:12,26`, `bin/feature/git-guard.mjs:19`, `bin/feature/sync.mjs:31`), `ghMs()` (`bin/infra/gh.mjs:10`), `DISPATCH_TIMEOUT_MS()` (`bin/feature/guard-dispatch.mjs:75`), `checkTimeoutMs()` (`bin/feature/guard-check.mjs:77`), `skillsHome(env, home)` (`bin/entity/skill.mjs:14`; keeps its injected `env` and `home` arguments, hence `default: ""`).
Test env setters keep working: `bin/testkit.mjs:12-16` sets `BANK_GIT_TIMEOUT_MS`, `BANK_ADAPTER_TIMEOUT_MS`, `BANK_GUARD_CHECK_TIMEOUT_MS`.
Setup: no change.
`bank setup` links only the adapter files (`setup.mjs:87,95`); adapters and `bin/` reach `config/` through the checkout path, and hooks run `bin/bank.mjs` from `$BANK_FRAMEWORK`, which is that checkout.
Docs to update:
- `docs/map.md`: tree entry `config/` (required by `bin/map.test.mjs:59-64`), line 4 (bank location), line 130 (`gh.mjs` imports `env.mjs`), line 150 (testkit), line 178 (env vars), line 182 (5 s timeout).
- `rules/CODING_STANDARDS.md:15`: `context` always exits 0, except when `config/defaults.json` is missing or unparsable (broken checkout).
- `bin/map.test.mjs:581-614` (rule 6, `structure[timeouts]`): the comment, the message and the synthetic test text say "use envMs"; they name `config.mjs` instead (`... timeout literal - use cfg (bin/infra/config.mjs)`), and the exemption regex `envMs\(|process\.env` becomes `cfg\(|process\.env` (synthetic case (b) uses `cfg(`).
- `docs/spec/memory/adapters.md`: env list at line 109; line 44 (`SessionEnd` timeout 10 s, independent).
- `docs/spec/memory/guards.md`: lines 45 and 124 cite `guard-check.mjs:19` and `guard-limits.mjs:7`.
- `README.md`: env list at lines 82-83, plus a pointer to `config/defaults.json` as the full list.
- `CHANGELOG.md`: skipped, `/changelog` writes it.

## Tests

- New `bin/infra/config.test.mjs` (seam: `cfg` and the file):
  - file shape: every key has `default` and `env`; the key name carries a unit suffix for numeric keys.
  - env override wins (numeric and string).
  - bad env falls back to the default (`x`, `0`, `-2`, `2.5`, empty); this re-covers the `envMs` cases of `env.test.mjs:5-8`.
  - no env name appears twice.
  - hook timeouts: hooks without a `timeout` are skipped (only `hooks/hooks.json:62,85,96,115,136,156` carry one); every `guard run` hook with a `timeout` has `timeout * 1000 === timeouts.adapter_ms` default and `> timeouts.guard_dispatch_ms` default; every hook `timeout * 1000 >= timeouts.adapter_ms` default.
- Env reaches the call site (spawn `node bin/bank.mjs` or call the reader with the env set; one test per kind, each fails if the site still reads a constant):
  - windows: `BANK_SLICE_DAYS=1` shrinks the cutoff in `sliceFor` (`ledger.mjs:137`) and the header (`:142`) reads `last 1 days`; `BANK_TRANSCRIPT_FRESH_MS` (superseded by `BANK_SESSION_IDLE_MS`) flips `eligible` (`log-sweep.mjs:17`).
  - timeouts: `BANK_SWEEP_LOCK_STALE_MS` flips the stale decision at `log-sweep.mjs:69`; `BANK_GIT_TIMEOUT_MS` reaches `gitMs()` (`git.mjs:7`).
  - context: `BANK_CTX_WARN_TOKENS=1000` makes `context-check` warn on a 10k-token transcript (`context-check.mjs:44`); `BANK_TURN_NUDGE_TURNS=2` nudges on turn 2 and the message says "2 user turns" (`:19,25`).
- New rules in `bin/map.test.mjs`, each with a synthetic-input test like `checkTimeoutLiterals` (`:601-615`):
  - In `bin/` non-test files (not `testkit.mjs`), a file env name appears only in `bin/infra/config.mjs`: the rule matches `process.env`, `envMs(` and the injected form, regex `\benv(\.|\[)NAME` (`skill.mjs:14,56` use `env.CLAUDE_CONFIG_DIR`); one reader path per key.
  - In `adapters/` non-test files, the numeric values of the keys the adapters read (`timeouts.adapter_ms` = 5000, `context.warn_tokens` = 185000) appear as no literal: this is the drift guard for a copied default.
    It is limited to these two keys: the other defaults (2, 7, 10, 20, 90) collide with unrelated literals such as `JSON.stringify(..., null, 2)` (`adapters/opencode/bank.js:21`, `adapters/pi/bank.ts:35`).
- Pins stay unchanged because defaults do not change: `bin/infra/paths.test.mjs:21-28`, `bin/feature/guard-limits.test.mjs:14-17` (the `2.5` junk case is why the numeric rule is positive integer), `bin/feature/context-check.test.mjs:11,16`, `bin/feature/log-sweep.test.mjs:13-14,37`.
- Adapter tests (`adapters/*/bank.test.mjs`): a copy of the adapter in a tmp tree with no `config/` and with an unparsable `config/defaults.json` loads, does not throw, logs one error line and spawns nothing for the event.
- `bin` test: with `config/defaults.json` missing in a tmp copy of the tree, `bin/bank.mjs context` exits non-zero with a one-line error naming the file.
- Test fixtures need `config/`: `roots.mjs:12` calls `cfg` at import, so a tmp framework copy without `config/defaults.json` fails every spawn.
  - `bin/feature/check.test.mjs:88` and `bin/feature/context.test.mjs:55` copy only `bin/` into a tmp framework (`context.test.mjs:57` expects exit 0); both also copy `config/`.
  - `adapters/opencode/bank.test.mjs:367` (`stubPlugin`) and `adapters/pi/bank.test.mjs:491` copy only the adapter file; under the adapter failure rule they would skip every spawn, so each writes `config/defaults.json` into the copy.
- Live smoke before merge (rule `live-smoke-before-merge`), on pi and on opencode, real session:
  - the adapter reads the file: change a file value in a throwaway checkout and see it take effect.
  - the env override wins: `BANK_CTX_WARN_TOKENS=1000` produces the context warning on turn 1 and again on turn 2 and 3 of one live session (opencode keeps it in the system prompt; pi re-checks per `agent_settled`).
  - the missing file degrades: with `config/defaults.json` removed from the throwaway checkout, the adapter does not throw, logs one error line once, spawns no `bin/bank.mjs` and the turn completes with no injection.
  - a bin-side override through a Claude Code hook: in a live Claude Code session (hooks run `bin/bank.mjs` from the checkout) with `BANK_TURN_NUDGE_TURNS=2`, the turn nudge appears after the 2nd user turn instead of the 10th.

## Out of scope

- Caps, analysis thresholds, layout (stay beside the owner).
- A user config file such as `~/.config/luna-bank/config.json`: the user did not ask; env only.
- Moving the `CTX_WARN` decision fully into `bin/`: rejected, larger change and an extra spawn per `agent_settled` in pi.
- Negative or fractional adapter env values: adapters keep today's `Number(env) || fileValue` behaviour.
