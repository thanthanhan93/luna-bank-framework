# Curate decision ledger Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Drafter and writer skips, and user declines, persist in one analyzable ledger `curate/decisions.jsonl` that agents read only through bounded slices.

**Architecture:** One new domain module `bin/curate-ledger.mjs` owns the ledger path, line format, validation, merge, migration and slice building (one owner per invariant). `curate apply` records user declines, `curate commit` records drafter and writer skips (apply does not run when there are no drafts), `curate inputs` builds `decisions-rule.txt` and `decisions-note.txt` in the run dir, agents read only those.
**Tech Stack:** Node >=22.5 ESM `.mjs`, `node:test`, no npm deps.

**Spec:** backlog item `/Users/than.an/bank/work/luna-bank-framework/backlog/curate-decision-ledger-one-durable-store-for-skips-and-decli.md` (intent empty); the settled design is the "Settled design" section below, copied from the user-approved brief. Repo worktree: `/Users/than.an/workspace/luna-bank-framework/.worktrees/curate-decision-ledger-1030`.

## Settled design (user-approved, not reopened)

1. One file `curate/decisions.jsonl` at bank root; new top-level folder `curate/`, non-layer, owned by /curate, durable, committed by `curate commit` (via its `bank sync` `add -A`) with the run stamp. Per-layer storage rejected (violates ADR 0037, pollutes knowledge search/INDEX).
2. JSONL line `{"layer":"rule"|"note","target"?,"skip"?,"kind","reason","claims","src","run","date"}` (+ `summary`, see Rulings). Rules: user declines (kind `new|edit`, reason = user's words) and drafter skips (kind `skip`, skip `no-evidence|user-ordered|not-rule`). Notes: writer skips (kind `skip`, skip `in-repo|dup-note|thin|pointer|unstable|procedure`). Every skip recorded, routine routing ones included; filtering happens at analysis time.
3. Same root cause merges into the existing line (update run + date) instead of appending: growth per distinct root cause.
4. Migration: `rules/declined.jsonl` lines become `layer:"rule"` lines, old file removed. Glossary "Declined ledger" becomes "Decision ledger".
5. Agents never read the whole ledger: `bank curate inputs` writes `decisions-rule.txt` (drafter) and `decisions-note.txt` (writer): last 90 days, compact lines, ~20KB cap.
6. Drafter reads `decisions-rule.txt` instead of `rules/declined.jsonl`; `declined_before` mechanism unchanged (same root cause -> `declined_before`, weigh old reason, never auto-skip).
7. Writer gains `decisions-note.txt`; a fact matching a previous skip is weighed in the worth judgment; the report shows `Skipped before <date>: <reason>`.
8. Docs: glossary, `docs/spec/memory/README.md` layout, SKILL.md, `references/report-format.md` (+ `terms.md`).
9. Tests per task below.

## Rulings (decisions this plan makes where the brief was silent or in tension)

- **R1 `summary` field.** Lines carry `summary` (string, may be `''`) in addition to the brief's fields: old declined lines have it, `declined_before` copies it, the slice shows it.
- **R2 Writer of skips.** `curate apply` runs only when drafts need review (SKILL.md step 8: "No drafts (or all drafter-skipped): step 9"), so apply writes only user declines; `curate commit` writes drafter skips and writer skips. Both go through `recordDecisions`.
- **R3 Merge key.** `decisionKey(d) = [layer, target ?? '', skip ?? kind, norm(summary)].join('\0')` (`norm` = curate-lib's text normaliser). Drafter skips have no summary, so they merge per target + skip. On merge: `run`, `date`, `src`, `reason`, `summary` take the incoming values, `claims` is the union (order kept), line position kept.
- **R4 Slice fields.** The brief's "~100 bytes/line, summary + skip + date + target" cannot feed `declined_before` (needs `src`, `run`) or "Skipped before <date>: <reason>" (needs `reason`). Rule slice: user declines carry date, kind, target, summary, reason, src, run; drafter skips carry date, skip, target, summary-or-reason. Note slice: date, skip, target, summary, reason. Each free-text field clipped to 80 chars; `SLICE_DAYS = 90`, `SLICE_MAX = 20000` bytes, newest first, whole lines only (oldest dropped past the cap). Real size ~150-250 B/line.
- **R5 Writer `skipped_before`.** Writer manifest entries gain optional `skipped_before: {date, reason}` (any status), validated by `validateReport`, printed in the `--show` MANIFEST line as `  skipped-before=<date> <one-line reason>`. This is the mechanism behind the report's "Skipped before" line.
- **R6 Note target in ledger.** Note lines store `target = knowledge/<scope>/<slug>.md` (`reportPath(r)`), rule lines store the `rules/...` path; both greppable from the bank root.
- **R7 Strict reads.** `readLedger` throws `curate/decisions.jsonl:<n>: <problem>` on a bad line (never silently rewrites or drops data); `bank check` reports every bad line.
- **R9 `target` required.** The settled format marks `target` optional, but `validateDecision` requires a non-empty `target`: every producer sets it and the merge key depends on it (`decisionKey` joins `target ?? ''`). A deliberate tightening of the line format.
- **R8 Enums come from curate-lib.** Validation uses `DRAFT_SKIPS` (rule) and `SKIP_REASONS` (note) from `bin/curate-lib.mjs`. Main is pre-PR-178 (`DRAFT_SKIPS = no-evidence|user-ordered`, `SKIP_REASONS = in-repo|dup-note|thin|pointer`); `not-rule`, `unstable`, `procedure` arrive with PR #178 through those constants, no ledger code change. Docs in this plan list only the current enums.

## Global Constraints

- Node.js >=22.5, ESM `.mjs`, no npm deps in this repo's code.
- Layered one-way imports: `bin/curate-ledger.mjs` is a domain module importing only `paths`, `util`, `time`, `curate-lib`; `bin/map.test.mjs` enforces no cycles; leaves (`curate-lib`) never import it.
- One owner per invariant: the ledger path, line format, key, slice constants live only in `bin/curate-ledger.mjs`; other modules import them (docs may name the path).
- `bin/cmd/` files stay thin; no new command (the ledger is reached through existing `curate inputs|apply|commit` and `check`).
- Reader is an agent: docs short, dense, no filler. Plain dash `-`, never an em dash.
- `context` always exits 0. Never work on `main`; work in the worktree above, branch from `origin/main`.
- Test command: `node --test --test-reporter=dot bin/ adapters/ tools/`; bank check: `node bin/bank.mjs check`.
- Test fixtures: `bin/testkit.mjs` (`flow`, `put`, `mkbank`, `runT`, `inHead`, `verify`, `commitC`, `rep`). `BANK` is pinned from `MEMORY_BANK` at first import of `paths.mjs`; unit tests of ledger functions pass an explicit `bank` argument (default `BANK`).

## Review Focus

Failure modes the spec implies but no obvious task exercises; each has a test in the owning task (marked RF).

1. A malformed ledger line (hand edit, merge conflict markers): strict throw naming the line, never a silent drop (Task 2, Task 8).
2. Old `rules/declined.jsonl` with a line lacking `reason` (pre-reason era): migrated with a placeholder reason, still valid (Task 2).
3. Ledger far larger than the cap or all older than 90 days: slice is bounded, header-only/empty slice file still written (Task 3, Task 4).
4. Rerun of `curate commit` after a failed sync, and rerun of `curate apply` with the same run: no duplicate lines, no extra churn (Tasks 2, 5, 6).
5. A run with only skips (no drafts, so no apply.json): skips still land in the ledger and in the commit (Task 6).

---

### Task 1: Ledger core (line format, validation, merge)

**Files:**
- Create: `bin/curate-ledger.mjs`
- Modify: `bin/curate-lib.mjs:17` (export `norm`)
- Test: `bin/curate-ledger.test.mjs` (create)

**Interfaces:**
- Consumes: `DRAFT_SKIPS`, `SKIP_REASONS`, `norm` from `bin/curate-lib.mjs`.
- Produces in `bin/curate-ledger.mjs`:
  - `type Decision = {layer: 'rule'|'note', target: string, skip?: string, kind: 'new'|'edit'|'skip', reason: string, summary: string, claims: string[], src: string, run: string, date: string}`
  - `export const decisionKey = (d: Decision) => string` (R3)
  - `export function validateDecision(d: unknown): string[]` (problems, `[]` = ok): layer in `rule|note`; target non-empty string; kind `new|edit` only for layer `rule`, `skip` for both; `skip` present iff kind `skip`, and in `DRAFT_SKIPS` (rule) or `SKIP_REASONS` (note); `reason` non-empty string; `summary` string; `claims` array of non-empty strings; `src`, `run` non-empty strings; `date` matches `/^\d{4}-\d{2}-\d{2}$/`.
  - `export function mergeDecisions(existing: Decision[], incoming: Decision[]) -> Decision[]` (R3; pure, inputs not mutated).

- [ ] **Step 1: Write the failing tests** in `bin/curate-ledger.test.mjs`
  - `validateDecision: accepts a rule decline, a drafter skip and a note skip` (one valid fixture each, `[]`).
  - `validateDecision: rejects`: kind `new` on a note; `skip` set with kind `new`; kind `skip` without `skip`; rule `skip: 'thin'` (note enum on rule layer); note `skip: 'no-evidence'`; empty `reason`; bad `date` `'2026-1-1'`; `claims: 'a'`; missing `target`. Each asserts one specific problem string `match`es (`/skip/`, `/reason/`, `/date/`, ...).
  - `decisionKey: ignores case/punctuation in summary, differs by layer, target and skip`.
  - `mergeDecisions: same key updates run/date/src/reason, unions claims, keeps position`: existing `[A(run r1,date 2026-10-01,claims [x:1:1]), B]`, incoming `A'(run r2, date 2026-10-30, claims [y:2:1])` -> result length 2, `result[0]` has `run:'r2'`, `date:'2026-10-30'`, `claims:['x:1:1','y:2:1']`, `result[1]` deep-equals B.
  - `mergeDecisions: new key appends; identical incoming is a no-op (deepEqual to existing); duplicate keys inside incoming merge into one`.
  - `mergeDecisions: does not mutate its inputs`.
- [ ] **Step 2: Run** `node --test bin/curate-ledger.test.mjs` - Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `decisionKey`, `validateDecision`, `mergeDecisions` in the new file; add `export` to `norm` at `bin/curate-lib.mjs:17`.
- [ ] **Step 4: Run** `node --test --test-reporter=dot bin/curate-ledger.test.mjs bin/map.test.mjs` - Expected: PASS (map.test confirms import layering).
- [ ] **Step 5: Commit** `git add bin/curate-ledger.mjs bin/curate-ledger.test.mjs bin/curate-lib.mjs && git commit -m "feat: curate decision ledger core (format, validation, merge)"`

Expected: all new tests pass; `bin/map.test.mjs` still passes.

---

### Task 2: Ledger IO and migration of `rules/declined.jsonl`

**Files:**
- Modify: `bin/curate-ledger.mjs`
- Test: `bin/curate-ledger.test.mjs`

**Interfaces:**
- Consumes: Task 1 (`validateDecision`, `mergeDecisions`), `BANK` from `bin/paths.mjs`.
- Produces in `bin/curate-ledger.mjs`:
  - `export const LEDGER_REL = 'curate/decisions.jsonl'`; `export const OLD_DECLINED_REL = 'rules/declined.jsonl'`
  - `export function migrateDeclined(bank = BANK): boolean` - true when an old file was converted. Each old line `{target, kind, summary, src, run, date, reason?}` -> `{layer:'rule', target, kind, summary, reason: reason || '(no reason recorded)', claims: [], src, run, date}`, merged into the ledger, ledger written, then the old file removed (write before remove, so a crash is rerunnable). No old file: no-op, false.
  - `export function readLedger(bank = BANK): Decision[]` - runs `migrateDeclined(bank)` first; missing file -> `[]`; blank lines skipped; a line failing JSON.parse or `validateDecision` throws `Error('curate/decisions.jsonl:<n>: <problem>')` (R7).
  - `export function recordDecisions(incoming: Decision[], bank = BANK): number` - validates every incoming line first (throws `Error('decision <target>: <problem>')`), `readLedger`, `mergeDecisions`, writes only when the merged array differs (JSON compare), creating `curate/`; returns number of lines added or changed. Output: one `JSON.stringify(line)` per line, `\n` terminated.

- [ ] **Step 1: Write the failing tests** (each uses `mkbank()` from testkit and passes `bank`)
  - `readLedger: missing file -> []`.
  - `recordDecisions: writes curate/decisions.jsonl, one JSON per line, creates curate/`; return value 1.
  - `recordDecisions: rerun with the same lines changes nothing` - return 0, file bytes identical, mtime untouched.
  - `recordDecisions: same key later run merges instead of appending` - file has 1 line with the new `run`/`date`.
  - `recordDecisions: invalid incoming line throws and writes nothing`.
  - `readLedger: malformed JSON line throws naming line 2` (RF1): fixture two lines, second `{not json`; `assert.throws(() => readLedger(b), /curate\/decisions\.jsonl:2:/)`.
  - `readLedger: schema-invalid line throws naming the line` (e.g. `skip` missing on kind `skip`).
  - `migrateDeclined: old lines become layer:rule decisions, old file removed` - fixture `rules/declined.jsonl` with two lines (one `kind:'edit'`, one with no `reason`) -> ledger has both with `layer:'rule'`, `claims:[]`, placeholder reason `'(no reason recorded)'` on the second (RF2); `existsSync(rules/declined.jsonl)` false.
  - `migrateDeclined: merges into an existing ledger and is idempotent` - second call returns false, ledger unchanged.
  - `readLedger: triggers the migration`.
- [ ] **Step 2: Run** `node --test bin/curate-ledger.test.mjs` - Expected: new tests FAIL.
- [ ] **Step 3: Implement** the four exports in `bin/curate-ledger.mjs` (node:fs sync APIs; `mkdirSync(..., {recursive:true})`).
- [ ] **Step 4: Run** `node --test --test-reporter=dot bin/curate-ledger.test.mjs bin/map.test.mjs` - Expected: PASS.
- [ ] **Step 5: Commit** `git commit -am "feat: curate ledger IO and declined.jsonl migration"` (after `git add bin/curate-ledger.test.mjs`).

Expected: all pass; no other module touched.

---

### Task 3: Bounded slices

**Files:**
- Modify: `bin/curate-ledger.mjs`
- Test: `bin/curate-ledger.test.mjs`

**Interfaces:**
- Consumes: Task 1 `Decision`.
- Produces in `bin/curate-ledger.mjs`:
  - `export const SLICE_DAYS = 90, SLICE_MAX = 20000`
  - `export function sliceFor(decisions: Decision[], layer: 'rule'|'note', now: Date = new Date()): string` - returns the slice file text (R4): first line `# decisions (layer=<layer>, last 90 days, newest first; one line each)`, then one line per kept decision, `\n`-terminated.
    - Kept: `d.layer === layer` and `d.date >= today(new Date(now - SLICE_DAYS*864e5))` (string compare, `today` from `bin/time.mjs`).
    - Order: newest `date` first, ties keep ledger order reversed (later line first).
    - Rule user decline (kind `new|edit`): `<date> declined-<kind> <target> | <summary> | reason: <reason> | src: <src> | run: <run>`.
    - Rule skip: `<date> skip:<skip> <target> | <summary || reason>`.
    - Note skip: `<date> skip:<skip> <target> | <summary> | <reason>`.
    - Each free-text field (summary, reason) clipped to 80 chars with `…`; newlines collapsed (`one` from `bin/util.mjs`).
    - Whole lines are added until adding the next would exceed `SLICE_MAX` bytes (`Buffer.byteLength`); the rest (older) is dropped.

- [ ] **Step 1: Write the failing tests**
  - `sliceFor: only the requested layer` (rule + note decisions mixed; rule slice has no note target).
  - `sliceFor: drops lines older than 90 days, keeps day 90` with a fixed `now` (e.g. `new Date('2026-10-30T12:00:00')`; cutoff = `today(now - 90*864e5)` = `2026-08-01`): date `2026-08-01` kept, `2026-07-31` dropped.
  - `sliceFor: newest first`.
  - `sliceFor: rule decline line carries src, run, reason; rule skip falls back to reason when summary is empty` - assert exact line strings.
  - `sliceFor: note skip line` exact string.
  - `sliceFor: clips long summary/reason to 80 chars and collapses newlines`.
  - `sliceFor: bounded` (RF3): 5000 note skips -> `Buffer.byteLength(out) <= SLICE_MAX`, first data line is the newest decision, header present; every line ends intact (last char `\n`, no partial line: each data line matches `/^\d{4}-\d{2}-\d{2} skip:/`).
  - `sliceFor: empty or all-old ledger -> header line only` (RF3).
- [ ] **Step 2: Run** `node --test bin/curate-ledger.test.mjs` - Expected: new tests FAIL.
- [ ] **Step 3: Implement** `sliceFor`.
- [ ] **Step 4: Run** `node --test --test-reporter=dot bin/curate-ledger.test.mjs` - Expected: PASS.
- [ ] **Step 5: Commit** `git commit -am "feat: bounded decision slices for the curate agents"`.

Expected: all pass.

---

### Task 4: `curate inputs` writes the two slices

**Files:**
- Modify: `bin/curate-inputs.mjs:4-45` (header comment, `curateInputs`)
- Test: `bin/curate-inputs.test.mjs`

**Interfaces:**
- Consumes: `readLedger`, `sliceFor` (Tasks 2-3).
- Produces: run-dir files `decisions-rule.txt` and `decisions-note.txt` (always written, header-only when empty). `readLedger` throws on a bad ledger line: `curateInputs` lets it propagate (the dispatcher prints `bank: curate inputs: <message>` and exits 1, SKILL.md step 5 "Failure: stop, report"). Replace the header comment line "The declined ledger is read from rules/declined.jsonl by the drafter directly." with the slice description.

- [ ] **Step 1: Write the failing tests** in `bin/curate-inputs.test.mjs` (the file's fixture bank `b` is shared; put ledger lines with `put(b, 'curate/decisions.jsonl', ...)` in each test and delete after, or use a distinct run id):
  - `curate-inputs: writes decisions-rule.txt and decisions-note.txt (layer-filtered, header first)` - ledger with a rule decline dated today, a rule skip, a note skip: rule file contains the decline and skip lines and not the note target; note file the reverse.
  - `curate-inputs: no ledger -> both files exist with only the header`.
  - `curate-inputs: old rules/declined.jsonl is migrated first` (RF2): fixture `rules/declined.jsonl` today-dated -> after inputs, `decisions-rule.txt` has its `declined-new` line, old file gone, `curate/decisions.jsonl` exists.
  - `curate-inputs: bad ledger line fails through bank curate inputs with exit 1 naming the line` (via `runT(b, 'curate', 'inputs', '--run', RUN)`; stderr matches `/curate\/decisions\.jsonl:1:/`).
  - Update the existing `wired through bank curate inputs` test to also assert both new files exist.
- [ ] **Step 2: Run** `node --test bin/curate-inputs.test.mjs` - Expected: new tests FAIL.
- [ ] **Step 3: Implement** in `curateInputs`: `const led = readLedger();` then `writeFileSync(join(R.dir,'decisions-rule.txt'), sliceFor(led,'rule'))` and the note twin.
- [ ] **Step 4: Run** `node --test --test-reporter=dot bin/curate-inputs.test.mjs bin/map.test.mjs` - Expected: PASS.
- [ ] **Step 5: Commit** `git commit -am "feat: curate inputs writes decisions-rule.txt and decisions-note.txt"`.

Blocked by: Tasks 2, 3.
Expected: pass; `index.txt`, `rules.json`, `skills.txt` unchanged.

---

### Task 5: `curate apply` records user declines in the ledger

**Files:**
- Modify: `bin/curate-apply.mjs:218-233` (replace the `rules/declined.jsonl` block; drop now-unused `appendFileSync` import if unused)
- Test: `bin/curate-apply.test.mjs` (tests at lines ~303-340, 403-463)

**Interfaces:**
- Consumes: `recordDecisions` (Task 2).
- Produces: each declined draft -> `{layer:'rule', target, kind: 'new'|'edit' (as today: edit when the target or `from` exists), skip: undefined, summary, reason (user's words), claims: d.claims || [], src, run: R.run, date}` via `recordDecisions`. The in-run `(run, target)` seen-set is removed: idempotency is now the merge key (R3). `apply.json` shape unchanged. Error behaviour unchanged (decline without reason exits 1 before anything is written).

- [ ] **Step 1: Update/write failing tests**
  - Rewrite `apply --yes: declined drafts append new and edit lines to rules/declined.jsonl, idempotent on rerun` -> `... to curate/decisions.jsonl ...`: read `curate/decisions.jsonl`, deepEqual the three rows with `layer:'rule'`, `claims` equal to the draft's claim ids, same `kind/summary/src/run/date/reason`; rerun gives identical file (no duplicates).
  - Rewrite `apply --yes: declined rows carry the user reason only, decline_hint ignored` against the new file and row shape (assert no `hint` text in the file).
  - New `apply --yes: a decline of the same target+summary in a later run merges into one line (run/date updated)`: write an existing ledger line (older run id/date) via `put`, run apply declining the same target/summary, assert 1 line with the new `run` and today's `date`.
  - Update the three negative tests (`all approved`, `no reason`, `only decline_hint`, `malformed`) to assert `!existsSync(join(b, 'curate', 'decisions.jsonl'))`.
  - New (RF4) `apply --yes: legacy rules/declined.jsonl is migrated when a decline is recorded`.
- [ ] **Step 2: Run** `node --test bin/curate-apply.test.mjs` - Expected: changed tests FAIL.
- [ ] **Step 3: Implement**: build `Decision[]` from `declinedRows` and call `recordDecisions`.
- [ ] **Step 4: Run** `node --test --test-reporter=dot bin/curate-apply.test.mjs bin/curate-commit.test.mjs bin/curate-commit-stamp.test.mjs` - Expected: PASS.
- [ ] **Step 5: Commit** `git commit -am "feat: curate apply records user declines in curate/decisions.jsonl"`.

Blocked by: Task 2.
Expected: apply tests pass; no `rules/declined.jsonl` is written anywhere.

---

### Task 6: `curate commit` records drafter and writer skips

**Files:**
- Modify: `bin/curate-commit.mjs` (new helper `skipDecisions(R, drafts, reports, lg): Decision[]` exported for tests; call site after the `approved` path check at ~line 95, before the `files` stamping loop so `bank sync` commits the ledger)
- Test: `bin/curate-commit.test.mjs`

**Interfaces:**
- Consumes: `recordDecisions` (Task 2); `readReports`, `reportPath`, `groupSrc`, `lessonGroups`, `one` from `bin/curate-lib.mjs`.
- Produces `skipDecisions`:
  - Drafter skip (`drafts.json` entries with `skip`): `{layer:'rule', target: d.target, skip: d.skip, kind:'skip', reason: one(d.reason), summary: one(d.summary || ''), claims: d.claims, src: d.src || groupSrc(lg, d.target), run: R.run, date: today()}`.
  - Writer skip (`readReports(R)` entries with `status:'skip'`): `{layer:'note', target: reportPath(r), skip: r.reason, kind:'skip', reason: one(r.note || r.reason), summary: one(r.summary), claims: r.claims, src: reportSrc(r)[0] || '?', run: R.run, date: today()}` (R6).
  - Entries that fail `validateDecision` are not dropped silently: commit prints `bank: curate commit: ledger: <problem>` and returns 1 (verify already guarantees valid skips, so this is a guard, not a path).
  - Called with `recordDecisions(skipDecisions(...))`; errors from it print `bank: curate commit: <message>` and return 1 before any log is stamped.

- [ ] **Step 1: Write the failing tests** in `bin/curate-commit.test.mjs` (use `flow()`, `rep`, `put`, `verify`, `commitC`, `inHead`):
  - `commit: writer skip lands in curate/decisions.jsonl and in the commit`: `rep(d,'w1',{status:'skip', reason:'dup-note', summary:'dup note', note:'covered by knowledge/p/x.md', claims:[id]})`, verify, commit -> `inHead(b)` includes `curate/decisions.jsonl`; the line has `layer:'note'`, `target:'knowledge/p/note-one.md'`, `skip:'dup-note'`, `reason:'covered by knowledge/p/x.md'`, `run:id`, `src` = the claim's log.
  - `commit: drafter skip with no apply.json is recorded` (RF5): `drafts.json` with only `{target:'rules/p/r1.md', skip:'no-evidence', reason:'no evidence', decline_hint:'h', claims:[...]}` -> commit exits 0, ledger line `layer:'rule', kind:'skip', skip:'no-evidence'`.
  - `commit: rerun after a failed sync does not duplicate ledger lines` (RF4): call `skipDecisions` + `recordDecisions` twice via the exported helper on the same bank, assert 1 line.
  - `commit: a skip repeated in a later run merges (run/date updated, one line)`.
  - `commit: non-skip drafts and written notes add no ledger lines` (note `new` entry only -> `curate/decisions.jsonl` absent or unchanged).
  - `skipDecisions: pure mapping` unit test on hand-built `drafts`/`reports` asserting exact objects (use fixed `R = {run:'r1'}` and `lg = new Map()`).
- [ ] **Step 2: Run** `node --test bin/curate-commit.test.mjs` - Expected: new tests FAIL.
- [ ] **Step 3: Implement** `skipDecisions` and the call.
- [ ] **Step 4: Run** `node --test --test-reporter=dot bin/curate-commit.test.mjs bin/curate-commit-stamp.test.mjs bin/curate-verify.test.mjs` - Expected: PASS.
- [ ] **Step 5: Commit** `git commit -am "feat: curate commit records drafter and writer skips in the ledger"`.

Blocked by: Task 2.
Expected: pass; commit body text unchanged (ledger is a committed file, not body content).

---

### Task 7: Writer manifest `skipped_before`

**Files:**
- Modify: `bin/curate-lib.mjs:203-226` (`validateReport`), `bin/curate-apply.mjs:22-27` (MANIFEST line in `showDrafts`)
- Test: `bin/curate-pure.test.mjs` (validateReport) and `bin/curate-apply.test.mjs` (--show)

**Interfaces:**
- Consumes: nothing new.
- Produces: manifest entry optional field `skipped_before: {date: 'YYYY-MM-DD', reason: string}` (R5). `validateReport` problem `skipped_before must be {date, reason}` when present but not an object with `date` matching `/^\d{4}-\d{2}-\d{2}$/` and non-empty string `reason`. `showDrafts` appends `  skipped-before=<date> <one(reason)>` to the entry's MANIFEST line (after `reason=`). Update the schema comment above `validateReport`.

- [ ] **Step 1: Write the failing tests**
  - `validateReport: skipped_before accepted when {date, reason}; rejected when a string, missing date, bad date, or empty reason` (valid entry base `{target:'p/n', status:'new', claims:['a:1:1'], summary:'s'}`).
  - `apply --show: MANIFEST line carries skipped-before` : `rep(d,'w1',{status:'updated', skipped_before:{date:'2026-10-01', reason:'thin: one-off'}})` plus a non-skip draft so `--show` prints; stdout matches `/p\/note-one  updated  claims=.*  adds note one  skipped-before=2026-10-01 thin: one-off/`.
  - `verify: entry with bad skipped_before fails` (`verify` stdout matches `/bad writer report p\/note-one: skipped_before/`).
- [ ] **Step 2: Run** `node --test bin/curate-pure.test.mjs bin/curate-apply.test.mjs bin/curate-verify.test.mjs` - Expected: new tests FAIL.
- [ ] **Step 3: Implement** both edits.
- [ ] **Step 4: Run** `node --test --test-reporter=dot bin/` - Expected: PASS.
- [ ] **Step 5: Commit** `git commit -am "feat: writer manifest skipped_before, shown in apply --show"`.

Blocked by: Task 5 (same file `bin/curate-apply.mjs`).
Expected: pass; entries without the field behave as before.

---

### Task 8: `bank check` validates the ledger

**Files:**
- Modify: `bin/check.mjs` (new block in `checkData`, near the secret scan at ~line 89: include `curate/` in the secret-scan folder list or scan the ledger file)
- Test: `bin/check.test.mjs`

**Interfaces:**
- Consumes: `validateDecision`, `LEDGER_REL` (Tasks 1-2). Do not call `readLedger` (it migrates/writes; check is read-only): parse lines locally.
- Produces: for every ledger line a problem `bad.push('curate/decisions.jsonl:<n>: <problem>')` (invalid JSON -> `invalid JSON`); secret patterns hit in the ledger -> same `possible secret` message as other folders. Leftover `rules/declined.jsonl` -> `warn.push('warn: rules/declined.jsonl: legacy ledger; run bank curate inputs to migrate to curate/decisions.jsonl')`.

- [ ] **Step 1: Write the failing tests** in `bin/check.test.mjs` (use its `put`, `run`, `note`):
  - `check: valid curate/decisions.jsonl passes`.
  - `check: bad ledger lines are reported with line numbers` (RF1): line 1 valid, line 2 `{not json`, line 3 schema-invalid -> stdout/err matches `curate/decisions.jsonl:2:` and `:3:`, exit non-zero.
  - `check: secret in the ledger is flagged` (reuse an existing AKIA-style fixture from the secrets test in this file).
  - `check: legacy rules/declined.jsonl warns`.
- [ ] **Step 2: Run** `node --test bin/check.test.mjs` - Expected: new tests FAIL.
- [ ] **Step 3: Implement** the block.
- [ ] **Step 4: Run** `node --test --test-reporter=dot bin/check.test.mjs bin/map.test.mjs` then `node bin/bank.mjs check` - Expected: PASS / no new errors.
- [ ] **Step 5: Commit** `git commit -am "feat: bank check validates curate/decisions.jsonl"`.

Blocked by: Task 2.
Expected: pass.

---

### Task 9: Drafter reads the rule slice (docs)

**Files:**
- Modify: `agent-skills/curate/agents/curate-drafter.md` (frontmatter description line 3; Task prompt list lines 5-21; Steps 1 and the `declined_before` bullet at line 38)
- Modify: `agent-skills/curate/SKILL.md` (step 5 text and step 6 Draft-rules lines ~46-54)
- Modify: `agent-skills/curate/references/terms.md` (add `Decision slice` term)
- Test: `bin/context.test.mjs` (add after the `curate-writer` agent test at ~line 176)

**Interfaces:**
- Produces wording: drafter task prompt gains `decisions=<run dir>/decisions-rule.txt` (slice of `curate/decisions.jsonl`: header line then one line per decision, last 90 days, newest first; formats exactly as in R4/Task 3; missing/header-only = none). The "Inputs in bank: declined ledger `rules/declined.jsonl`..." sentence is removed. Step 1 reads `decisions=`. The `declined_before` bullet keeps its mechanism verbatim in effect: a `declined-new|declined-edit` line with the same root cause, or `declined-edit` on the same `target` with the same change, -> copy `{summary, src, run, date}` (read from that line's `|`-separated fields) into `declined_before`, never skip, latest wins, weigh its `reason`. A `skip:<skip>` line on the same target/root cause is context for the worth judgment only (no `declined_before`). SKILL.md step 5 lists `decisions-rule.txt` and `decisions-note.txt` as written by `bank curate inputs`; step 6 drafter task-prompt line adds `decisions=<run dir>/decisions-rule.txt` and drops "The drafter reads the declined ledger `rules/declined.jsonl` in the bank itself". `terms.md`: `Decision slice`: bounded view of `curate/decisions.jsonl` for one layer, written by `bank curate inputs`; agents never read the ledger itself.

- [ ] **Step 1: Write the failing test** `curate-drafter: reads decisions= slice, not the ledger` in `bin/context.test.mjs`: reads `curate-drafter.md` and `SKILL.md`; asserts drafter matches `/decisions=.*decisions-rule\.txt/`, `!includes('rules/declined.jsonl')`, still matches `/declined_before/`; SKILL.md matches `/decisions-rule\.txt/` and `!includes('rules/declined.jsonl')`; `description:` line of the drafter does not say "declined ledger".
- [ ] **Step 2: Run** `node --test bin/context.test.mjs` - Expected: FAIL.
- [ ] **Step 3: Edit** the three docs as described.
- [ ] **Step 4: Run** `node --test --test-reporter=dot bin/context.test.mjs bin/check.test.mjs` - Expected: PASS.
- [ ] **Step 5: Commit** `git commit -am "docs: drafter reads decisions-rule.txt slice"`.

Blocked by: Task 4.
Expected: pass; `declined_before` JSON shape in the Output block unchanged.

---

### Task 10: Writer reads the note slice; report shows "Skipped before" (docs)

**Files:**
- Modify: `agent-skills/curate/agents/curate-writer.md` (frontmatter description, Task prompt list, Steps 1-2, manifest example)
- Modify: `agent-skills/curate/SKILL.md` (step 6 Write-knowledge task-prompt line)
- Modify: `agent-skills/curate/references/report-format.md` (Writer manifest field list; Report block)
- Test: `bin/context.test.mjs` (extend the `curate-writer` test at line 161)

**Interfaces:**
- Produces wording: writer task prompt gains `decisions=<run dir>/decisions-note.txt` (slice of `curate/decisions.jsonl`, note layer: lines `<date> skip:<skip> <target> | <summary> | <reason>`, last 90 days, newest first). Step 1 reads it. Step 2: a claim whose topic matches a previous skip line is weighed in the worth judgment (a past `thin` with no new anchor stays a skip; fresh evidence can overturn it); never auto-skip. The manifest entry gets optional `skipped_before: {"date":"YYYY-MM-DD","reason":"<reason from the slice line>"}` (any status; R5), added to the JSON example. `report-format.md`: manifest field list gains `skipped_before`; the `--show` MANIFEST line description gains `skipped-before=<date> <reason>`; the Report block KNOWLEDGE note lines gain an optional 4th line `Skipped before <date>: <reason>` (only when the entry has `skipped_before`), mirroring `Declined before` in Rule drafts. SKILL.md writer line adds `decisions=<run dir>/decisions-note.txt`.

- [ ] **Step 1: Write the failing assertions** in the writer test: `/decisions=.*decisions-note\.txt/`, `/skipped_before/`, and a new `report-format.md` assertion `/Skipped before <date>: <reason>/`; SKILL.md matches `/decisions-note\.txt/`.
- [ ] **Step 2: Run** `node --test bin/context.test.mjs` - Expected: FAIL.
- [ ] **Step 3: Edit** the three docs.
- [ ] **Step 4: Run** `node --test --test-reporter=dot bin/` - Expected: PASS (existing writer assertions on skip reasons and `facts=` still hold).
- [ ] **Step 5: Commit** `git commit -am "docs: writer reads decisions-note.txt, report shows Skipped before"`.

Blocked by: Task 7 (field exists in code), Task 9 (same files `SKILL.md`, `context.test.mjs`).
Expected: pass.

---

### Task 11: Eval harness follows the new drafter input

**Files:**
- Modify: `eval/curate-roles/cases.mjs` (`declinedRow` ~line 47, `mkD` fixture ~54-58, three `extraFiles` with `'rules/declined.jsonl'` at ~163/193/212, drafter branch of `mkCaseBank` ~246-254)
- Modify: `eval/curate-roles/run.mjs:57` (drafter task prompt)
- Test: `eval/curate-roles/cases.test.mjs` (~line 102), `eval/curate-roles/run.test.mjs` (~52-54)

**Interfaces:**
- Consumes: `sliceFor` (Task 3) - the fixture ledger is a `Decision[]` (the old `declinedRow` as `{layer:'rule', target:'rules/demo/cache-ttl.md', kind:'new', summary:'Cache TTL is 5 minutes', reason:'user declined: config handles it', claims:[], src:'work/demo/log/2026-10-10-1200-old.md', run:'r-old', date: <today - 3 days via today(new Date(Date.now()-3*864e5))>}`); `mkCaseBank` writes `ctx.decisions = <xd>/<id>-decisions-rule.txt` = `sliceFor(fixtureDecisions, 'rule')`; `ctx` gains `decisions`; the drafter prompt line list becomes `bank, repo, project, out, lessons, index, rules, skills, decisions` (the case banks no longer contain `rules/declined.jsonl`).

- [ ] **Step 1: Update tests first**: `run.test.mjs` expects line keys `['bank','repo','project','out','lessons','index','rules','skills','decisions']`; `cases.test.mjs` replaces the `rules/declined.jsonl` assertion with `readFileSync(ctx.decisions)` matching `/declined-new rules\/demo\/cache-ttl\.md/` and `existsSync(join(ctx.bank,'rules/declined.jsonl'))` false.
- [ ] **Step 2: Run** `node --test eval/curate-roles/` - Expected: FAIL.
- [ ] **Step 3: Implement** the fixture and prompt changes.
- [ ] **Step 4: Run** `node --test --test-reporter=dot eval/ bin/` and `node eval/run.mjs --dry` - Expected: PASS (the writer eval prompt is already out of date with `curate-writer.md` and is out of scope; no live model run).
- [ ] **Step 5: Commit** `git commit -am "eval: curate-roles drafter fixture uses the decisions slice"`.

Blocked by: Tasks 3, 9.
Expected: pass; no live eval needed (deterministic tests only).

---

### Task 12: Ledger docs (glossary, protocol, spec, map, ADR, SKILL apply/commit text)

**Files:** (docs-only call, one topic: the ledger as data)
- Modify: `protocol/glossary.md` (the `#### Declined ledger` entry at line ~41 becomes `#### Decision ledger`)
- Modify: `protocol/protocol.md:13`
- Modify: `docs/spec/memory/README.md` (Bank tree ~line 40-52; Layers section ~line 64-70)
- Modify: `docs/spec/memory/curator.md` (roles table line 35; line 55; lines 71, 75, 78, 83)
- Modify: `docs/map.md` (lines 37, 40, 59, 107; add `bin/curate-ledger.mjs` in the bin file list)
- Modify: `docs/adr/0033-curate-trace-and-signals.md` (Status line: append "decision 3 amended by backlog item curate-decision-ledger (ledger moved to `curate/decisions.jsonl`, also records skips)"; decision 3 body line 20-21 path)
- Modify: `docs/adr/0033-memory-bank.md:18` (decision 2 body references "appended to `rules/declined.jsonl`" -> `curate/decisions.jsonl`)
- Modify: `agent-skills/curate/SKILL.md` (step 8 apply sentence, step 9 commit sentence)
- Modify: `agent-skills/curate/references/report-format.md` (line ~60 "Reasons land in `rules/declined.jsonl`")
- Test: `bin/context.test.mjs` (assertions), `bin/map.test.mjs` runs unchanged as the gate

**Interfaces / wording:**
- Glossary `#### Decision ledger`: "`curate/decisions.jsonl`. One line per distinct root cause of a /curate decision: a lesson the user declined, a rule draft the drafter skipped, a note the writer skipped. Written by /curate, never read whole: agents get bounded slices. `curate/` is a bank folder outside the three layers." Keep glossary under budget (`context.test.mjs` caps `check` at OUT_MAX).
- `protocol.md:13`: "To reopen a declined lesson, delete its line in `curate/decisions.jsonl` or order the rule in a session."
- README tree adds `curate/decisions.jsonl        # /curate decision ledger: user declines + drafter/writer skips; committed, never loaded, not indexed`; Layers section adds one sentence: `curate/` is not a layer (no load, no search, no INDEX).
- curator.md: drafter input `decisions-rule.txt`; writer input `decisions-note.txt`; step 1/inputs lists both slice files; apply "records each declined draft in `curate/decisions.jsonl`"; commit "records drafter and writer skips in `curate/decisions.jsonl` before `bank sync`"; line 55 "Decision ledger" paragraph (slice, 90 days, `declined_before` unchanged).
- map.md: ledger paragraph replaced (`bank:curate/decisions.jsonl`: decision ledger, written by `curate apply` (declines) and `curate commit` (skips) through `recordDecisions()`, read by `curateInputs()` into the slices); `recordDecisions()`/`sliceFor()` are backticked names that `bin/map.test.mjs` requires to exist as `function name` / `name =` in `bin/*.mjs` (they do after Task 2/3).
- SKILL.md step 8: apply "records declines in `curate/decisions.jsonl`"; step 9: commit "also records this run's drafter and writer skips in `curate/decisions.jsonl`".
- report-format.md line 60: path `curate/decisions.jsonl`.

- [ ] **Step 1: Write the failing assertions** in `bin/context.test.mjs`: `glossary` output (`run(bank, repo, 'context', 'glossary')`) matches `/^#### Decision ledger\n\n`curate\/decisions\.jsonl`\./m` and not `/Declined ledger/`; `protocol` output matches `/curate\/decisions\.jsonl/` and not `/rules\/declined\.jsonl/`; a repo-wide guard test: `git grep -n "rules/declined.jsonl"` over `protocol agent-skills docs/spec docs/map.md bin/*.mjs eval` (excluding `bin/curate-ledger.mjs` and `*.test.mjs`) returns nothing.
- [ ] **Step 2: Run** `node --test bin/context.test.mjs` - Expected: FAIL.
- [ ] **Step 3: Edit** all files above.
- [ ] **Step 4: Run** `node --test --test-reporter=dot bin/ adapters/ tools/` and `node bin/bank.mjs check` - Expected: PASS (map.test checks backticked paths and function names).
- [ ] **Step 5: Commit** `git commit -am "docs: decision ledger in glossary, protocol, spec, map, ADR 0033, curate skill"`.

Blocked by: Tasks 9, 10 (shared files `SKILL.md`, `report-format.md`, `context.test.mjs`), Task 6 (commit behaviour documented), Task 8.
Expected: pass; `rules/declined.jsonl` appears only in `bin/curate-ledger.mjs` (`OLD_DECLINED_REL`) and tests, and in `docs/proposals/*` history (untouched).

---

### Task 13: End-to-end live smoke (test only)

**Files:**
- Test: `bin/curate-ledger-flow.test.mjs` (create)

**Interfaces:**
- Consumes: everything above through the CLI only (`runT`, `flow`, `rep`, `verify`, `commitC`, `inHead`, `g` from `bin/testkit.mjs`).

- [ ] **Step 1: Write the test** `curate ledger flow: skips and declines persist across runs, slices stay bounded, legacy file migrates`:
  1. `flow(b => { put(b, 'rules/declined.jsonl', <one legacy today-dated line for rules/p/old.md>); g(b,'add','-A'); g(b,'commit','-m','legacy declined'); })` baseline: `flow(pre)` runs `pre` after `prepBank`'s seed commit and `put` never git-commits, so the legacy file must be committed here for its later deletion to be recordable in a commit; writer `skip` entry (`dup-note`, `note: 'covered by x'`) via `rep`; `drafts.json` with one skip (`no-evidence`) and one non-skip draft (staged file) so apply is needed.
  2. `runT(b,'curate','inputs','--run',id)` - assert `rules/declined.jsonl` gone, `curate/decisions.jsonl` holds the migrated line, `decisions-rule.txt` shows `declined-new rules/p/old.md`.
  3. `apply --yes none --decline-reasons` (decline the non-skip draft with a user reason), `verify`, `commitC`; assert `inHead(b)` includes `curate/decisions.jsonl` and the deletion of `rules/declined.jsonl`; ledger has exactly: migrated decline, new decline, drafter skip, note skip (4 lines), all `validateDecision`-valid, all `run` fields correct except the migrated one.
  4. Start a second run on the same bank (fresh logs: `put` a new log + `prep`), repeat the same skip and decline with the same targets/summaries; after commit the ledger still has 4 lines and the repeated ones carry the new run id (merge, RF4).
  5. Inject 3000 extra old-and-new note lines into the ledger, rerun `curate inputs` for the second run: `decisions-note.txt` is `<= 20000` bytes and `decisions-rule.txt` still contains the recent decline (RF3).
  6. `node bin/bank.mjs check` (via `runT(b,'check')`) exits 0 on the final bank.
- [ ] **Step 2: Run** `node --test bin/curate-ledger-flow.test.mjs` - Expected: PASS when Tasks 1-8 are done (FAIL before).
- [ ] **Step 3: Run the full suite** `node --test --test-reporter=dot bin/ adapters/ tools/` and `node eval/run.mjs --dry` - Expected: PASS.
- [ ] **Step 4: Commit** `git add bin/curate-ledger-flow.test.mjs && git commit -m "test: curate ledger end-to-end flow"`.

Blocked by: Tasks 4, 5, 6, 8.
Expected: full suite green; this is the "live smoke before merge" for the pipeline change (CLI-level, real bank repo, real commit), a model-driven live run (`eval/run.mjs --model sonnet`) stays a manual pre-merge step for the owner.

---

## Dependency order

1 -> (2, 3) -> (4, 5, 6, 8 parallel-safe: distinct files) -> 7 (after 5) -> 9 (after 4) -> 10 (after 7, 9) -> 11 (after 3, 9) -> 12 (after 6, 8, 9, 10) -> 13 (after 4, 5, 6, 8).

## Self-review notes

- Spec coverage: 1 (Tasks 1-2, 12), 2 (Tasks 1, 5, 6), 3 (Tasks 1, 5, 6), 4 (Tasks 2, 12, 8), 5 (Tasks 3, 4), 6 (Task 9), 7 (Tasks 7, 10), 8 (Tasks 9, 10, 12), 9 (every task; `bin/context.test.mjs` in 9, 10, 12).
- Type consistency: `Decision`, `decisionKey`, `validateDecision`, `mergeDecisions`, `readLedger`, `recordDecisions`, `migrateDeclined`, `sliceFor`, `LEDGER_REL`, `OLD_DECLINED_REL`, `SLICE_DAYS`, `SLICE_MAX` used with the same names across tasks; `skipped_before` / `skipped-before=` consistent between Tasks 7 and 10.
- PR #178 interaction: enums come from `curate-lib` constants (R8); Task 9/10 edit `curate-drafter.md`, `curate-writer.md`, `SKILL.md`, glossary, which #178 also touches: expect textual conflicts there, resolved when #178 merges (not before).
Task 1: done 8a7cc49
Task 2: done b3483b9
Task 3: done d0583ac
Task 4: done c9d4eee
Task 5: done 0abe588
Task 6: done 4e0dad1
Task 8: done 32e1513
Task 7: done f201671
Task 9: done 9024270
Task 10: done ac1ed2e
Task 11: done 504d06e
Task 12: done 76d1c35
Task 13: done db1babd
