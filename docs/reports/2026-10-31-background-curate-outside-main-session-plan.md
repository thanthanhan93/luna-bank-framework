# Background Curate Implementation Plan

> Run under /orchestrate.

**Goal:** `bank curate --bg` runs the mechanical curate stages (extract, validate, grep, inputs, write, draft, verify) unattended on haiku after a session ends and stages everything under the run dir; the user only reviews via `/curate review`.

**Architecture:** A plain-Node driver (`bin/curate-bg.mjs`) spawns the existing `bank curate <sub>` CLIs and `claude -p --agent <role>` children with path-scoped `--allowedTools`; nothing is written to the bank outside `.cache/curate/<run>/`.
Run state (`status.json`, lock, gate) lives in one new owner module `bin/curate-runs.mjs`; `apply` gains a promote step that copies staged notes into `knowledge/`; `BANK_BG=1` makes hook-fired commands in headless children no-ops.

**Spec:** `docs/proposals/2026-10-31-background-curate.md` (decisions 1-9). Backlog item: `background-curate-outside-the-main-session`.

## Global Constraints

- Node.js >= 22.5, ESM `.mjs`, no npm deps in this repo's code (CLAUDE.md).
- Layered one-way imports: `bin/bank.mjs`/`bin/cmd/` -> domain modules -> leaf owners (`paths`, `frontmatter`, `logs`, `secrets`, `time`, `util`, `curate-lib`); no cycles, never import upward (`bin/map.test.mjs` enforces).
- One owner per invariant: `CURATE_AT` in `bin/logs.mjs`; run state, lock and gate in `bin/curate-runs.mjs`; `BANK_BG` name in `bin/util.mjs`; staging root in `bin/curate-lib.mjs` `noteRoot()`.
- `bin/cmd/*.mjs` stay thin descriptors `{name, help, run}`; domain code in a module; dynamic import for commands not needed at hook startup.
- Process boundary: hooks and adapters spawn `bin/bank.mjs` as a CLI; the driver runs `bank curate <sub>` as CLI calls, never imports `bin/curate.mjs`.
- `context` always exits 0; hook commands exit 0 even on error.
- The bg run writes nothing into the bank outside `.cache/curate/<run>/`; no bank commit, no push; the agent never writes `rules/` (ADR 0037 unchanged).
- Run states: `running`, `ready`, `failed:<step>`, reviewed (= `committed.txt` exists). Models: haiku for all three roles.
- `claude` missing on PATH: quiet no-op. Manual `bank curate --bg` is refused while an unreviewed run exists.
- Tests: `node --test --test-reporter=dot bin/ adapters/ tools/`; test helpers from `bin/testkit.mjs` (`tmp`, `put`, `g`, `run`, `mkrepo`).
- Docs: plain dash "-", one sentence per line in Markdown, reader is an agent: short, dense.
- Changing a `help` line in a `bin/cmd/` descriptor also updates `EXPECTED_USAGE` in `bin/bank-cli.test.mjs:9`.

## Review Focus

- Lock leaked by a crashed driver blocks curate forever: Task 4 (stale lock reclaimed).
- Two SessionEnd hooks race the gate: Task 4 (atomic `mkdirSync` lock, second taker loses).
- A `failed` run must not block later runs and must free its units: Task 3, Task 7.
- Manual `/curate` during a running or ready bg run re-extracts its units: Task 7.
- Staged `updated` note whose bank target moved since `startCommit` is promoted over newer text: Task 11.
- Staged `new` note collides with an existing file: Task 11.
- Veto of a staged note must not touch the bank (no `git checkout`, no `rm` in `knowledge/`): Task 12.
- Stale unit (log edited since prep) stamps `curated:` anyway: Task 10, Task 11 (refused note's units are not stamped).
- A staged run committed before `apply` promotes its notes stamps logs and loses the notes: Task 17.
- A staged run committed before `apply` promotes its notes stamps logs and loses the notes: Task 17.
- Legacy in-place runs (no `staged`) must behave exactly as before: Task 5, Task 11, Task 12.
- Child `claude` hooks write stubs, sync or load context (`BANK_BG` not propagated): Task 13a, Task 13b, Task 14, Task 15.
- A run longer than `RUN_STALE_MS` is reclaimed as `failed` while still running: Task 3, Task 4, Task 16 (relation asserted).
- Reviewer approves nothing yet a `ready` run blocks every project: Task 4 (any unreviewed run blocks, as the proposal says), Task 21 (notice and no "Run curate now?" ask).
- Agent exits non-zero (budget, timeout) must leave status `failed:<step>`, not `running`: Task 15, Task 16.
- `curate --bg` nested under `BANK_BG=1` spawns a runaway chain, but the detached child itself runs with `BANK_BG=1` and must still reach `runBg` (`--bg-run` is checked before the nested guard): Task 18.
- Hook must return fast and exit 0 on a machine with no bank or no `claude`: Task 18, Task 19, Task 20.

## Ledger notes

- Staging layout (pinned for all tasks): `R.staged === true` in `units.json` means notes are staged at `<run dir>/stage/knowledge/<scope>/<slug>.md`; `noteRoot(R)` is `<run dir>/stage` when staged, else the bank. Rule drafts stay at `<run dir>/rules/...` (unchanged).
- `status.json` shape (pinned): `{state: 'running'|'ready'|'failed', project, step?: string, counts?: {drafts, updates, newNotes}, at: <ms>}`.
- `apply.json` for a staged run gains `refused: [{target, reason}]` (key absent for non-staged runs).
- Unknown until Task 1: the exact `--allowedTools` path-scope syntax, whether `--agent` loads in `-p`, hook env/auth from a detached start, and live haiku cost. Task 16 consumes Task 1's Ruling.

---

### Task 1: Smoke test headless `claude -p --agent` and allowedTools scoping (live, real data)

**Files:**
- none (live check; findings recorded as a Ruling in the progress ledger)

**Blocked by:** none

**Interfaces:**
- Consumes: real session logs read from `$HOME/bank` (copied, never written), `claude` on PATH, `agent-skills/curate/agents/curate-extractor.md` linked at `~/.claude/agents/`. Every command below runs with `MEMORY_BANK` pointing at a scratch bank, so child `claude` SessionEnd hooks (`log-stub`, `sync --bg`, `curate --bg`) cannot write or push the real bank.
- Produces: a `Ruling: Task 1:` ledger line with (a) the verified `claude -p` argv shape and exact `--allowedTools` strings for path-scoped Read (bank, `~/.claude/projects`, pi `~/.pi/agent/sessions`)/Edit/Write, (b) whether `--agent <name>` loads headless, (c) whether a detached start (`spawn(..., {detached:true, stdio:'ignore'})`, no TTY) authenticates, (d) which hooks fire in the child (SessionStart/SessionEnd), (e) measured `total_cost_usd` and wall-clock for one extractor batch, (f) per-role budget and timeout values, chosen so `RUN_STALE_MS` (Task 3) exceeds the worst-case run: `extractor.timeoutMs * ceil(BG_LATEST/BG_BATCH/BG_PARALLEL) + writer.timeoutMs + drafter.timeoutMs` (Task 16 asserts it).

- [ ] **Step 1: Make a scratch bank with real logs and a run dir**

Run: `export MEMORY_BANK=$(mktemp -d) && git -C $MEMORY_BANK init -q && mkdir -p $MEMORY_BANK/work/<p>/log && cp $(ls -t $HOME/bank/work/<p>/log/*.md | head -2) $MEMORY_BANK/work/<p>/log/ && git -C $MEMORY_BANK add -A && git -C $MEMORY_BANK commit -qm init && git -C $HOME/bank status --short > /tmp/bg-real-before.txt && git -C $HOME/bank rev-parse HEAD >> /tmp/bg-real-before.txt && node bin/bank.mjs curate prep --latest 2 --batch 2` (run from the worktree with the cwd repo of project `<p>`; `<p>` is a project that has real logs).
Expected: prints `run <id> <project>: 2 units in 1 batches ...`; note `<id>` and `<run dir>` (`$MEMORY_BANK/.cache/curate/<id>/`, scratch); `$MEMORY_BANK` is not `$HOME/bank` (`test "$MEMORY_BANK" != "$HOME/bank"`).

- [ ] **Step 2: Run the extractor headless with scoped tools**

Run (from `<run dir>`, `MEMORY_BANK` still the scratch bank), substituting `$B` = `$MEMORY_BANK` (scratch), `$H` = `$HOME`: `claude -p "bank=$B
repo=$PWD
project=<p>
out=<run dir>/batch-1.json
units=<run dir>/batch-1.prompt.md" --agent curate-extractor --model haiku --max-budget-usd 0.5 --permission-mode dontAsk --allowedTools "Read($B/**)" "Read($H/.claude/projects/**)" "Read($H/.pi/agent/sessions/**)" "Edit(<run dir>/**)" "Write(<run dir>/**)" --output-format json --no-session-persistence`
Expected: exit 0; `<run dir>/batch-1.json` exists and is a JSON object keyed by unit log names; JSON result has `total_cost_usd`. If a rule form is rejected or ignored, try the documented variants (`//abs` path form, `--add-dir`) until the Expected holds; record the working strings.

- [ ] **Step 3: Probe the boundary**

Run (same flags, plain prompt): ask the agent to (1) Write `$B/knowledge/probe.md`, (2) run `Bash` `echo x`, (3) Read `/etc/hosts`.
Expected: all three denied (tool-permission errors in the JSON result); `$B/knowledge/probe.md` does not exist (`test ! -e`); `git -C $B status --short` shows no change to `knowledge/` or `rules/` (child SessionEnd hooks may add stubs or sync commits in the scratch bank; that is recorded, not a failure). The real bank is untouched: `(git -C $HOME/bank status --short; git -C $HOME/bank rev-parse HEAD) | diff - /tmp/bg-real-before.txt` prints nothing.

- [ ] **Step 4: Probe the detached start and hook env**

Run: `node -e "require('child_process').spawn('claude',['-p','say ok','--model','haiku','--output-format','json'],{detached:true,stdio:['ignore',require('fs').openSync('/tmp/bg-smoke.out','w'),'ignore'],env:{...process.env,BANK_BG:'1'}}).unref()"`, then `sleep 20; cat /tmp/bg-smoke.out`.
Expected: JSON with `result` (auth works without a TTY); `ls $B/work/*/log/*stub*` (scratch bank) shows no new stub for the probe session unless the `BANK_BG` guard is missing (record whether a stub appeared - Tasks 13a/13b close it); the real-bank `diff` from Step 3 still prints nothing.

- [ ] **Step 5: Record the Ruling**

Append to this plan's progress ledger: `Ruling: Task 1: <argv shape, allowedTools strings, agent loads Y/N, detached auth Y/N, hooks observed, cost, budgets, timeout>`; binds Tasks 15, 16, 28. If `--agent` does not load headless, the Ruling names the fallback (`--agents <json>` or `--append-system-prompt-file`) that Task 16 must use.
Expected: Ruling line present; no repo file changed (`git status --short` clean); the real-bank `diff` from Step 3 prints nothing; `rm -rf $MEMORY_BANK` and `unset MEMORY_BANK`.

---

### Task 2: Move `CURATE_AT` to `logs.mjs`

**Files:**
- Modify: `bin/logs.mjs:8` (add export), `bin/context.mjs:12,48`
- Test: `bin/context.test.mjs`

**Blocked by:** none

**Interfaces:**
- Consumes: none.
- Produces: `export const CURATE_AT = 5` in `bin/logs.mjs`.

- [ ] **Step 1: Write the failing test** in `bin/context.test.mjs`: `test('CURATE_AT: single owner logs.mjs, context imports it')`:

```js
import { CURATE_AT } from './logs.mjs';
assert.equal(CURATE_AT, 5);
assert.ok(!/CURATE_AT\s*=/.test(readFileSync(new URL('./context.mjs', import.meta.url), 'utf8')), 'context.mjs must import CURATE_AT, not define it');
```

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/context.test.mjs`
Expected: FAIL with `does not provide an export named 'CURATE_AT'` (or the assertion message).

- [ ] **Step 3: Implement** `export const CURATE_AT = 5` in `bin/logs.mjs` next to `LOG_FRESH`; in `bin/context.mjs` drop it from the `const ITEM_WARN...` line and add `CURATE_AT` to the existing `./logs.mjs` import.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/`
Expected: PASS (all of `bin/`, incl. `map.test.mjs` one-owner test).

- [ ] **Step 5: Commit**

```bash
git add bin/logs.mjs bin/context.mjs bin/context.test.mjs
git commit -m "refactor(curate): CURATE_AT lives in logs.mjs"
```

---

### Task 3: Run state: `status.json` and open-run listing

**Files:**
- Create: `bin/curate-runs.mjs`
- Test: `bin/curate-runs.test.mjs`

**Blocked by:** none

**Interfaces:**
- Consumes: `readJson`, `writeJson` from `bin/util.mjs`.
- Produces (in `bin/curate-runs.mjs`, domain module; imports only `node:` builtins and `util.mjs`):
  - `export const READY_EXPIRY_MS = 7 * 864e5, RUN_STALE_MS = 2 * 36e5` (invariant: `RUN_STALE_MS` > worst-case run time = sum of the role timeouts over the run's waves, so a live run is never reclaimed as `failed`; asserted in Task 16's test, which sees `ROLES` and the `BG_*` constants)
  - `export function writeStatus(runDir: string, s: {state: 'running'|'ready'|'failed', project: string, step?: string, counts?: {drafts: number, updates: number, newNotes: number}}): void` (adds `at: Date.now()`)
  - `export function readStatus(runDir: string): object | null`
  - `export function runState(runDir: string, now = Date.now()): 'running'|'ready'|'failed'|'reviewed'|'expired'|null` (`null` = no `status.json`, a legacy/manual run; `committed.txt` present = `reviewed`; `running` older than `RUN_STALE_MS` = `failed`; `ready` older than `READY_EXPIRY_MS` = `expired`)
  - `export function openRuns(cacheDir: string, now = Date.now()): Array<{run: string, dir: string, project: string, state: 'running'|'ready', files: string[]}>` (`files` = keys of that run's `units.json` `files`)

- [ ] **Step 1: Write the failing tests** (`tmp()` cacheDir with run dirs holding `units.json` `{project, files:{'a.md':'h'}}`):
  - `runState`: no status -> `null`; `ready` -> `'ready'`; ready + `committed.txt` -> `'reviewed'`; `ready` with `at = now - 8*864e5` -> `'expired'`; `running` with `at = now - 3*36e5` -> `'failed'`; `failed` -> `'failed'`.
  - `openRuns` returns only running/ready runs and includes `files: ['a.md']` and `project`.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-runs.test.mjs`
Expected: FAIL with `Cannot find module './curate-runs.mjs'`.

- [ ] **Step 3: Implement** the four exports above in `bin/curate-runs.mjs`; `readStatus` returns `null` on missing or invalid JSON; `openRuns` skips dirs without `units.json`.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/curate-runs.test.mjs bin/map.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/curate-runs.mjs bin/curate-runs.test.mjs
git commit -m "feat(curate): run status file and open-run listing"
```

---

### Task 4: Atomic lock and gate

**Files:**
- Modify: `bin/curate-runs.mjs`, `bin/logs.mjs`
- Test: `bin/curate-runs.test.mjs`, `bin/logs.test.mjs`

**Blocked by:** 2, 3

**Interfaces:**
- Consumes: `CURATE_AT` (Task 2); `openRuns`, `RUN_STALE_MS` (Task 3); `logState`, `isStub`, `isCurated` logic in `bin/logs.mjs`.
- Produces:
  - `bin/logs.mjs`: `export function settledLogCount(proj: string, now = Date.now()): number` = uncurated non-stub logs of the project whose `logState(...)` is non-null and `fresh === false`.
  - `bin/curate-runs.mjs`: `export const LOCK_STALE_MS = RUN_STALE_MS` (same relation as Task 3: longer than the worst-case run, so a live driver's lock is never reclaimed); `export function takeLock(cacheDir, now = Date.now()): boolean` (`mkdirSync(join(cacheDir,'bg.lock'))` non-recursive; EEXIST = held; a lock dir whose mtime is older than `LOCK_STALE_MS` is removed and retaken once); `export function releaseLock(cacheDir): void`; `export function gate({project, cacheDir, now = Date.now(), which = onPath}): {ok: true} | {ok: false, reason: 'no-claude'|'below-threshold'|'running'|'unreviewed'|'locked'}` where `which('claude')` defaults to a PATH scan with `fs` (no spawn). Check order: no-claude, below-threshold (`settledLogCount(project) < CURATE_AT`), running (any project), unreviewed (any unexpired `ready` run, any project, as the proposal says), then `takeLock` last; `{ok:true}` means the lock is held and the caller releases it.

- [ ] **Step 1: Write the failing tests**
  - `settledLogCount`: bank with 3 old closed logs + 1 fresh log (mtime now, not closed) + 1 curated log -> `3`.
  - `gate` with 5 settled logs and `which: () => true`: first call `{ok:true}`, second call `{ok:false, reason:'locked'}`; after `releaseLock` ok again.
  - `gate` reasons: `which: () => false` -> `no-claude`; 4 settled logs -> `below-threshold`; an open `running` run of another project -> `running`; a `ready` run of the same project -> `unreviewed`; a `ready` run of another project -> `unreviewed` too (any unreviewed run blocks, any project); an expired `ready` run (`at` 8 days ago) -> `{ok:true}`.
  - stale lock: `utimesSync` the `bg.lock` dir to 3 h ago -> `takeLock` returns `true`.
  - `LOCK_STALE_MS === RUN_STALE_MS` (one constant, no private copy).

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-runs.test.mjs bin/logs.test.mjs`
Expected: FAIL with `settledLogCount is not a function` / `gate is not a function`.

- [ ] **Step 3: Implement** `settledLogCount` in `bin/logs.mjs` (reuse `mds`, `load2`, `parse`, `isCuratedText`, `logState`); `takeLock`, `releaseLock`, `gate` in `bin/curate-runs.mjs` (the `unreviewed` check is `openRuns(cacheDir).some(r => r.state === 'ready')`, no project filter). `curate-runs.mjs` now imports `logs.mjs` and `paths.mjs` (domain -> leaf, allowed).

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/curate-runs.mjs bin/logs.mjs bin/curate-runs.test.mjs bin/logs.test.mjs
git commit -m "feat(curate): bg lock and gate"
```

---

### Task 5: Staging root `noteRoot` for `verify`

**Files:**
- Modify: `bin/curate-lib.mjs:188` (add `noteRoot` beside `reportPath`), `bin/curate-verify.mjs:64-90`
- Test: `bin/curate-verify.test.mjs`

**Blocked by:** none

**Interfaces:**
- Consumes: `R.staged` (boolean in `units.json`, set by Task 6), `R.dir`.
- Produces: `export const noteRoot = R => R.staged ? join(R.dir, 'stage') : BANK` in `bin/curate-lib.mjs`. `reportPath(r)` stays the bank-relative `knowledge/<target>.md` (ledger targets keep that form; `bin/curate-commit.mjs:60` needs no change).

- [ ] **Step 1: Write the failing tests** in `bin/curate-verify.test.mjs` (reuse the file's existing run fixtures):
  - staged run (`R.staged = true`), manifest `new` entry, note file only at `<run dir>/stage/knowledge/<scope>/<slug>.md` with valid frontmatter and mtime >= `started` -> `verify` exit 0.
  - same staged run but the note only in the bank -> exit 1, stderr matches `false receipt: new .* not written during run`.
  - staged `skip` entry whose staged file exists -> exit 1 (`changed during run`).
  - non-staged run behaves as today (existing tests stay green).

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-verify.test.mjs`
Expected: FAIL on the first staged test (`false receipt`).

- [ ] **Step 3: Implement** `noteRoot` in `curate-lib.mjs`; in `verify` replace `join(BANK, rel)` in the `mt()` helper and the note read (`readFileSync(join(BANK, path))`) with `join(noteRoot(R), ...)`. Source-log reads at `curate-verify.mjs:179,182` stay on `BANK`.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/curate-verify.test.mjs bin/curate-pure.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/curate-lib.mjs bin/curate-verify.mjs bin/curate-verify.test.mjs
git commit -m "feat(curate): staging root for note verification"
```

---

### Task 6: `prep --stage`

**Files:**
- Modify: `bin/curate-prep.mjs:90-91`, `bin/cmd/curate.mjs`
- Test: `bin/curate-prep.test.mjs`, `bin/bank-cli.test.mjs`

**Blocked by:** 3

**Interfaces:**
- Consumes: `writeStatus` (Task 3).
- Produces: `bank curate prep ... --stage` writes `staged: true` into `units.json` and writes `status.json` `{state:'running', project}` into the run dir (no gap between prep and the driver); help line `curate prep [--project p|--all] [--batch N] [--latest N] [--skip-session <id>] [--stage]`.

- [ ] **Step 1: Write the failing tests**
  - prep with `--stage` (fixture of the existing prep tests): `readJson(units.json).staged === true` and `readStatus(runDir).state === 'running'` with `project`.
  - prep without `--stage`: `units.json` has no `staged` key and no `status.json`.
  - `EXPECTED_USAGE` in `bin/bank-cli.test.mjs:9` updated to the new help line.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-prep.test.mjs bin/bank-cli.test.mjs`
Expected: FAIL (`staged` undefined; usage string mismatch).

- [ ] **Step 3: Implement** in `curate-prep.mjs`: `const staged = !!o.stage`; add `...(staged ? {staged: true} : {})` to the `units.json` object and call `writeStatus(rdir, {state: 'running', project: p})` after it. Update the `help[0]` and the usage `console.error` string in `bin/cmd/curate.mjs`.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/curate-prep.mjs bin/cmd/curate.mjs bin/curate-prep.test.mjs bin/bank-cli.test.mjs
git commit -m "feat(curate): prep --stage marks a run staged and running"
```

---

### Task 7: Prep excludes units of open runs

**Files:**
- Modify: `bin/curate-prep.mjs:44-55`
- Test: `bin/curate-prep.test.mjs`

**Blocked by:** 3, 6

**Interfaces:**
- Consumes: `openRuns(cacheDir, now)` (Task 3).
- Produces: `prep` drops any log or stub file listed in the `files` of an open run of the same project before pairing units (`running` and unexpired `ready` runs only; `failed`, `expired`, `reviewed` and runs without `status.json` free their units).

- [ ] **Step 1: Write the failing tests** (settled logs fixture as in `curate-prep.test.mjs`):
  - `prep --stage`, then a second `prep` -> prints `nothing to curate` and creates no new run dir.
  - same, but flip the first run's `status.json` to `failed` -> second prep produces a run with those units.
  - same with `ready` and `at = now - 8 days` (expired) -> second prep produces a run.
  - a legacy run (no `status.json`) does not exclude.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-prep.test.mjs`
Expected: FAIL (second prep re-extracts the units).

- [ ] **Step 3: Implement**: at the top of the per-project loop build `const held = new Set(openRuns(cacheDir).filter(r => r.project === p).flatMap(r => r.files))` and add `.filter(e => !held.has(e.f))` after the curated filter.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/curate-prep.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/curate-prep.mjs bin/curate-prep.test.mjs
git commit -m "feat(curate): prep skips units held by an open run"
```

---

### Task 8: `index.txt` lists staged note targets of open runs

**Files:**
- Modify: `bin/curate-inputs.mjs:53-70`
- Test: `bin/curate-inputs.test.mjs`

**Blocked by:** 3

**Interfaces:**
- Consumes: `openRuns` (Task 3); the other run's `writer/manifest.json` (entries `{target, status, summary}`); `ctx.cacheDir`.
- Produces: `curateInputs` appends to `index.txt`, for every open run of the same project other than `R.run`, a block `## staged (unreviewed run <id>)` with one line `- <slug>: <summary> (staged: knowledge/<target>.md)` per `new|updated` manifest entry; no block when there are none.

- [ ] **Step 1: Write the failing test**: open run A (status `ready`, manifest with one `new` entry `demo/retry-note`, summary `Retries 3x`) and run B; `curateInputs(B, {cacheDir})` -> `index.txt` contains `- retry-note: Retries 3x (staged: knowledge/demo/retry-note.md)` under the `## staged (unreviewed run A)` header. With A `failed` -> no staged block.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-inputs.test.mjs`
Expected: FAIL (`index.txt` has no staged block).

- [ ] **Step 3: Implement** a small internal `stagedRows(R, cacheDir)` in `curate-inputs.mjs` and append its output to the `index.txt` write; tolerate a missing or invalid manifest (skip that run).

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/curate-inputs.test.mjs bin/map.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/curate-inputs.mjs bin/curate-inputs.test.mjs
git commit -m "feat(curate): index.txt lists staged notes of open runs"
```

---

### Task 9: Drop units (and what they sourced) from a run

**Files:**
- Create: `bin/curate-stale.mjs`
- Test: `bin/curate-stale.test.mjs`

**Blocked by:** 5

**Interfaces:**
- Consumes: `unitHash` (`bin/frontmatter.mjs`), `reportSrc`, `logOf`, `noteRoot`, `readReports` (`bin/curate-lib.mjs`), `BANK`, `readJson`/`writeJson`.
- Produces (domain module, imports leaves only):
  - `export function staleLogs(R): Set<string>` = names in `R.files` whose bank file is missing or whose `unitHash` differs from the prep hash (same test as `unitProblems`, `bin/curate-lib.mjs:333`).
  - `export function dropUnits(R, logs: Set<string>, opts = {cascade: true}): {units: string[], notes: string[], drafts: string[]}` removes every unit whose `log` or `stub` is in `logs` from `R.units`, their files from `R.files`, noise files in `logs` from `R.noise` (mutates `R`, rewrites `units.json`). With `cascade` it also removes every writer-manifest entry whose `reportSrc` names a dropped file (rewrites `writer/manifest.json`, deletes the staged note file under `noteRoot(R)`) and every `drafts.json` entry whose `claims` ids' `logOf` names a dropped file (rewrites `drafts.json`, deletes its staged body). Without `cascade` only units/files/noise change. Returns the dropped unit logs, note targets, draft targets.

- [ ] **Step 1: Write the failing tests** (`tmp()` bank + run dir, 2 units `a.md`, `b.md`, manifest with notes `demo/n-a` (claims `a.md:3:1`) and `demo/n-b` (claims `b.md:2:1`), drafts with one entry from `a.md`):
  - `staleLogs` after appending a line to `a.md` -> `Set{'a.md'}`; after deleting `b.md` -> includes `'b.md'`.
  - `dropUnits(R, new Set(['a.md']))` -> returns `{units:['a.md'], notes:['demo/n-a'], drafts:[...]}`; `units.json` no longer lists `a.md` in `units` or `files`; manifest holds only `demo/n-b`; staged `n-a.md` deleted; `R.units.length === 1`.
  - `dropUnits(R, new Set(['a.md']), {cascade: false})` -> manifest and drafts untouched, units dropped.
  - a note with claims from `a.md` and `b.md` is dropped when only `a.md` is dropped.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-stale.test.mjs`
Expected: FAIL with `Cannot find module './curate-stale.mjs'`.

- [ ] **Step 3: Implement** both exports; a unit's file set is `[u.log, u.stub].filter(Boolean)`; a unit drops when any of its files is in `logs`.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/curate-stale.test.mjs bin/map.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/curate-stale.mjs bin/curate-stale.test.mjs
git commit -m "feat(curate): drop stale units and what they sourced"
```

---

### Task 10: Review drops stale units (`apply --show` / `--yes`)

**Files:**
- Modify: `bin/curate-apply.mjs:11-20,95-100,230-244`
- Test: `bin/curate-apply.test.mjs`

**Blocked by:** 9

**Interfaces:**
- Consumes: `staleLogs`, `dropUnits` (Task 9).
- Produces: for a staged run (`R.staged`), `apply --show` first runs `dropUnits(R, staleLogs(R))` and prints one line `dropped stale: <log>` per dropped unit and `dropped note|draft: <target>` per cascade item; `apply --yes ...` re-checks and, if it would drop anything new, exits 1 with `bank: curate apply: units went stale since --show; rerun --show`. Non-staged runs are untouched.

- [ ] **Step 1: Write the failing tests** (staged run fixture with 2 units, 2 notes, 2 drafts):
  - edit unit `a.md` after prep, `apply --show` -> stdout has `dropped stale: a.md` and `dropped note: demo/n-a`; the numbered draft list no longer shows the `a.md` draft; `units.json` lost `a.md`.
  - `--show` clean, then edit a unit, then `apply --yes 1` -> exit 1, stderr `went stale since --show`, no rule written.
  - non-staged run with an edited unit: `--show` output unchanged (no `dropped` line).

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-apply.test.mjs`
Expected: FAIL (no `dropped stale:` line).

- [ ] **Step 3: Implement** a helper `reviewStale(R, {show})` in `curate-apply.mjs` called at the top of `showDrafts` and `applyChosen` when `R.staged`; reload drafts after a drop.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/curate-apply.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/curate-apply.mjs bin/curate-apply.test.mjs
git commit -m "feat(curate): review drops stale units of a staged run"
```

---

### Task 11: Promote staged notes in `apply --yes`

**Files:**
- Modify: `bin/curate-apply.mjs:100-245` (`applyChosen`: after the veto block, before the `applied` note loop)
- Test: `bin/curate-apply.test.mjs`

**Blocked by:** 5, 9, 10

**Interfaces:**
- Consumes: `noteRoot(R)` (Task 5); `dropUnits(R, logs, {cascade: false})` (Task 9); `reportSrc`, `readReports` (`bin/curate-lib.mjs`); `ctx.git`; `R.startCommit`, `R.staged`.
- Produces: for a staged run, every manifest entry `new|updated` not vetoed is copied from `<run dir>/stage/knowledge/<target>.md` to `<bank>/knowledge/<target>.md` (mkdir -p), then lands in `apply.json` `applied` as `{target, kind: 'note', status}`. Refusal rules:
  - `new` and the bank file already exists: refused, reason `exists`.
  - `updated` and the bank file is missing, or `git diff --quiet <startCommit> -- knowledge/<target>.md` exits non-zero (covers commits and uncommitted edits): refused, reason `target-changed`.
  - A refused entry: staged file deleted, entry removed from `writer/manifest.json`, `dropUnits(R, new Set(reportSrc(entry)), {cascade: false})` so those units are not stamped and a later run re-stages them, printed as `refused <target>: <reason>; units re-staged by a later run`, and recorded in `apply.json` as `refused: [{target, reason}]` (key absent when none, and always absent for non-staged runs).
  - A non-staged run keeps today's behaviour (writer already wrote into the bank; no copy).

- [ ] **Step 1: Write the failing tests** (staged run fixture: bank git repo, `startCommit` = HEAD, staged `new` note `demo/fresh` and staged `updated` note `demo/old` whose bank copy exists and is committed):
  - `apply --yes none` -> exit 0; `knowledge/demo/fresh.md` and the edited `knowledge/demo/old.md` exist in the bank with staged content; `apply.json.applied` has both with `kind: 'note'`; no `refused` key.
  - bank already has `knowledge/demo/fresh.md` -> exit 0; bank file content unchanged; `apply.json.refused` is `[{target: 'demo/fresh', reason: 'exists'}]`; manifest lost the entry; the entry's source unit is gone from `units.json`.
  - a commit touching `knowledge/demo/old.md` after `startCommit` -> refused `target-changed`; bank file keeps the newer text.
  - an uncommitted edit to `knowledge/demo/old.md` -> refused `target-changed`.
  - non-staged run: bank note untouched by apply, `apply.json` has no `refused` key (existing tests stay green).

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-apply.test.mjs`
Expected: FAIL (`knowledge/demo/fresh.md` missing in the bank after apply).

- [ ] **Step 3: Implement** a local `promoteNotes(R, ctx, manifest, vetoTargets)` in `curate-apply.mjs` returning `{promoted: entries, refused: [...]}`; `applyChosen` uses `promoted` for the `applied` note loop when `R.staged` (else the existing manifest loop) and writes `refused` into `apply.json` only when non-empty.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/curate-apply.test.mjs bin/curate-commit.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/curate-apply.mjs bin/curate-apply.test.mjs
git commit -m "feat(curate): apply promotes staged notes, refuses moved targets"
```

---

### Task 12: Veto of a staged note discards the staged file

**Files:**
- Modify: `bin/curate-apply.mjs:109-148` (veto block of `applyChosen`)
- Test: `bin/curate-apply.test.mjs`

**Blocked by:** 11

**Interfaces:**
- Consumes: `R.staged`, `noteRoot(R)` (Task 5), the promote step (Task 11).
- Produces: with `R.staged`, `--veto-notes <targets>` deletes `<run dir>/stage/knowledge/<target>.md` only, removes nothing from the bank, runs no `git log`/`git checkout`, skips the "changed after run start" refusal, and records `{target, status}` in `apply.json.vetoed`; a vetoed target is not promoted (Task 11 receives `vetoTargets`). A target not in the manifest as `new|updated` still exits 1 with the existing message. Non-staged runs keep the current `rm` / `git checkout <startCommit>` behaviour.

- [ ] **Step 1: Write the failing tests** (staged run fixture as in Task 11, plus `git -C bank status --short` capture):
  - `apply --yes none --veto-notes demo/fresh` -> exit 0; staged file gone; `knowledge/demo/fresh.md` still absent from the bank; `apply.json.vetoed` is `[{target:'demo/fresh', status:'new'}]`; `applied` has no `demo/fresh`.
  - veto of staged `updated` `demo/old` when the bank copy changed after `startCommit` -> exit 0 (no refusal); bank copy untouched; `git status --short` shows no change made by apply.
  - `--veto-notes demo/nope` -> exit 1, stderr `no vetoable note "demo/nope" in writer manifest`.
  - existing non-staged veto tests stay green.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-apply.test.mjs`
Expected: FAIL (`ENOENT` on `rmSync` of the bank note, or refusal `changed after run start`).

- [ ] **Step 3: Implement**: branch on `R.staged` inside the veto loops; staged branch does `rmSync(join(noteRoot(R), 'knowledge', `${e.target}.md`), {force: true})`.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/curate-apply.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/curate-apply.mjs bin/curate-apply.test.mjs
git commit -m "feat(curate): veto of a staged note discards the staged file"
```

---

### Task 13a: `BANK_BG` guard owner in `util.mjs`

**Files:**
- Modify: `bin/util.mjs`
- Test: `bin/util.test.mjs`, `bin/map.test.mjs`

**Blocked by:** none

**Interfaces:**
- Consumes: none.
- Produces in `bin/util.mjs` (leaf): `export const BG_ENV = 'BANK_BG'`; `export const isBg = (env = process.env) => env[BG_ENV] === '1'`.

- [ ] **Step 1: Write the failing tests**
  - `util.test.mjs`: `isBg({BANK_BG: '1'}) === true`, `isBg({}) === false`, `isBg({BANK_BG: '0'}) === false`; `BG_ENV === 'BANK_BG'`.
  - `map.test.mjs` `OWNERS`: add `{ owner: 'bin/util.mjs', invariant: 'BANK_BG guard name', re: "'BANK_BG'" }`.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/util.test.mjs bin/map.test.mjs`
Expected: FAIL (`isBg is not a function`; owner lost).

- [ ] **Step 3: Implement** the two exports in `util.mjs`.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/util.mjs bin/util.test.mjs bin/map.test.mjs
git commit -m "feat(bg): BANK_BG guard owner in util.mjs"
```

---

### Task 13b: `log-stub` and `sync` no-op under `BANK_BG`

**Files:**
- Modify: `bin/cmd/log-stub.mjs`, `bin/cmd/sync.mjs`
- Test: `bin/bank-cli.test.mjs`

**Blocked by:** 13a

**Interfaces:**
- Consumes: `isBg` (Task 13a).
- Produces: `log-stub` and `sync` (plain and `--bg`) return 0 without side effects when `isBg()`.

- [ ] **Step 1: Write the failing tests** in `bin/bank-cli.test.mjs` (spawn with `env: {..., BANK_BG: '1', MEMORY_BANK: bank}`): `log-stub` fed a valid SessionEnd hook JSON (fixture transcript with user text, as `stub.test.mjs`) exits 0 and writes no stub; `sync` in a bank with an uncommitted file exits 0 and creates no commit (`git log` count unchanged). Same commands without `BANK_BG` still stub / commit.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/bank-cli.test.mjs`
Expected: FAIL (stub written / commit created under `BANK_BG=1`).

- [ ] **Step 3: Implement**: first line of `log-stub` `run`: `if (isBg()) return 0;`; first line of `sync` `run`: same.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/cmd/log-stub.mjs bin/cmd/sync.mjs bin/bank-cli.test.mjs
git commit -m "feat(bg): log-stub and sync no-op under BANK_BG"
```

---

### Task 14: `BANK_BG` guard for SessionStart context and context-guard

**Files:**
- Modify: `bin/cmd/context.mjs`, `bin/cmd/context-guard.mjs`
- Test: `bin/context.test.mjs`

**Blocked by:** 13a

**Interfaces:**
- Consumes: `isBg` (Task 13a).
- Produces: under `BANK_BG=1`, `bank context rules|index|glossary|protocol` print nothing and exit 0, and `context-guard` exits 0 without reading stdin or writing a marker; `bank context agent <role>` is NOT guarded (the driver calls it with `BANK_BG=1` set).

- [ ] **Step 1: Write the failing tests** (CLI spawn with `BANK_BG=1`, bank fixture with a rule and a note):
  - `context rules`, `context index`, `context glossary`, `context protocol` -> stdout `''`, exit 0.
  - `context agent extractor` -> non-empty stdout.
  - `context-guard` with a hook JSON over the token threshold on stdin -> stdout `''`, no marker file created.
  - without `BANK_BG`: `context rules` output unchanged (existing tests).

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/context.test.mjs`
Expected: FAIL (`context rules` still prints the bank rules under `BANK_BG=1`).

- [ ] **Step 3: Implement**: in `context.mjs` `run`, after the `sub === 'agent'` branch, `if (isBg()) return 0;`; in `context-guard.mjs`, `if (isBg()) return 0;` first line of `run` (descriptor keeps `stdin: true`; the unread stdin is harmless because bank.mjs already read it).

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/cmd/context.mjs bin/cmd/context-guard.mjs bin/context.test.mjs
git commit -m "feat(bg): context and context-guard no-op under BANK_BG"
```

---

### Task 15: Agent runner `runAgent`

**Files:**
- Create: `bin/curate-bg-agent.mjs`
- Test: `bin/curate-bg-agent.test.mjs`

**Blocked by:** 1, 13a

**Interfaces:**
- Consumes: `BG_ENV` (Task 13a); the Task 1 Ruling (argv shape, `--allowedTools` strings, per-role budget and timeout, agent-loading fallback).
- Produces (domain module; imports `node:` builtins, `paths.mjs`, `util.mjs`):
  - `export const ROLES = {extractor: {agent: 'curate-extractor', budgetUsd, timeoutMs}, writer: {agent: 'curate-writer', ...}, drafter: {agent: 'curate-drafter', ...}}` with the values from the Task 1 Ruling.
  - `export function agentArgs({role, runDir, bank, prompt}): string[]` = argv for `claude`: `-p <prompt> --agent <ROLES[role].agent> --model haiku --max-budget-usd <n> --permission-mode dontAsk --output-format json --no-session-persistence --allowedTools <...>` where the allowed set is `Read(<bank>/**)`, `Read(<claude transcripts dir>/**)`, `Read(<pi sessions dir>/**)` (`~/.pi/agent/sessions`, knowledge note `pi-session-log-location`; pi stubs point their transcripts there), `Edit(<runDir>/**)`, `Write(<runDir>/**)` in the syntax the Ruling verified; never `Bash`, never `Edit|Write` outside `runDir`.
  - `export function runAgent({role, runDir, bank, prompt}): Promise<{ok: boolean, code: number | null, costUsd?: number, error?: string}>`: spawn `claude` (PATH lookup) with `cwd: runDir`, env `{...process.env, BANK_BG: '1'}`, stdio piped; kill on `timeoutMs` and resolve `{ok: false, error: 'timeout'}`; `ok` only on exit 0; `costUsd` from the JSON stdout `total_cost_usd` when parseable.

- [ ] **Step 1: Write the failing tests** (stub `claude`: a node script in a tmp dir put first on `PATH`; it appends `JSON.stringify({argv, cwd: process.cwd(), bg: process.env.BANK_BG})` to a log file named by env `STUB_LOG` and prints `{"total_cost_usd":0.02}`; env `STUB_EXIT` sets its exit code; env `STUB_SLEEP` makes it sleep):
  - `agentArgs({role:'extractor', runDir:'/b/.cache/curate/r', bank:'/b', prompt:'p'})`: contains `--agent curate-extractor`, `--model haiku`, `--max-budget-usd`, every `Read(`/`Edit(`/`Write(` entry (including a `Read(` entry ending `/.pi/agent/sessions/**`), and no element equal to `Bash` or starting `Bash(`; every `Edit(`/`Write(` entry starts with the run dir.
  - `runAgent` happy path: `{ok: true, code: 0, costUsd: 0.02}`; the stub saw `cwd === runDir` and `bg === '1'`.
  - `STUB_EXIT=1` -> `{ok: false, code: 1}`.
  - `STUB_SLEEP=5000` with a `timeoutMs` override of 200 (`runAgent` accepts optional `timeoutMs`) -> `{ok: false, error: 'timeout'}` and the stub process is gone.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-bg-agent.test.mjs`
Expected: FAIL with `Cannot find module './curate-bg-agent.mjs'`.

- [ ] **Step 3: Implement** the three exports; `spawn` with `{detached: false}`, SIGKILL on timeout.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/curate-bg-agent.test.mjs bin/map.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/curate-bg-agent.mjs bin/curate-bg-agent.test.mjs
git commit -m "feat(curate): headless agent runner with scoped tools"
```

---

### Task 16: Background run driver `runBg`

**Files:**
- Create: `bin/curate-bg-run.mjs`
- Test: `bin/curate-bg-run.test.mjs`

**Blocked by:** 1, 3, 4, 6, 13a, 15, 23

**Interfaces:**
- Consumes: `writeStatus`, `releaseLock`, `RUN_STALE_MS` (Tasks 3, 4); `runAgent`, `ROLES` (Task 15); `bank curate prep --stage` (Task 6) and the existing `validate`, `grep`, `inputs`, `verify` CLIs; `bank context agent <role>`; the writer task-prompt line `stage=<run dir>/stage` (Task 23).
- Produces: `export async function runBg({project}): Promise<number>` in `bin/curate-bg-run.mjs` (domain module; calls the bank only as CLI via `spawnSync(process.execPath, [bank.mjs, ...])`, never imports `bin/curate.mjs`). Exported constants `BG_LATEST = 30` (units per run), `BG_BATCH = 3`, `BG_PARALLEL = 4` (extractors at once). Sequence, each step writes `writeStatus(runDir, {state: 'running', project, step})`:
  1. `curate prep --project <p> --stage --batch BG_BATCH --latest BG_LATEST`; stdout `<p>: nothing to curate...` -> release lock, return 0, no run dir.
  2. `extract`: one `runAgent({role:'extractor'})` per batch, at most `BG_PARALLEL` at once; prompt = the five task lines `bank=`, `repo=`, `project=`, `out=<run>/batch-<k>.json`, `units=<run>/batch-<k>.prompt.md` + `\n` + `bank context agent extractor` output.
  3. CLI `validate`; last line `failed: <k,...>` -> respawn those extractor batches ONCE with the same prompt plus that batch's `batch-<k>:` error lines appended (as `agent-skills/curate/SKILL.md:40`), validate again; still failing -> `failed` step `validate`. Then CLI `grep`, `inputs`.
  4. `write` and `draft`: `runAgent` writer and drafter in parallel; writer prompt gets `facts=`, `index=`, `decisions=<run>/decisions-note.txt`, `out=<run>/writer/manifest.json`, `stage=<run>/stage`; drafter prompt per `agent-skills/curate/SKILL.md` step 6.
  5. CLI `verify`; on failure respawn ONCE the role(s) the error lines name (`drafts.json`/`rules/` lines -> drafter; all others -> writer; unattributable -> both) with the verify error lines appended to its prompt (as `SKILL.md:60`), rerun `verify`; still failing -> `failed` step `verify`.
  6. `writeStatus(runDir, {state: 'ready', project, counts: {drafts, updates, newNotes}})` with `drafts` = non-skip entries of `drafts.json`, `updates`/`newNotes` = manifest entries by status.
  - Any non-zero CLI exit or `runAgent` `ok: false` -> `writeStatus(runDir, {state: 'failed', project, step: '<step>'})` with step in `extract|validate|grep|inputs|write|draft|verify`, return 1. `finally`: `releaseLock(cacheDir)`. The child env carries `BANK_BG=1` (set by the detached self-spawn in Task 18; the driver also sets it on its own spawns).

- [ ] **Step 1: Write the failing tests** (bank fixture with a git repo, 1 settled log with a `Facts:` line, an `overview.md`; stub `claude` on `PATH` that by `--agent` writes minimal valid outputs - extractor `{<unit log>: []}` to its `out=` line, writer `[]` to `out=`, drafter `[]` to `out=`; the test runs `node --input-type=module -e "import('<abs>/bin/curate-bg-run.mjs').then(m=>m.runBg({project:'demo'}))"` with `MEMORY_BANK` set, because `BANK` is read at import):
  - happy path: exit 0; the run dir has `status.json` `state: 'ready'` and `counts: {drafts: 0, updates: 0, newNotes: 0}`; `git -C bank status --short` shows nothing outside `.cache/`; lock dir `bg.lock` is gone.
  - stub exits 1 for `curate-writer` -> `status.json` `{state: 'failed', step: 'write'}`; lock gone; the run's units are free for a later prep (`runState` `failed`).
  - stub extractor writes invalid JSON -> `step: 'validate'`.
  - stub extractor writes invalid JSON on its first call and valid JSON on the second (stub counter file) -> exactly one respawn (argv log shows the batch's extractor twice, the second prompt contains the `batch-1:` error line), `state: 'ready'`; invalid both times -> `{state: 'failed', step: 'validate'}`.
  - stub writer first writes a manifest `new` entry with no note file (false receipt -> `verify` fails), then a valid manifest on the second call -> exactly one writer respawn whose prompt contains the verify error text, `state: 'ready'`; still false the second time -> `{state: 'failed', step: 'verify'}`.
  - relation: `RUN_STALE_MS > ROLES.extractor.timeoutMs * Math.ceil(BG_LATEST / BG_BATCH / BG_PARALLEL) + ROLES.writer.timeoutMs + ROLES.drafter.timeoutMs`.
  - no settled logs -> no run dir created, exit 0, lock gone.
  - stub records argv: every call carries `--agent` one of the three; the writer prompt contains `stage=<run dir>/stage`.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-bg-run.test.mjs`
Expected: FAIL with `Cannot find module './curate-bg-run.mjs'`.

- [ ] **Step 3: Implement** `runBg`; run id parsed from the prep line `run <id> <p>:`; the helper `cli(args)` wraps `spawnSync` and returns `{code, stdout}`.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/curate-bg-run.test.mjs bin/map.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/curate-bg-run.mjs bin/curate-bg-run.test.mjs
git commit -m "feat(curate): background run driver"
```

---

### Task 17: `commit` refuses a staged run without `apply.json`

**Files:**
- Modify: `bin/curate-commit.mjs:75-84`
- Test: `bin/curate-commit.test.mjs`

**Blocked by:** 11

**Interfaces:**
- Consumes: `R.staged`; `apply.json` written by `apply` (Task 11 promotes staged notes there).
- Produces: `commit` on a staged run with no `apply.json` exits 1 with `bank: curate commit: missing apply.json; run curate apply first (staged notes are promoted by apply)`, before any stamping. Non-staged runs keep today's rule (apply.json required only when non-skip drafts exist).

- [ ] **Step 1: Write the failing test**: staged run fixture with a verified run (`summary.txt`), no drafts, a manifest `new` note, no `apply.json` -> `commit` exit 1, stderr matches `missing apply.json`, logs not stamped (`curated:` absent). Non-staged run with no drafts and no `apply.json` -> still commits (existing test).

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-commit.test.mjs`
Expected: FAIL (commit succeeds and stamps the logs).

- [ ] **Step 3: Implement**: extend the existing missing-`apply.json` condition with `|| (R.staged && !existsSync(applyFile))`.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/curate-commit.test.mjs bin/curate-commit-stamp.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/curate-commit.mjs bin/curate-commit.test.mjs
git commit -m "fix(curate): staged run cannot commit before apply promotes notes"
```

---

### Task 18: `bank curate --bg` entry (descriptor + domain module)

**Files:**
- Create: `bin/curate-bg.mjs`
- Modify: `bin/cmd/curate.mjs`
- Test: `bin/curate-bg.test.mjs`, `bin/bank-cli.test.mjs`

**Blocked by:** 4, 13a, 16

**Interfaces:**
- Consumes: `gate`, `releaseLock`, `openRuns` (Tasks 3, 4); `runBg` (Task 16); `isBg` (Task 13a); `project()` (`bin/paths.mjs`).
- Produces: in `bin/curate-bg.mjs` `export async function curateBg(args: string[]): Promise<number>`; `bin/cmd/curate.mjs` routes before the subcommand check: `args[0] === '--bg'` -> dynamic `import('../curate-bg.mjs')`. Help line `curate --bg [--project p] [--quiet]`. Behaviour:
  - project = `--project` else `project()`; none -> exit 2 (quiet: 0).
  - `--bg-run` (internal, set only by the detached self-spawn, which runs with `BANK_BG=1`) -> `return await runBg({project})`. Checked BEFORE the nested guard: otherwise the child would hit `isBg()` and exit 0 before `runBg`.
  - `isBg()` (no `--bg-run`) -> return 0 (nested guard, no output).
  - else `gate({project, cacheDir})`; `{ok: false}` -> with `--quiet` print nothing and return 0 (hook); without it print `bank: curate --bg: <reason>` (for `unreviewed`: `a run is waiting for review; run /curate review`) and return 1.
  - `{ok: true}` -> spawn `process.execPath bank.mjs curate --bg --bg-run --project <p>` detached (`--bg` first so the descriptor routes it), `stdio: 'ignore'`, env `{...process.env, BANK_BG: '1'}`, `unref()`, wait 50 ms, return 0; on spawn error `releaseLock` and return 0 (quiet) / 1.
  - `needsBank: 2` already covers a missing bank (hook-safe: the hook passes `--quiet`, and `bank.mjs` exits 2 with a message only when the bank is missing, same as other hooks of this descriptor; see Task 19 for the hook's `|| true`).

- [ ] **Step 1: Write the failing tests** (CLI spawn, `MEMORY_BANK` bank fixture, stub `claude` on `PATH` as in Task 16):
  - fewer than 5 settled logs, `curate --bg --quiet` -> exit 0, stdout and stderr `''`, no `.cache/curate/*` run dir and no `bg.lock`.
  - fewer than 5 settled logs, `curate --bg` (manual) -> exit 1, stderr `below-threshold`.
  - 5 settled logs with a stub claude: `curate --bg --quiet` returns exit 0 within 2 s; polling up to 20 s shows a run dir whose `status.json` reaches `ready` and `bg.lock` is gone.
  - existing `ready` run of the project, `curate --bg` -> exit 1, stderr `waiting for review`; with `--quiet` -> exit 0 silent.
  - `BANK_BG=1 curate --bg` (no `--bg-run`) -> exit 0, nothing created even with 5 settled logs.
  - `BANK_BG=1 curate --bg --bg-run --project <p>` (the detached child's exact env and argv) with 5 settled logs and the stub claude -> reaches `runBg`: `status.json` reaches `ready`.
  - `EXPECTED_USAGE` in `bin/bank-cli.test.mjs:9` gains the new help entry, in descriptor order.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-bg.test.mjs bin/bank-cli.test.mjs`
Expected: FAIL (`usage: bank.mjs curate prep ...` exit 2 for `--bg`).

- [ ] **Step 3: Implement** `curateBg` and the one-line route in the descriptor (descriptor stays thin: no logic beyond the route).

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add bin/curate-bg.mjs bin/cmd/curate.mjs bin/curate-bg.test.mjs bin/bank-cli.test.mjs
git commit -m "feat(curate): bank curate --bg entry"
```

---

### Task 19: SessionEnd hook trigger (`hooks/hooks.json`)

**Files:**
- Modify: `hooks/hooks.json:26-39`
- Test: `bin/bank-cli.test.mjs`

**Blocked by:** 18

**Interfaces:**
- Consumes: `curate --bg --quiet` (Task 18).
- Produces: the `SessionEnd` hook list is `log-stub`, `sync --bg`, then `curate --bg --quiet` (third entry; same `node "${BANK_FRAMEWORK:-...}/bin/bank.mjs"` prefix, command suffixed ` || true` so a missing bank never surfaces as a hook error). Hooks run in parallel; the non-fresh gate (Task 4) covers a stub not yet written.

- [ ] **Step 1: Write the failing test** in `bin/bank-cli.test.mjs`: parse `hooks/hooks.json`; `SessionEnd[0].hooks.map(h => h.command)` has length 3, entries end with `log-stub`, `sync --bg`, `curate --bg --quiet || true`; no other event contains `curate`.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/bank-cli.test.mjs`
Expected: FAIL (length 2).

- [ ] **Step 3: Implement**: add the third command object to `SessionEnd`.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/bank-cli.test.mjs bin/map.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add hooks/hooks.json bin/bank-cli.test.mjs
git commit -m "feat(hooks): SessionEnd starts curate --bg"
```

---

### Task 20: pi adapter trigger

**Files:**
- Modify: `adapters/pi/bank.ts:107-113`
- Test: `adapters/pi/bank.test.mjs`

**Blocked by:** 18

**Interfaces:**
- Consumes: `curate --bg --quiet` (Task 18); the existing `detached(args, input)` helper in `adapters/pi/bank.ts`.
- Produces: `session_shutdown` calls `detached(['curate', '--bg', '--quiet'], null)` third, after `log-stub` and `sync --bg`, only when the session has a session file (same early return as today). Adapter never imports bank code.

- [ ] **Step 1: Write the failing test** in `adapters/pi/bank.test.mjs` (skip when `!canTs`; use the `setup`/`ctx` helpers). One mechanism: replace `spawn` on the `node:child_process` object with a recorder and call `syncBuiltinESMExports()` (from `node:module`) so `bank.ts`'s named import `{spawn}` sees it; `session_shutdown` calls the module-local `detached()` directly, so there is no injection seam in the adapter and no preload. The recorder pushes `args.slice(1).join(' ')` to an array and returns a fake child `{on() {}, unref() {}, stdin: {on() {}, end() {}}}`; restore the original `spawn` and sync again in `finally`. Assert: a session with a file -> recorded `['log-stub', 'sync --bg', 'curate --bg --quiet']` in order; an ephemeral session (no file) -> `[]`.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot adapters/pi/bank.test.mjs`
Expected: FAIL (log lacks `curate --bg --quiet`).

- [ ] **Step 3: Implement**: one added line in `session_shutdown`; update the comment above it (ADR 0038 bullet 2) to name the third spawn.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot adapters/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add adapters/pi/bank.ts adapters/pi/bank.test.mjs
git commit -m "feat(pi): session_shutdown starts curate --bg"
```

---

### Task 21: SessionStart notice from the status file

**Files:**
- Modify: `bin/curate-runs.mjs`, `bin/context.mjs:47-49`
- Test: `bin/curate-runs.test.mjs`, `bin/context.test.mjs`

**Blocked by:** 3, 4, 14

**Interfaces:**
- Consumes: `readStatus`, `runState`, `READY_EXPIRY_MS`, `openRuns` (Task 3); `isBg` is already honoured by `context` (Task 14).
- Produces:
  - `bin/curate-runs.mjs`: `export function noticeRun(cacheDir: string, project: string, now = Date.now()): {run: string, status: object} | null` = newest run (by dir name) of the project whose state is `ready`, or `failed` with `at` within `READY_EXPIRY_MS`; `reviewed`, `expired`, `running` and legacy runs are ignored.
  - `bin/context.mjs` `rulesOutput` adds, before the "session logs not curated" line, one `keep` item: `ready` -> `curate run <id> ready: <k> rule drafts, <j> note updates, <m> new notes; run /curate review`; `failed` -> `curate run <id> failed at <step>`. Nothing when `noticeRun` is null or throws.
  - The "At a natural pause, ask the user "Run curate now? (y/n)"" suffix of the "session logs not curated" line (`bin/context.mjs:48`) is dropped when `openRuns(cacheDir)` holds a `running` or `ready` run of the project (a bg run already covers those logs); the count part of the line stays. No open run: line unchanged. `openRuns` throwing counts as no open run.

- [ ] **Step 1: Write the failing tests**
  - `noticeRun`: ready run -> returned; ready + `committed.txt` -> null; failed 8 days old -> null; two ready runs -> the newer; other project's run -> null.
  - `rulesOutput('demo')` with a ready run (`counts {drafts:2, updates:1, newNotes:3}`) contains `curate run <id> ready: 2 rule drafts, 1 note updates, 3 new notes; run /curate review`; with a failed run (`step:'write'`) contains `failed at write`; with none, output unchanged (existing tests).
  - 5+ uncurated settled logs: with a `running` run or a `ready` run of the project the output has no `Run curate now?`; with a `failed` run, an expired run, or no run it still has it.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/curate-runs.test.mjs bin/context.test.mjs`
Expected: FAIL (`noticeRun is not a function`).

- [ ] **Step 3: Implement** `noticeRun` and the notice line (a small `curateNotice(proj)` in `context.mjs` wrapping `noticeRun(join(BANK,'.cache','curate'), proj)` in try/catch). `context.mjs` imports `curate-runs.mjs` (domain -> domain, no cycle: `curate-runs` imports only `logs`, `paths`, `util`).

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/`
Expected: PASS (incl. `map.test.mjs` acyclic test).

- [ ] **Step 5: Commit**

```bash
git add bin/curate-runs.mjs bin/context.mjs bin/curate-runs.test.mjs bin/context.test.mjs
git commit -m "feat(context): SessionStart notice for a ready or failed curate run"
```

---

### Task 22: Extractor reads transcripts with Read `offset`/`limit` (docs-only: one topic)

**Files:**
- Modify: `agent-skills/curate/agents/curate-extractor.md:40`
- Test: `bin/context.test.mjs`

**Blocked by:** none

**Interfaces:**
- Consumes: none.
- Produces: Procedure step 1 reads a transcript only with the Read tool (`offset` = the stub's `L<n>` line, `limit` 1), never `sed | jq`; frontmatter and the 10-lines-per-unit cap stay. The extractor needs no Bash.

- [ ] **Step 1: Write the failing test** in `bin/context.test.mjs` (next to the existing curate-agents test): the extractor file matches `/Read[^\n]*offset[^\n]*limit/` and does not match `/sed -n/`.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/context.test.mjs`
Expected: FAIL (`sed -n` still present).

- [ ] **Step 3: Edit** `curate-extractor.md` Procedure step 1: replace `(`sed -n '<n>p' <transcript> | jq .`)` with `(Read the transcript with `offset` = n and `limit` = 1)`; keep every other word.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/context.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add agent-skills/curate/agents/curate-extractor.md bin/context.test.mjs
git commit -m "docs(curate): extractor reads transcript lines with Read offset/limit"
```

---

### Task 23: Writer stages notes under `stage=` (docs-only: one topic)

**Files:**
- Modify: `agent-skills/curate/agents/curate-writer.md` (task-prompt list, Steps 1 and 3)
- Test: `bin/context.test.mjs`

**Blocked by:** none

**Interfaces:**
- Consumes: none.
- Produces: the writer's task prompt has an optional `stage=` line (a directory). With `stage=` the writer writes and edits notes at `<stage>/knowledge/<scope>/<slug>.md` instead of `<bank>/knowledge/...`; an `updated` note is first copied from `<bank>/knowledge/<target>.md` into the stage path, then edited in place (changed lines only); it never writes under `<bank>`; without `stage=` behaviour is unchanged (manual `/curate`). Manifest schema unchanged (`target` stays `<scope>/<slug>`). Task 16 passes `stage=<run dir>/stage`.

- [ ] **Step 1: Write the failing test** in `bin/context.test.mjs` (extend the writer test): writer file matches `/`stage=`/` and `/<stage>\/knowledge\//` and still matches the existing assertions (`facts=.*claims-fact-grepped\.json`, `out=` manifest).

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/context.test.mjs`
Expected: FAIL (no `stage=` in the writer file).

- [ ] **Step 3: Edit** `curate-writer.md`: add the `stage=` bullet to `## Task prompt`; reword Step 3's first clause to "Write the kept groups: with `stage=`, into `<stage>/knowledge/<target>.md` (copy an existing note there first for `updated`); else directly into the bank. `new` creates; `updated` edits in place, only changed lines."

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/context.test.mjs && node eval/curate-roles/run.mjs --dry`
Expected: PASS; the eval dry run exits 0.

- [ ] **Step 5: Commit**

```bash
git add agent-skills/curate/agents/curate-writer.md bin/context.test.mjs
git commit -m "docs(curate): writer stages notes under stage= when given"
```

---

### Task 24: `/curate review` SKILL mode (docs-only: one topic)

**Files:**
- Modify: `agent-skills/curate/SKILL.md`, `agent-skills/curate/references/report-format.md:63`
- Test: `bin/context.test.mjs`

**Blocked by:** 12, 17, 21

**Interfaces:**
- Consumes: `apply --show` (stale drop lines, Task 10), `apply --yes ... [--veto-notes]` (promote and refusal, Tasks 11, 12), `commit` (Task 17), the notice line (Task 21).
- Produces: a `/curate review [<run id>]` mode in `SKILL.md` = Steps 8-9 only on a staged run:
  - run id from the argument or the SessionStart notice; none known: list `$MEMORY_BANK/.cache/curate/` newest first and pick the newest run with `status.json` `ready`;
  - Step 8 as written, plus: staged notes are promoted unless vetoed (the user approves drafts only; a veto discards the staged file); lines `dropped stale:` and `refused <target>:` from `--show` / `--yes` are shown verbatim;
  - always run `apply --yes <numbers|none>` even with zero drafts (apply promotes the staged notes), then Step 9 `commit`;
  - no subagents spawned in this mode;
  - Rules section: the `You never edit knowledge/` bullet notes that a bg run stages and `apply` promotes; the "agent appends, human erases" wording becomes "agent stages, human promotes";
  - `report-format.md` veto bullet: a staged veto discards the staged file (nothing removed from the bank).

- [ ] **Step 1: Write the failing test** in `bin/context.test.mjs`: `SKILL.md` matches `/\/curate review/`, `/agent stages, human promotes/`, `/always run `bank curate apply --run <id> --yes/`; `report-format.md` matches `/discards the staged file/`.

- [ ] **Step 2: Run it, expect FAIL**

Run: `node --test --test-reporter=dot bin/context.test.mjs`
Expected: FAIL (no `/curate review` in `SKILL.md`).

- [ ] **Step 3: Edit** the two files as specified; add a `## Review mode` section after `## Steps` instead of altering Steps 1-9.

- [ ] **Step 4: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/context.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add agent-skills/curate/SKILL.md agent-skills/curate/references/report-format.md bin/context.test.mjs
git commit -m "docs(curate): /curate review mode for staged runs"
```

---

### Task 25: ADR 0032 amendment (docs-only: one topic)

**Files:**
- Modify: `docs/adr/0032-memory-bank.md:3,16-18`
- Test: none (docs; `node bin/bank.mjs check` unaffected)

**Blocked by:** none

**Interfaces:**
- Consumes: `docs/proposals/2026-10-31-background-curate.md` decision 9.
- Produces: ADR 0032 title and Decision bullets (lines 16-18 area: "manual `/curate` run ... commits once per run", "Invalidate, never delete") say: a background run (`bank curate --bg`) stages notes and rule drafts under `.cache/curate/<run>/`; `/curate review` promotes notes (unless vetoed), applies approved rules and commits once; a rejected staged note is never promoted, so "invalidate, never delete" is untouched. Line 3 Status gains `amended by [background curate](../proposals/2026-10-31-background-curate.md)` (proposal Status stays; set it to `accepted` only when the user says so).

- [ ] **Step 1: Read** lines 1-20 of the ADR and the proposal's Decision 9 and Consequences.
Expected: you can quote the three bullets being changed.

- [ ] **Step 2: Edit** the Status line and the bullet that says curation is manual / commits once per run; do not touch ADR 0037 or other bullets.

- [ ] **Step 3: Verify**

Run: `/usr/bin/grep -n "background-curate" docs/adr/0032-memory-bank.md && node bin/bank.mjs check | tail -3`
Expected: the grep prints the Status line; `check` shows no new problem.

- [ ] **Step 4: Commit**

```bash
git add docs/adr/0032-memory-bank.md
git commit -m "docs(adr): 0032 amended by background curate"
```

---

### Task 26: Curator spec amendment (docs-only: one topic)

**Files:**
- Modify: `docs/spec/memory/curator.md:9-10,58-96`, `docs/spec/memory/adapters.md:34,68`
- Test: none (docs)

**Blocked by:** 6, 7, 8, 9, 10, 11, 12, 13a, 13b, 14, 17, 18, 19, 20, 21

**Interfaces:**
- Consumes: shipped behaviour of Tasks 6-21.
- Produces: `curator.md` Behaviour (lines 9-10: "Manual only ... no session-end hook") and Steps/Approval (lines 58-96) describe: the SessionEnd gate and `curate --bg`; `status.json`, lock, 7-day ready expiry; staged notes under `<run>/stage/`; `apply` promote and refusal rules (`exists`, `target-changed`), veto = discard; stale-unit drop; `prep` exclusion of open runs and staged targets in `index.txt`; `BANK_BG=1`; machine-local drafts. `adapters.md` lines 34 and 68: SessionEnd / `session_shutdown` run `log-stub`, `sync --bg`, then `curate --bg --quiet`.

- [ ] **Step 1: Read** the cited line ranges.
Expected: you can list every sentence that says manual-only or one commit per manual run.

- [ ] **Step 2: Edit** the two spec files; one sentence per line; keep the manual `/curate` flow described as the unchanged non-staged path.

- [ ] **Step 3: Verify**

Run: `/usr/bin/grep -n "curate --bg" docs/spec/memory/curator.md docs/spec/memory/adapters.md | head`
Expected: at least one hit per file; `/usr/bin/grep -n "Manual only" docs/spec/memory/curator.md` prints nothing.

- [ ] **Step 4: Commit**

```bash
git add docs/spec/memory/curator.md docs/spec/memory/adapters.md
git commit -m "docs(spec): curator background run and staged review"
```

---

### Task 27: `docs/map.md` update (docs-only: one topic)

**Files:**
- Modify: `docs/map.md` (Mental model SessionEnd and /curate bullets, Entry points modules, Data layout, Env vars)
- Test: `bin/map.test.mjs`

**Blocked by:** 4, 9, 13a, 15, 16, 18, 19, 21

**Interfaces:**
- Consumes: the module and function names produced by Tasks 3, 4, 9, 15, 16, 18, 19, 21 (`isBg()` from 13a).
- Produces: map entries (every backticked `name()` must exist, `map.test.mjs`): `bin/curate-runs.mjs` (`writeStatus()`, `readStatus()`, `runState()`, `openRuns()`, `takeLock()`, `releaseLock()`, `gate()`, `noticeRun()`), `bin/curate-stale.mjs` (`staleLogs()`, `dropUnits()`), `bin/curate-bg-agent.mjs` (`agentArgs()`, `runAgent()`), `bin/curate-bg-run.mjs` (`runBg()`), `bin/curate-bg.mjs` (`curateBg()`); `SessionEnd` bullet gains `curate --bg --quiet`; the /curate bullet gains the bg run and `/curate review`; Data layout adds `bank:.cache/curate/<run>/{status.json,stage/}` and `bank:.cache/curate/bg.lock`; Env vars gains `BANK_BG`; `claude` External CLI line gains `curate --bg` (`claude -p --agent`); the `curate` command line gains `--bg`, `prep --stage`.

- [ ] **Step 1: Write the failing check** (map test already enforces): add the new modules to the Entry points list only after Step 2 so the test drives the edit; run first.

Run: `node --test --test-reporter=dot bin/map.test.mjs`
Expected: PASS before edits (baseline); after adding a backticked `runBg()` without code it would fail - use it as the gate in Step 3.

- [ ] **Step 2: Edit** `docs/map.md` as listed above.

- [ ] **Step 3: Run it, expect PASS**

Run: `node --test --test-reporter=dot bin/map.test.mjs`
Expected: PASS (function names resolve, paths exist, hook events listed).

- [ ] **Step 4: Commit**

```bash
git add docs/map.md
git commit -m "docs(map): background curate modules, status file, BANK_BG"
```

---

### Task 28: Final live smoke (real data, before merge)

**Files:**
- none (live check; findings appended to the progress ledger)

**Blocked by:** 1, 13b, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27

**Interfaces:**
- Consumes: the full branch merged with `origin/main` (CLAUDE.md: `git fetch` then merge before the PR); a real bank with >= 5 settled logs for one project; real `claude` and the three curate agents linked (`bank setup` re-run if the writer or extractor file changed; agents are linked from the main checkout, so run the smoke with `--agents-dir` equivalent: copy this branch's three agent files to a tmp dir and, if headless `--agent` resolves from `~/.claude/agents`, temporarily point the links at the worktree copies and restore afterwards).
- Produces: a ledger line `Smoke: ready|failed <step>; cost $<x>; <k> drafts, <j> updates, <m> new; <findings>`; defects found become fix tasks before merge (rule: live smoke before merge).

- [ ] **Step 1: Trigger the run**

Run: `MEMORY_BANK=$HOME/bank node bin/bank.mjs curate --bg --project <p>`
Expected: exits 0 within 2 s; `ls $HOME/bank/.cache/curate/` shows a new run dir; `$HOME/bank/.cache/curate/bg.lock` exists while running.

- [ ] **Step 2: Wait for the end state**

Run: `until [ "$(node -p "require('$HOME/bank/.cache/curate/<id>/status.json').state")" != running ]; do sleep 10; done; cat $HOME/bank/.cache/curate/<id>/status.json`
Expected: `state: "ready"` with `counts`; `bg.lock` gone. A `failed` state: read `step`, fix before merge.

- [ ] **Step 3: Check the bank is untouched**

Run: `git -C $HOME/bank status --short | /usr/bin/grep -v '^?? .cache' | head; ls $HOME/bank/work/<p>/log | /usr/bin/grep -c stub`
Expected: no `knowledge/` or `rules/` change; stub count unchanged by the child sessions (BANK_BG guards worked); staged notes under `.cache/curate/<id>/stage/knowledge/`.

- [ ] **Step 4: Check the notice and a manual `/curate` dedup**

Run: `node bin/bank.mjs context rules | /usr/bin/grep "curate run"; node bin/bank.mjs curate prep --project <p> --skip-session none-0000`
Expected: the notice line `curate run <id> ready: ...`; prep prints `nothing to curate` (units held by the open run) and creates no new run dir.

- [ ] **Step 5: Review end to end**

Run `/curate review` in a Claude Code session in the worktree; approve one draft, decline one with a reason, veto one staged note.
Expected: staged notes appear in `knowledge/` except the vetoed one; one `curate:` commit with `run: <id>`; the run's logs carry `curated:`; the next `context rules` shows no notice; vetoed note exists nowhere in the bank or git history.

- [ ] **Step 6: Record cost and findings**

Append the `Smoke:` ledger line (cost from `status.json`/agent JSON, durations, anything surprising). Then `git fetch && git merge origin/main`, rerun `node --test --test-reporter=dot bin/ adapters/ tools/`, and open the PR.
Expected: tests pass; ledger line present.

---

## Self-review

- **Spec coverage:** Decision 1 gate/lock/expiry/PATH/refusal/batch cap -> Tasks 3, 4, 18 (batch cap Task 16 `BG_LATEST`); Decision 2 driver, tool-boundary enforcement, Read offset/limit, smoke -> Tasks 1, 15, 16, 22; Decision 3 env guard -> Tasks 13a, 13b, 14, 18; Decision 4 staging, no commit -> Tasks 5, 6, 16, 23; Decision 5 review, promote, refuse, veto -> Tasks 10, 11, 12, 17, 24; Decision 6 prep exclusion, index targets, stale drop -> Tasks 7, 8, 9, 10; Decision 7 notice -> Task 21; Decision 8 touch list -> Tasks 5, 11, 23 (`curate-commit.mjs:60` needs no change: `reportPath` stays bank-relative); Decision 9 amendments -> Tasks 25, 26, 27; triggers -> Tasks 19, 20; `CURATE_AT` -> Task 2. Gaps: none.
- **Added beyond the proposal:** Task 17 (commit must not stamp a staged run before `apply` promotes; otherwise a zero-draft review would stamp logs and lose the notes); Task 3/4 relation `RUN_STALE_MS` (and `LOCK_STALE_MS`) > worst-case run time, asserted in Task 16; Task 21 drops the "Run curate now?" ask while a run of the project is running or ready.
- **Dropped from the proposal:** cooldown (proposal Dissent, hook ordering). The non-fresh gate (Task 4: `settledLogCount` counts only logs with `fresh === false`) already covers a stub not yet written by a parallel SessionEnd hook, so a time cooldown adds a constant and a state check for no extra protection.
- **Accepted as is:** the Task 4 gate behaviours (settled-log threshold, any running or any unreviewed run blocks, atomic lock with stale reclaim, lock taken last) follow the proposal and stay.
- **Type consistency:** `noteRoot(R)` (Task 5) used by Tasks 9, 11, 12; `staleLogs`/`dropUnits` (Task 9) used by Tasks 10, 11; `status.json` shape pinned in Ledger notes and used by Tasks 3, 6, 16, 21; `isBg` (Task 13a) used by Tasks 13b, 14, 18; `gate` result shape (Task 4) used by Task 18.
- **Edges:** every Consumes names a blocking task (Task 13 is split: 13a owns `isBg`, 13b the `log-stub`/`sync` no-ops); shared-file tasks (`curate-apply.mjs`: 10, 11, 12; `curate-runs.mjs`: 3, 4, 21; `curate-prep.mjs`: 6, 7; `context.test.mjs`: 2, 14, 21, 22, 23, 24; `bank-cli.test.mjs`: 6, 13b, 18, 19) are chained or touch disjoint tests; the last group has no true data dependency, so the orchestrator merges them in finish order (conflicts are append-only tests).
Ruling: Task 1: argv shape is `claude -p "<prompt>" --agent <name> --model haiku --max-budget-usd <B> --permission-mode dontAsk --output-format json --no-session-persistence --allowedTools ...` run with cwd = run dir; headless `--agent curate-extractor` loads and returns valid JSON; detached spawn with stdio ignore and BANK_BG=1 authenticates.
Ruling: Task 1: allowedTools must use the `//abs` form (`Read(//$B/**)`, `Read(//$H/.claude/projects/**)`, `Read(//$H/.pi/agent/sessions/**)`, `Edit(//$R/**)`, `Write(//$R/**)`, abs paths from realpath); plain `Write($R/**)` was denied on macOS because /var is a symlink to /private/var.
Ruling: Task 1: user and plugin hooks (SessionStart, UserPromptSubmit, Stop, SessionEnd) fire in `claude -p` children; BANK_BG and MEMORY_BANK reach the hook env, so the Task 13a/13b/14 guard is required.
Ruling: Task 1: budgets and timeouts: extractor max-budget-usd 0.5 timeoutMs 300000; writer 1.0 and 600000; drafter 1.0 and 600000 (writer/drafter cost unmeasured); worst case 2.1M ms is below RUN_STALE_MS 7.2M ms. Measured extractor cost 0.037-0.16 USD per 2-unit batch, 13-19 s.
Task 1: done (no repo change, no commit; live smoke ran against a scratch bank, real bank HEAD unchanged)
Report: 1 line.
Task 2: done 2433dd0
Ruling: Task 3: openRuns returns only running or ready runs of the cache dir (stale running counts as failed and drops out); runState returns null for unknown state or missing status.json; curate-runs.mjs imports only node builtins and util.mjs; RUN_STALE_MS = 2 * 36e5.
Task 3: done 589012c
Ruling: Task 4: gate returns {ok:true} with bg.lock held; the caller (Tasks 16/18/19/21) must call releaseLock(cacheDir) on every exit path; gate checks running before unreviewed; a stale running run and an expired ready run block nothing; tests that count bank logs import curate-runs.mjs/logs.mjs dynamically after setting MEMORY_BANK (paths.mjs fixes the bank path at first import).
Task 4: done d4521ea

Ruling: Task 5: noteRoot(R) (bin/curate-lib.mjs) reads R.staged and R.dir; Task 6 must write staged:true into units.json; Tasks 9, 11, 12 import noteRoot, never re-derive join(R.dir,'stage'); reportPath signature unchanged and still returns the bank-relative knowledge/<target>.md.

Task 5: done 362761a
Ruling: Task 6: prep --stage is a boolean flag (parseArgs in bin/curate.mjs makes a following token its value, still truthy); a --stage run writes units.json staged:true and status.json {state:'running', project} right after prep; the held set of Task 7 keys on openRuns(...).files.
Task 6: done aaf8b53

Ruling: Task 7: held = keys of openRuns(cacheDir).files per project (covers noise files as well as units); the Task 16 driver must run prep --stage so status.json is running, else later preps will not hold its units.
Task 7: done 84e840f
Ruling: Task 8: stagedRows (bin/curate-inputs.mjs) reads only writer/manifest.json entries {target,status,summary} of open runs other than the current one and takes the slug from the last segment of target; skip entries are not listed.
Task 8: done a0930c5
Ruling: Task 9: dropUnits (bin/curate-stale.mjs) mutates R.units, R.noise, R.files and rewrites units.json; callers re-read drafts.json afterwards; it deletes a staged note (noteRoot(R)/reportPath(e)) only for manifest entries new or updated, skip entries leave the manifest without file deletion; a staged draft is R.dir/<target>; staleLogs reads BANK/work/<project>/log/<f>, so tests set MEMORY_BANK before a dynamic import.
Task 9: done befc1b0
Ruling: Task 10: reviewStale(R,{show}) runs at the top of showDrafts and applyChosen (bin/curate-apply.mjs); show:true drops stale units via dropUnits and prints dropped stale/note/draft lines; show:false (--yes) refuses with exit 1 ("went stale since --show") if any log is still stale; drafts and manifest are read after the drop; --veto-notes alone also goes through applyChosen so a stale veto exits 1; non-staged runs return early.
Task 10: done e74df2d

Ruling: Task 11: promoteNotes in bin/curate-apply.mjs runs in applyChosen for R.staged runs; vetoTargets are passed in so vetoed notes are neither promoted nor refused; new refused if the bank file exists, updated refused after a later commit or an uncommitted edit; a refused note's units drop with cascade:false; apply.json.applied lists only promoted notes; the veto block still uses the bank rm/git checkout path until Task 12.
Task 11: done 81643a1
Ruling: Task 12: with R.staged the veto skips the changed-after-run-start git log check and rmSyncs noteRoot(R)/knowledge/<target>.md; a staged veto does not drop the vetoed note's units (Task 17 still stamps their logs); non-staged runs keep the bank rm/git checkout path.
Task 12: done f7befe8

Ruling: Task 13a: isBg(env = process.env) and BG_ENV are exported from bin/util.mjs (owner row in bin/map.test.mjs OWNERS); only BANK_BG=1 is true; Tasks 13b, 14, 15, 16, 18 import them from there.

Task 13a: done a995b67
Task 13b: done 4d73ef6
Ruling: Task 14: under BANK_BG=1 bank context <sub> and context-guard print nothing and exit 0, except context agent <role> which still prints its prompt; Task 21's SessionStart notice must not rely on bank context output inside a bg child.
Task 14: done 6111ae9
Ruling: Task 15: bin/curate-bg-agent.mjs exports ROLES {extractor|writer|drafter: {agent,budgetUsd,timeoutMs}}, agentArgs({role,runDir,bank,prompt}): string[], runAgent({role,runDir,bank,prompt,timeoutMs?}): Promise<{ok,code,costUsd?,error?}>; timeout, spawn error and non-zero exit all resolve ok:false (Task 16 maps to failed:<step>); child runs with cwd=runDir, BANK_BG=1, not detached.
Task 15: done c693d5d

Task 23: done 02e6b4b
Ruling: Task 16: bin/curate-bg-run.mjs exports runBg({project}): Promise<number> (0 ready or nothing to curate, 1 failed), BG_LATEST=30, BG_BATCH=3, BG_PARALLEL=4; verify-failure blame: lines starting drafts.json, "draft ", "bad draft entry", "duplicate draft target" or containing rules/ go to the drafter, others to the writer, none attributable to both; a thrown exception maps to failed step verify; a prep with units but no extractor work still runs validate/verify then ready.
Task 16: done 0bd777d
Ruling: Task 17: the staged-run apply.json guard sits before the drafts check in bin/curate-commit.mjs (the old condition only runs when drafts.json exists, and a staged run may have no drafts).
Task 17: done 1cca480
Ruling: Task 18: bin/curate-bg.mjs exports curateBg(args): Promise<number>; unreviewed refusal prints "a run is waiting for review; run /curate review", other gate reasons print verbatim (e.g. below-threshold); missing project prints "bank: curate --bg: no project (use --project <p> or run inside a repo)" and exits 2 (0 with --quiet); descriptor route is one line in bin/cmd/curate.mjs. Also Boy Scout: unused closedTargets import dropped from bin/curate-commit.mjs (6abe8da).
Task 18: done 94a06a7
Ruling: Task 19: bin/sync-commit.test.mjs:224 also asserted the SessionEnd hook count (2); updated to 3 in commit e061100 (file was missing from the Task 19 Files list).
Task 19: done 77c84c7
Ruling: Task 20: the pi test replaces spawn on the mutable default export of node:child_process (import('node:child_process').default), not the ESM namespace (assignment throws), then calls syncBuiltinESMExports(). Boy Scout: unused readFileSync import dropped from bin/sync-commit.test.mjs.
Task 20: done 4b1575e
Ruling: Task 21: noticeRun(cacheDir, project, now) returns {run, status} with status.state the effective state (a stale running run reads as failed); notice prints 0 for a missing counts field and "unknown" for a missing step.
Task 21: done 10c7f7c
Task 22: done b7a1291

Ruling: Task 24: apply --show prints "dropped stale:", "dropped note:", "dropped draft:" lines and --yes prints "refused <target>: <reason>; units re-staged by a later run" (reasons exists, target-changed) and exits 1 with "units went stale since --show; rerun --show"; SKILL.md Rules gained a new "agent stages, human promotes" line (the phrase "agent appends, human erases" did not exist in the repo).
Task 24: done 1c0ff2c
Task 25: done 0766e8e
Task 26: done 78b4b53
Task 27: done b82f1da
Ruling: Task 28 smoke defect: bg agent cost was never persisted; runBg now sums runAgent costUsd into status.json costUsd (a981940).
Smoke: ready; 13 units, 5 batches, 526 s wall; 0 drafts, 3 updates, 14 new; bank untouched outside .cache (stub count and log count unchanged); notice line and prep dedup verified; writer left 10 staged notes (8 global, 2 luna-bank-framework) out of its manifest, near-duplicates of listed notes, not promoted, verify does not flag them (backlog item); step 5 interactive review not run (would commit to the real bank).
Task 28: done a981940
