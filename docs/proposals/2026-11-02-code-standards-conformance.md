# Code conformance to the four new coding rules

Status: accepted, plan pending
Backlog: `chore-code-matches-new-coding-standards`
Standards edit: `rules/CODING_STANDARDS.md` (environment assumption, shared mechanism, one reason to change, enforcement).

## Problem
A code audit (2026-11-02) found a few places that break the new rules.
Tests pass and the import structure holds; the gaps are values and helpers outside their owner.

## Findings (checked by grep and read)
- **Timeouts.** `git()`, `pull-main` and the opencode adapter already read an env override. Literals remain at:
  - `bin/infra/git.mjs:17` (`gitBank`, 60000)
  - `bin/feature/sync.mjs:31` (60_000)
  - `bin/feature/curate/repo-grep.mjs:28,170,192,211` (2000, 10000)
  - `bin/source/opencode.mjs:14` (10000)
  - `bin/feature/git-guard.mjs:18` (default parameter 2000)
  - `bin/feature/search.mjs:18,272` (`timeoutMs` 60000 and 120000; `BANK_EMBED_BUDGET_MS` covers only the budget at line 191)
  - `adapters/pi/bank.ts:16` (5000, no env override; opencode has `BANK_ADAPTER_TIMEOUT_MS`)
- **Not violations.** `bin/infra/git.mjs:8`, `bin/feature/pull-main.mjs:10-11` and `adapters/opencode/bank.js:13` already read an env override. `busy_timeout=5000` in `search.mjs:114` is a SQLite pragma string. The 50 ms flush delay in `bin/cmd/sync.mjs:17` is not a limit on external work.
- **Empty catch.** `bin/entity/skill.mjs:58` swallows a parse error with `catch {}`. `bin/source/opencode.mjs:15` returns `null` on error: a defined fallback, allowed.
- **One reason to change.** `bin/feature/curate/lib.mjs` (456 lines) mixes constants, pure text helpers, run-dir helpers and `buildRolePrompt`.
- **Enforcement.** The old timeout bank rule was text only, so code drifted. No structure test covers it.
- **Map.** `docs/map.md` "Modules" repeats what the generated `docs/overview/09-module-catalog.html` already holds, with a drift test; two sources can disagree.

## Decision
1. **Timeouts.** One helper `envMs(name, fallback)` in `bin/infra/util.mjs` returns the env value as a number, else the fallback. Every literal above calls it with its own env name. `adapters/pi/bank.ts` reads `BANK_ADAPTER_TIMEOUT_MS` like opencode (adapters never import `bin/`, so each keeps its own read).
2. **Structure test.** `structure[timeouts]` in `bin/map.test.mjs` fails on a line in `bin/` or `adapters/` non-test sources where a name containing `timeout` (option, variable or default parameter) is set to a value with a numeric literal and no env read (`envMs(` or `process.env`). Comments, the SQLite `PRAGMA busy_timeout` string and `bin/cmd/sync.mjs` (50 ms flush) are exempt. A literal passed as a call argument (`run(..., 5000)` in `git-guard.mjs`) is not machine-checkable: it is fixed once and named a review item.
3. **JSON.** `readSkillOverrides` reads each file through `readJson()` from `bin/infra/util.mjs`. A missing settings file (`ENOENT`) is skipped, since most of the three paths are absent; any other error is written to stderr and the file is skipped. No empty `catch`.
4. **Split `lib.mjs`.** Split by reason to change, keeping each export's callers unchanged through direct imports (no re-exports, as the map already states). Target groups: constants and layer helpers; pure text and section helpers; run and report helpers; role prompt. Boundaries are fixed in the plan from `graphify query` of callers.
5. **Map.** Cut the "Modules" list in `docs/map.md` to a pointer at the module catalog. Keep `map.test.mjs` passing (it checks backticked names).
6. **Standards edit** (`rules/CODING_STANDARDS.md`) ships in the same PR, committed first.

## Rejected
- **Raise all timeouts to one large value.** Hides slow calls; the rule is about ownership and override, not size.
- **A line-count cap for modules.** Size is a signal to re-run the placement test, not a rule; a cohesive 450-line file beats two badly cut files.
- **Fix bank data warnings here** (rules/global size, context total, index cap, one log heading, one note line ref). Bank content, not code; goes through `/curate` or the user.

## Done when
No timeout literal outside the helper, `structure[timeouts]` passes and fails on a planted literal, `readSkillOverrides` has no empty catch, `lib.mjs` is split with all tests green, the map points at the catalog, and `node --test --test-reporter=dot bin/ adapters/ tools/` plus `node bin/bank.mjs check` show no new warning.
