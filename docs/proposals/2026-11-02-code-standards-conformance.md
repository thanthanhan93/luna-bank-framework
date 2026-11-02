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
- **Empty catch.** 31 `catch {}` in non-test sources, nearly all fail-open by design (probe, cleanup, hook path: `context` always exits 0). The first wording of the rule ("never an empty catch") contradicted that, so the rule now says: the fallback is set before the `try`; an error that silently changes a stored-data result is reported. One site breaks it: `bin/entity/skill.mjs:58` drops a malformed settings file with no trace. `bin/source/opencode.mjs:15` returns `null` (defined fallback).
- **One reason to change.** `bin/feature/curate/lib.mjs` (456 lines) mixes constants, pure text helpers, run-dir helpers and `buildRolePrompt`.
- **Enforcement.** The old timeout bank rule was text only, so code drifted. No structure test covers it.
- **Map.** `docs/map.md` "Modules" repeats what the generated `docs/overview/09-module-catalog.html` already holds, with a drift test; two sources can disagree.

## Decision
1. **Timeouts.** New leaf `bin/infra/env.mjs` (no imports) exports `envMs(name, fallback, env = process.env)`: the env value when a finite number > 0, else the fallback. Each env name has one owner that exports a getter; callers import the getter, no caller repeats a default:
   - `gitMs()` in `bin/infra/git.mjs`: `BANK_GIT_TIMEOUT_MS`, default 2000; used by `git()`, `git-guard`, `repo-grep` rev-parse and `pull-main` local probes (its private default 5000 goes away: the divergence is a copy of one invariant).
   - `gitLongMs()` in `bin/infra/git.mjs`: `BANK_GIT_LONG_TIMEOUT_MS`, default 60000; used by `gitBank` and `sync.mjs` `runGit`.
   - `BANK_OPENCODE_TIMEOUT_MS` (10000) owned by `bin/source/opencode.mjs`; `BANK_GREP_TIMEOUT_MS` (10000) by `repo-grep.mjs`; `BANK_GH_TIMEOUT_MS` (5000) by `git-guard.mjs`; `BANK_EMBED_INDEX_TIMEOUT_MS` (120000) by `search.mjs`.
   - `ollamaEmbed`'s unused default `timeoutMs = 60000` is removed: both callers pass it.
   - Private numeric-env parses (`log-sweep.mjs:23`, `pull-main.mjs:10-11`, `git.mjs:8`, `search.mjs:259`) move to `envMs`.
   - `adapters/pi/bank.ts` reads `BANK_ADAPTER_TIMEOUT_MS` at call time, like `adapters/opencode/bank.js:13` (adapters never import `bin/`).
2. **Structure test.** `structure[timeouts]` in `bin/map.test.mjs` fails, case-insensitively, on a line in `bin/` or `adapters/` non-test sources where a name containing `timeout` is set (`:`, `=`) to a numeric literal with no `envMs(` or `process.env` on the line. `busy_timeout=5000` and `setTimeout(r, 50)` do not match the pattern, so no exemption list. A literal passed as a call argument is not machine-checkable: a review item.
3. **JSON.** `readSkillOverrides` reads each file through `readJson()` from `bin/infra/util.mjs`. A missing file (`ENOENT`) is skipped, since most of the three paths are absent; any other error is written to stderr and the file is skipped.
4. **Split `lib.mjs`** into five modules in `bin/feature/curate/`, by reason to change: `target.mjs` (skill and layer target shapes), `schema.mjs` (labels, statuses, batch and report validation), `sections.mjs` (section slicing, unit pairing and text), `role-prompt.mjs` (role sections and prompt), `reports.mjs` (report and group readers, outcomes, problems). Callers import the owning module directly; `lib.mjs` is deleted in the same task. `sameText` has no caller outside `lib.mjs`: deleted with its `docs/map.md` mention.
5. **Standards edit** (`rules/CODING_STANDARDS.md`) ships in the same PR, committed first.

## Out of scope
- `maxBuffer` caps (`git.mjs:17`, `sync.mjs:31`) and other size limits: no observed failure; the rule names them, a later pass can take them.
- Cutting the `docs/map.md` Modules list to a catalog pointer: no rule covers it, the section holds facts the catalog lacks (exports, used-by, hot-path), and open branches edit the map.

## Rejected
- **Raise all timeouts to one large value.** Hides slow calls; the rule is about ownership and override, not size.
- **A line-count cap for modules.** Size is a signal to re-run the placement test, not a rule; a cohesive 450-line file beats two badly cut files.
- **Fix bank data warnings here** (rules/global size, context total, index cap, one log heading, one note line ref). Bank content, not code; goes through `/curate` or the user.

## Done when
No timeout literal outside the helper, `structure[timeouts]` passes and fails on a planted literal, `readSkillOverrides` reports a malformed file, `lib.mjs` is replaced by five modules with all tests green and `node eval/run.mjs --dry` passing, and `node --test --test-reporter=dot bin/ adapters/ tools/` plus `node bin/bank.mjs check` show no new warning.
