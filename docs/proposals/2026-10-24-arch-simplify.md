# Architecture simplify: dead code, test layout, bank.mjs split

Status: accepted; steps 1-3 done (step 3: 2026-10-25).
Date: 2026-10-24.

## Problem

Session `804da65f` (curate-stage-commit, 2026-10-24) cost about 19.6M tokens.
Test output was small; the cost was locality: changing curate meant reading about 1,500 lines in about 10 files, and 12 cold subagents re-read them.
`bin/curate.mjs` was read whole 54 times and `bin/curate.test.mjs` (740 lines) 35 times.
The suite takes about 35 s (`bank.test.mjs` 33 s, `curate.test.mjs` 17 s), so agents ran the full suite instead of one file.
`bin/bank.mjs` (1219 lines) hides about 12 modules, and dead or one-off code sits next to product code, which also makes `docs/map.md` dense.

## Decisions

### Step 1: dead code

- Delete the legacy `curate prep` (`curatePrepProject`, `findRepoRoot`, the old `--all` loop) and its tests.
- Rename `curate prep --units` to `curate prep`; drop the `--units` flag, no alias; update callers (`agent-skills/curate/SKILL.md`, `eval/curate-pilot/run.mjs`, `docs/map.md`, `README.md`, `docs/spec/memory/curator.md`).
- Delete `sync --dry`, the `BANK_GIT_GUARD_COAUTHOR` branch in `gitGuard()`, `adapters/opencode/probe.js`, `eval/results/*.json`, `agent-skills/handoff/agents/openai.yaml`, `.lavish/`.
- Move `bin/session-audit.mjs` and its test to `tools/`; the test command becomes `node --test --test-reporter=dot bin/ adapters/ tools/`; drop it from `docs/map.md` except one line.
- Keep `log-close`: `/log` final stamps `closed:` so `logState()` takes the log without the 45 min wait.
- Keep: opencode adapter and its extras (`mirror()`, `context paths`, `context rules --global`), semantic search, `eval/curate-pilot/` (base for future pilots), skills `redesign` and `changelog`.

### Step 2: test layout

- Shared helpers (`tmp`, `put`, `g`, `run`, `mkbank`, log/stub/transcript builders) in `bin/testkit.mjs`; not under a `test/` dir, which `node --test` would run.
- Split `bin/bank.test.mjs` and `bin/curate.test.mjs` by module: context, check, backlog, stub, guards, sync, recent, curate-prep, curate-validate, curate-verify, curate-commit.
- Call functions in-process only where they are pure (`rulesOutput`, `indexOutput`, `checkData`, `items`, curate pure helpers).
- Hooks (stdin JSON), exit codes, sync, stub writing stay CLI-spawned.
- Done when: each test file is at most about 400 lines, the full suite runs in at most 15 s, and one file runs alone in a few seconds.
- No line-count warning for test files.

### Step 3: split bank.mjs (done 2026-10-25)

- Candidate modules: `logs.mjs` (log/stub naming, fields, curated, noise), `backlog.mjs`, `stub.mjs`, leaf fs/git/sync helpers; `bank.mjs` keeps only dispatch, which removes the `curateCmd` ctx bag and the import cycle.
- `BANK` stays a const in leaf `bin/paths.mjs`; no parameterisation (user 2026-10-24, reverses the earlier plan).
- Shipped: flat modules in `bin/`: `paths.mjs` (leaf), `frontmatter.mjs`, `logs.mjs`, `backlog.mjs`, `context.mjs`, `recent.mjs`, `stub.mjs`, `guards.mjs`, `check.mjs`, `sync.mjs`.
- `bin/bank.mjs` went from 1074 lines to about 130 (usage plus dispatch, lazy dynamic imports of setup, serve, search, curate).
- `curateCmd(sub, args)` takes no ctx bag; `curate.mjs`, `serve.mjs`, `setup.mjs` import leaf modules directly; no module imports `bank.mjs`.
- Dedup folded in: one owner for the knowledge walk, the bank git wrapper (`gitBank()`) and the frontmatter regex (`FM_RE`).
- `docs/map.md` Entry points lists each module with its key exports.

## Rejected

- In-process calls for all tests in step 2: process-global state (`git()` without `cwd` at `bank.mjs:21`, `process.cwd()`, `homedir()`, direct stdout writes) would need chdir/env/stdout capture and serial tests; deferred to step 3.
- Deleting opencode extras and semantic search: user still uses both.
- Deleting `curate-pilot`: user keeps it as the base for future pilots.
- Line-count warning on test files: user declined.

## Process

One worktree per step from `origin/main`, merged into `arch-simplify-1024` (`.worktrees/arch-simplify-integration`), tests run there, PR to main after user approval.
