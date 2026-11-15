# Episodic Auto-Capture Port Plan

Supersedes the file layout and the record content of `work/luna-bank-framework/docs/episodic-auto-capture-hook-spool-plus-compression/2026-10-31-episodic-auto-capture-plan.md` (the old plan); task bodies, test expectations and review rulings in the old plan stay the reference for each task listed below.
Spec: `docs/proposals/2026-10-31-episodic-auto-capture.md` ("Update 2026-11-01" wins over the older text).
Backlog item: `episodic-auto-capture-hook-spool-plus-compression`, claimed by branch `episodic-capture-1031`, PR 198.

## Why a new plan
`main` moved 362 commits and split flat `bin/*.mjs` into `bin/entity`, `feature`, `infra`, `source`, `cmd`; PR 198 conflicts in 22 files (tests, `docs/map.md`, `docs/spec/memory/adapters.md`, `hooks/hooks.json`, `bin/registry.mjs`).
The user also changed the record content on 2026-11-01.
Merging the old tree cannot work: main deleted the files the PR edits.

## Scope (user decisions)
- In: always-kept stub for every session (also sessions that wrote a log); sweep for sessions whose end hook never ran.
- Record: keep `user turns:`, `tool uses:`, `user:`, `denied:`, `bank writes:`, `signals:`; drop `assistant final:`; add `started:`, `closed:`, `branch:`, `files modified:` (`t<k>` `L<n>`, no intent), `files read:`, `backlog:` (claimed item title + first paragraph of its Intent).
- Out: loading recent sessions into context at SessionStart (a later item); per-file intent; Bash command capture.

## Defaults the user may veto
- `backlog:` first paragraph = the item's `Intent:` line, cut at 300 chars.
- Stub write goes through a temp file and `rename`: `SessionEnd`, `PreCompact` and a sweep can write the same stub, and "rewrite every run" raises the write count.
- The sweep risks from review round 1 stay documented, not fixed: a sweep outliving the 10-minute lock, a transient `logStub` failure entering the ledger, `closed:` set early for a session idle over `TRANSCRIPT_FRESH` that later resumes.

## Constraints from the new layout
- Imports point down only: `cmd` -> `feature` -> `entity` -> `infra`; `source` imports `infra` only; `tools/` imports `bin/infra` only; adapters never import `bin/` (`bin/map.test.mjs`, `structure[...]`).
- One owner per format: `-stub-` literal only in `bin/entity/stub.mjs`; `^session:`/`^cwd:` only in `bin/entity/log.mjs`; `.cache` paths only through `bin/entity/cache.mjs` (`cacheRoot`, `ensureCache`); secret regexes only in `bin/infra/secrets.mjs`.
- Hot path: a command named in `hooks/hooks.json` or spawned by an adapter imports nothing cold; `bin/registry.mjs` loads commands lazily, so `log-sweep` must not be imported statically.
- Run `graphify extract . --code-only --no-viz` in the worktree before querying; `bin/feature/log-stub.mjs` `scanSession` is not exported, so tests go through the CLI.

## Port map (old -> new)
| Old | New |
|---|---|
| `bin/stub.mjs` (`logStub`, `scanSession`, `stubRun`, `SOURCES`) | `bin/feature/log-stub.mjs` |
| `bin/stub.mjs` renderers (`stubSec`, `stubBody`, `USER_MAX`, `ASSISTANT_MAX`), `bin/logs.mjs` stub helpers (`isStub`, `stubId`, `stubName`, `extractSignals`, `stubNoise`) | `bin/entity/stub.mjs` |
| `bin/stub-{claude,pi,opencode}.mjs` | `bin/source/{claude,pi,opencode}.mjs` |
| `bin/logs.mjs` (`logs`, `logState`, `recentLine`, `TRANSCRIPT_FRESH`, `CLOSED_TOLERANCE`) | `bin/entity/log-list.mjs` (the two constants are not exported yet) |
| `bin/logs.mjs` (`closedMs`, `setClosedFrontmatter`, `sessionOf`) | `bin/entity/log.mjs` (`startedMs` is new, beside `closedMs`) |
| `bin/paths.mjs` (`branch`, `project`) / (`mds`, `isDir`, `load2`) / (`ensureCache`) | `bin/infra/git.mjs` / `bin/infra/fs.mjs` / `bin/entity/cache.mjs` |
| `bin/secrets.mjs` | `bin/infra/secrets.mjs` (test in the existing `bin/infra/secrets.test.mjs`) |
| `bin/recent.mjs` | `bin/feature/recent.mjs` |
| `bin/sweep.mjs`, `bin/cmd/log-sweep.mjs` | `bin/feature/log-sweep.mjs`, `bin/cmd/log-sweep.mjs` (imports only the feature) |
| `bin/*.test.mjs` | next to the new module (`bin/feature/log-stub.test.mjs`, `bin/entity/*.test.mjs`, `bin/source/*.test.mjs`) |

Home facts on `main`: `SOURCES` at `bin/feature/log-stub.mjs:25`; end-of-session test is the hardcoded `isSessionEnd` at `:151`; the "log written -> drop stub" line is `:162` (`if (!sig) { if (wrote && stub) rmSync(...); if (wrote || stub) return; }`); `stubNoise` at `bin/entity/stub.mjs:43`; nudge at `bin/feature/context.mjs:54`; `recentData` at `bin/entity/log-list.mjs:37`; `SessionStart` hooks at `hooks/hooks.json:3-46`; opencode `setup` at `adapters/opencode/bank.js:24`; pi `session_start` at `adapters/pi/bank.ts:88`.
Re-find every line number in the worktree before editing: they drift.

## Phase 0: reset the branch onto main (no force push)
1. `git fetch`, then in the worktree `git merge --no-commit origin/main`; set the tree to `origin/main` (`git checkout origin/main -- .`, remove files main deleted), commit as the merge. PR history stays, the PR diff becomes only the new work.
2. `node --test --test-reporter=dot bin/ adapters/ tools/` and `node bin/bank.mjs check` on that tree: record the baseline.
3. Keep the old implementation readable at `origin/episodic-capture-1031` (`git show origin/episodic-capture-1031:bin/stub.mjs`) as the reference while porting.
4. Ask the user before any push.

## Phase A: stub record
Each task: red test on assertion first, then code, then green; old plan task body gives the test expectations.
- A1 Secrets rule R16 in `bin/infra/secrets.mjs` (old Task 1).
- A2 Sources: `bin/source/claude.mjs` exposes `gitBranch`; `bin/source/pi.mjs` and `bin/source/opencode.mjs` map the read tool and `file_path` (old Tasks 2-4). Drop the `message.id` carry: intent is gone.
- A3 Counts: `logs()` in `bin/entity/log-list.mjs`, nudge in `bin/feature/context.mjs`, `recent` stub count in `bin/feature/recent.mjs`; count only stubs that are not `stubNoise` (old Tasks 5-7).
- A4 `started:` and the stub filename from the first record timestamp (`startedMs` in `bin/entity/log.mjs`); `closed:` = last record timestamp (old Tasks 8-9).
- A5 Dead-cwd resolution and branch fallback in `bin/feature/log-stub.mjs` (old Task 10).
- A6 Always-keep and rewrite every run: change the `:162` line, keep the header text "session wrote a log" so `stubNoise` still classes log-paired stubs as noise; `curated:` kept only while content is unchanged; write via temp file and `rename` (old Tasks 11-12).
- A7 Drop `assistant final:`: remove it from `stubBody` and `ASSISTANT_MAX` in `bin/entity/stub.mjs`; update the curator hint line; `rg` skills, hooks, protocol and tests for any consumer of `assistant final` before deleting (old Task 13 flips the remaining contract tests).
- A8 Files sections: pure `renderFiles` in `bin/entity/stub.mjs` (one 4 KB cap, modified entries first, `(+k omitted)`); `scanSession` collects modified and read with `t<k>` and `L<n>`; no intent (old Tasks 14, 15, 17; old Task 16 dropped).
- A9 `backlog:` line (new): resolve the item whose `.claim` holds the session branch, read its title and Intent paragraph, cap 300 chars, absent without a claim; parser in `bin/entity/backlog.mjs` if it already owns the item format, else extend it there; test with a claimed and an unclaimed branch.
- A10 Curate-side check: files sections and `backlog:` are never signals and never make a stub non-noise (old Task 18).
- A11 Docs: `docs/spec/memory/adapters.md` stub contract, `docs/map.md` stub lines and module lines, ADR 0032 amendment wording if it names `assistant final` (old Tasks 19-20; re-find the target lines).
- A12 Measure and live smoke (a): `tools/capture-measure.mjs` (imports `bin/infra` only); remove a worktree, end the session, check the stub has project, branch, files and backlog (old Tasks 21-22).

## Phase B: sweep
- B1 `list(sinceMs)`, `idOf`, `SWEEP_EVENT` in `bin/source/claude.mjs` and `bin/source/pi.mjs` (old Tasks 24-25).
- B2 Sweep event is an end event in `bin/feature/log-stub.mjs` (replaces the hardcoded `isSessionEnd` at `:151`); `logStub` reports whether it wrote (old Tasks 27-28). `recent` orders by `closed:` then `started:` (old Task 23).
- B3 Export `TRANSCRIPT_FRESH`, `CLOSED_TOLERANCE` from `bin/entity/log-list.mjs` and `closedMs` from `bin/entity/log.mjs`; pure eligibility in `bin/feature/log-sweep.mjs` (old Task 29).
- B4 Ledger `.cache/sweep-seen` and lock `.cache/sweep.lock` through `cacheRoot` (`bin/entity/cache.mjs` already gitignores `.cache`; old Task 26 is obsolete); `sweep()` run with cap 20, 7 days (old Tasks 30-31).
- B5 Wiring: `bin/cmd/log-sweep.mjs` descriptor and a lazy `bin/registry.mjs` entry; one `SessionStart` command in `hooks/hooks.json`; opencode `setup` and pi `session_start` spawn `log-sweep --bg` detached; `structure[hotpath]` and `structure[boundary]` stay green (old Tasks 33-36).
- B6 Docs for `log-sweep`, final measurement, live smoke (b): kill a session without `SessionEnd`, start another, check the next `SessionStart` wrote its record (old Tasks 32, 37).

## Phase C: merge gate
- Full suite and `node bin/bank.mjs check` green on the head; name which suites ran on which head (ready-to-merge-claim).
- `git fetch` and merge `origin/main` again; resolve conflicts before review.
- User approval before push and before merging PR 198.
- After merge: pull `main` in the main checkout, `bank setup`, `bank backlog done episodic-auto-capture-hook-spool-plus-compression`.

## Open
- Backlog cap 300 chars, atomic stub write, sweep risks left documented: user veto wanted before Phase A starts.
