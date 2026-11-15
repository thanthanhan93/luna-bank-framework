# Curate drafter wrongly rejects lessons Implementation Plan

> Run under /orchestrate.

**Goal:** A lesson that passes the protocol's rule or skill conditions is drafted, not skipped: the extractor keeps the user quote, the drafter accepts it and untagged `Failures:` evidence, "already covered" gets its own skip value, and recurring-by-nature situations satisfy condition 1 with one witness.

**Architecture:** F1 adds an optional `quote` string to the extractor candidate and passes it through `validate` into `claims-lesson.json`. F2 and F4 are drafter-prompt edits (`curate-drafter.md`), guarded by prompt-text tests in `bin/feature/context.test.mjs`. F3 adds `covered` to `DRAFT_SKIPS` (the one owner, `bin/entity/ledger.mjs`); `verify`, `commit`, `apply` and `bank check` already read that list, so they need tests but no code.

**Spec:** `/Users/than.an/bank/docs/reports/2026-11-02-curate-drafter-wrong-rejections-report.md` (F1-F4, Handoff); backlog item `fix-curate-drafter-wrongly-rejects-lessons`.

## Global Constraints

- Worktree: `/Users/than.an/workspace/luna-bank-framework/.worktrees/fix-curate-drafter-1102` (branch `fix-curate-drafter-1102`); never edit `main`.
- Test command: `node --test --test-reporter=dot bin/ adapters/ tools/`; bank check: `node bin/bank.mjs check`; eval role tests (not in the first command): `node --test --test-reporter=dot eval/curate-roles/`.
- `bin/` code follows `rules/CODING_STANDARDS.md`: one owner per invariant, imports point down only, no new deps. `DRAFT_SKIPS` stays owned by `bin/entity/ledger.mjs`; nobody keeps a private copy.
- Prompt files (`agent-skills/`) follow `rules/DESIGN_STANDARDS.md`: short, dense, no filler; add a sentence only if it changes what the reader does; changing a term: grep its old wording across `protocol/`, `agent-skills/`, `agents/` and fix each hit in the same commit.
- Plain dash "-" only, never an em dash.
- New skip value is exactly `covered` (not a `no-evidence` prefix). Reason text: `covered by <path>`, path read by the drafter. Existing `skip:no-evidence` lines in `curate/decisions.jsonl` stay valid and readable: tests that use `no-evidence` today (`bin/entity/ledger.test.mjs:12,289`, `bin/feature/check.test.mjs:358`, `bin/feature/curate/inputs.test.mjs:162-171`, `bin/testkit.mjs:134`) stay unmodified and green.
- `quote` on a candidate is optional. Shape when present: a string, newlines collapsed to one space (`one()` from `bin/infra/util.mjs`); blank or `null` = absent.
- Every new test must fail on an assertion before its change (run it, see the failure, then implement).
- Each task ends with one commit on the worktree branch; no push, no PR, no merge.

## Review Focus

- A `quote` with an embedded double quote, a newline, unicode or blank text must survive or normalize predictably: Task 1 tests.
- A malformed non-string `quote` must fail the batch, not reach the drafter: Task 1 test.
- Old `skip:no-evidence` ledger lines still pass `validateDecision` and `bank check`: existing tests listed in Global Constraints; Task 4 asserts it in its own new test as well.
- `covered` accepted for rule and skill layers, rejected for the note layer: Task 4 test.
- Drafter evidence wording and `curator.md` drift apart: Task 3 asserts both files carry the same phrases.
- Eval case `d-dup` still expects `no-evidence` for a covered lesson and would fail the live role eval after Task 5: Task 6.
- Not testable by unit test (checked only by the live smoke): the drafter cites a cover path it actually read; the drafter copies a user quote faithfully (verify checks shape, not truth).
- Ruling-candidate R1: `verify.mjs:227-230` accepts only `user <date> "<text>"`, `commit <sha>` and `<path>:<line>` as quote shapes. A `Failures:` line that cites cmd+output only (no file:line, no user quote) has no quote shape, so it still ends as `no-evidence`. Do not change `verify.mjs` now; if the live smoke shows such lines wrongly skipped, record a Ruling and add a quote shape (`verify.mjs` regex plus test) as a follow-up task.
- Standards note for the critic: `rules/DESIGN_STANDARDS.md` prefers fixing a misread condition in its owner (`protocol/protocol.md` Rules); the decision is to fix it in `curate-drafter.md` (Task 8). Settled; do not reopen.

## File Structure

| File | Change |
|-|-|
| `bin/feature/curate/lib.mjs` | `validateBatch`: validate and normalize `quote` |
| `bin/feature/curate/validate.mjs` | `claims-lesson.json` map only: pass `quote` through |
| `agent-skills/curate/agents/curate-extractor.md` | Output: document `quote` |
| `agent-skills/curate/agents/curate-drafter.md` | `lessons=` line (T2); Evidence bullet (T3); `covered` (T5); recurrence reading (T8) |
| `bin/entity/ledger.mjs` | `DRAFT_SKIPS` gains `covered` |
| `eval/curate-roles/cases.mjs` | case `d-dup` expects `covered` |
| docs (`curator.md`, `report-format.md`, `terms.md`, `docs/map.md`) | catch up (T3, T7) |
| tests | `validate.test.mjs`, `context.test.mjs`, `ledger.test.mjs`, `verify.test.mjs`, `commit.test.mjs`, `check.test.mjs`, `eval/curate-roles/cases.test.mjs` |

Edges: T1 -> T2 -> T3 -> T5 -> T8 (all but T1 touch `curate-drafter.md` or `context.test.mjs`); T4 independent; T6 after T4 (and T5 for the prompt it mirrors); T7 after T2, T3, T4 (shares `curator.md` with T3).

---

### Task 1: `quote` passes through validate

**Files:**
- Modify: `bin/feature/curate/lib.mjs` (`validateBatch` ~line 164-200, schema comment line 160)
- Modify: `bin/feature/curate/validate.mjs:56-60` (the `claims-lesson.json` map only; `claimObj` stays unchanged: it also feeds `claims-fact.json`, and `repo-grep.mjs` spreads `...claim` into `claims-fact-grepped.json`)
- Test: `bin/feature/curate/validate.test.mjs`

**Blocked by:** none

**Interfaces:**
- Consumes: `one(s)` from `bin/infra/util.mjs` (already imported in `lib.mjs`).
- Produces:
  - Extractor candidate: `{line, section, claim, label, scope, keep, quote?: string}`.
  - `validateBatch(obj, unitsInfo, proj, has)` errors with `${log}: #${i + 1}: quote must be a string` (`bad()` in `lib.mjs:177` numbers candidates from 1) when `quote` is neither `undefined`, `null` nor a string. Each returned cand carries `quote` only when `one(quote)` is non-empty (value = `one(quote)`); otherwise the key is absent.
  - `claims-lesson.json` entry: `{id, line, section, claim, scope, log, quote?: string}`; `quote` key present only when the cand has it.
  - `claims-fact.json` entry: `{id, line, section, claim, scope, log}`; never carries `quote`, even when a fact cand has one (so `claims-fact-grepped.json` never does either).

- [ ] **Step 1: Write the failing tests** in `bin/feature/curate/validate.test.mjs` (use `validateSetup`, `rj`, `cand`, `val`; `A` has at least 8 lines).

```js
test('validate: lesson quote is written to claims-lesson.json verbatim, key absent when none or blank', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  const q1 = 'user 2026-11-01 "có hook log-close nữa"';          // unicode
  const q2 = 'user 2026-11-01 "say "hi" now"';                    // embedded double quote
  const L = (line, claim, o = {}) => c(A, { line, label: 'lesson', scope: 'global', claim, ...o });
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [L(2, 'l1', { quote: q1 }), L(3, 'l2', { quote: q2 }), L(4, 'l3'), L(5, 'l4', { quote: '  ' })], [B]: [] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  const ls = rj(d, 'claims-lesson.json');
  assert.deepEqual(ls.map(x => x.quote), [q1, q2, undefined, undefined]);
  assert.ok(!('quote' in ls[2]) && !('quote' in ls[3]), 'no quote key when none or blank');
});

test('validateBatch: quote must be a string; a newline collapses to one space; blank is dropped', () => {
  assert.match(val({ 'l1.md': [cand({ label: 'lesson', quote: 5 })] })[0], /quote must be a string/);
  const r = validateBatch({ 'l1.md': [cand({ label: 'lesson', quote: 'user 2026-11-01 "a\nb"' }), cand({ line: 4, label: 'lesson', quote: '' })] }, U, 'p', () => true);
  assert.deepEqual(r.errors, []);
  assert.equal(r.cands[0].quote, 'user 2026-11-01 "a b"');
  assert.ok(!('quote' in r.cands[1]));
});
```

```js
test('validate: quote reaches claims-lesson.json only; claims-fact.json entries never carry it', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  const q = 'user 2026-11-01 "fetch first"';
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { line: 2, label: 'lesson', scope: 'global', claim: 'l1', quote: q }), c(A, { line: 3, label: 'fact', scope: 'p', claim: 'f1', quote: q })], [B]: [] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.equal(rj(d, 'claims-lesson.json')[0].quote, q);
  const fs = rj(d, 'claims-fact.json');
  assert.equal(fs.length, 1);
  assert.ok(!('quote' in fs[0]), 'fact claims carry no quote');
});
```

- [ ] **Step 2: Run, expect FAIL**

Run: `node --test --test-reporter=dot bin/feature/curate/validate.test.mjs`
Expected: `Failed tests:` listing the three new tests; first on `deepEqual` (`quote` values all `undefined`), second on `quote must be a string` (no error produced), third on the lesson `quote` equality (`undefined`). The fact-path assertion guards the implementation: it fails if `quote` is added to the shared `claimObj`.

- [ ] **Step 3: Implement**

In `validateBatch`: add `if (c.quote != null && typeof c.quote !== 'string') bad('quote must be a string');` next to the other field checks; after `let out = { ...c, log: clog };` set `delete out.quote; const q = typeof c.quote === 'string' ? one(c.quote) : ''; if (q) out.quote = q;`. Update the schema comment at line 160 to `{line, section, claim, label, scope, keep, quote?}`. In `validate.mjs`, leave `claimObj` unchanged and write `claims-lesson.json` with `c.lesson.map(x => ({ ...claimObj(x), ...(x.quote ? { quote: x.quote } : {}) }))`; `claims-fact.json` keeps `facts.map(claimObj)`.

- [ ] **Step 4: Run, expect PASS**

Run: `node --test --test-reporter=dot bin/ adapters/ tools/`
Expected: all dots, exit 0 (existing `deepEqual` claim-shape tests at `validate.test.mjs:238` and `:212` stay green: they carry no quote).

- [ ] **Step 5: Commit**

```bash
git add bin/feature/curate/lib.mjs bin/feature/curate/validate.mjs bin/feature/curate/validate.test.mjs
git commit -m "curate validate: pass the optional user quote through to claims-lesson.json"
```

---

### Task 2: Extractor emits `quote`, drafter documents it

**Files:**
- Modify: `agent-skills/curate/agents/curate-extractor.md` (Output, lines 49-55: schema list and example)
- Modify: `agent-skills/curate/agents/curate-drafter.md:16` (`lessons=` line)
- Test: `bin/feature/context.test.mjs` (new test next to the test at line 232 `curate agents: extractor has no in-repo reason...`)

**Blocked by:** Task 1

**Interfaces:**
- Consumes: claim shape from Task 1 (`quote?: string` on a lesson claim).
- Produces: extractor candidate doc `{line, section, claim, label, scope, keep, quote?}`; drafter `lessons=` doc `[{"id":...,"claim":"<text>","scope":"<scope>","quote?":"user <YYYY-MM-DD> \"<text>\""}]`.

- [ ] **Step 1: Write the failing test** in `bin/feature/context.test.mjs`:

```js
test('curate agents: extractor emits an optional quote; drafter lessons= line documents it', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const ext = readFileSync(join(root, 'agent-skills/curate/agents/curate-extractor.md'), 'utf8');
  assert.match(ext, /\{line, section, claim, label, scope, keep, quote\?\}/, 'candidate schema lists quote?');
  assert.match(ext, /- `quote`[^\n]*user <YYYY-MM-DD> "<text>"/, 'a quote bullet names the shape');
  assert.match(ext, /"label": "lesson"[^\n]*"quote": "user /, 'the example carries one quote');
  const dr = readFileSync(join(root, 'agent-skills/curate/agents/curate-drafter.md'), 'utf8');
  const l = dr.split('\n').find(x => x.startsWith('- `lessons=`'));
  assert.match(l, /quote/, 'lessons= line documents quote');
});
```

- [ ] **Step 2: Run, expect FAIL**

Run: `node --test --test-reporter=dot bin/feature/context.test.mjs`
Expected: `Failed tests:` `curate agents: extractor emits an optional quote...` on the first `assert.match` (schema has no `quote?`).

- [ ] **Step 3: Implement**

Extractor Output: change the key list to `{line, section, claim, label, scope, keep, quote?}`; add one bullet before the JSON block: ``- `quote` (optional; lesson candidates from `Lessons:` or `Failures:` lines): the `user <YYYY-MM-DD> "<text>"` of the line's own `(user <date> "<text>", <scope>)` tag or the user quote it cites, copied verbatim; omit it when the line has none (`self` lessons).`` Add `"quote": "user 2026-10-30 \"fetch first\""` to the example lesson at line 53 (the `"label": "lesson"` row). Drafter line 16: append `"quote?":"user <YYYY-MM-DD> \"<text>\""` to the JSON shape inside the `lessons=` parenthesis; no other prose.

- [ ] **Step 4: Run, expect PASS**

Run: `node --test --test-reporter=dot bin/ adapters/ tools/` then `node bin/bank.mjs check`
Expected: all dots; `bank check` exit 0, no `warn: context total` line.

- [ ] **Step 5: Commit**

```bash
git add agent-skills/curate/agents/curate-extractor.md agent-skills/curate/agents/curate-drafter.md bin/feature/context.test.mjs
git commit -m "curate prompts: extractor emits quote, drafter lessons= line documents it"
```

---

### Task 3: Drafter evidence rule matches the protocol (F2)

**Files:**
- Modify: `agent-skills/curate/agents/curate-drafter.md:37` (Evidence bullet)
- Modify: `docs/spec/memory/curator.md:52` (Evidence check)
- Test: `bin/feature/context.test.mjs`

**Blocked by:** Task 2 (same files; the Evidence bullet reads the claim's `quote`)

**Interfaces:**
- Consumes: `quote?` on the claim (Task 1/2). `verify.mjs:227-243` unchanged: it already accepts `user <date> "<text>"`, `commit <sha>`, non-log `<path>:<line>`, and a log line citation only with its own `(source: ...)`.
- Produces: the drafter's Evidence rule (below) and the matching `curator.md` line.

- [ ] **Step 1: Write the failing test** in `bin/feature/context.test.mjs`:

```js
test('curate-drafter: evidence takes a user quote from the claim and an untagged Failures line; curator.md matches', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const dr = readFileSync(join(root, 'agent-skills/curate/agents/curate-drafter.md'), 'utf8');
  const ev = dr.split('\n').find(l => l.startsWith('   - Evidence:'));
  assert.ok(ev, 'Evidence bullet exists');
  assert.match(ev, /claim's `quote`/);
  assert.match(ev, /`Failures:` line that cites a file:line or a user quote/);
  assert.match(ev, /no `\(source:/);
  const cur = readFileSync(join(root, 'docs/spec/memory/curator.md'), 'utf8').split('\n').find(l => l.startsWith('- Evidence check:'));
  assert.match(cur, /claim's `quote`/);
  assert.match(cur, /`Failures:` line/);
});
```

- [ ] **Step 2: Run, expect FAIL**

Run: `node --test --test-reporter=dot bin/feature/context.test.mjs`
Expected: `Failed tests:` the new test, on `assert.match(ev, /claim's \`quote\`/)`.

- [ ] **Step 3: Implement.** Replace the Evidence bullet (line 37) with:

```
   - Evidence: the draft `quote` must be `user <YYYY-MM-DD> "<text>"`, `commit <sha>`, or `<path>:<line>`. Take the `user` form from the claim's `quote` field, else from the `(user <date> "<quote>", <scope>)` tag of its log line. A `Failures:` line that cites a file:line or a user quote is a recorded miss: quote that file:line or user quote itself, no `(source: …)` tag needed. A `<path>:<line>` outside a log is evidence as-is. A citation of a log line `work/<project>/log/<file>:<line>` counts only when that line carries its own `(source: …)`; never cite the claim's own `Lessons:` line. None of these -> draft `{"skip": "no-evidence", "reason": "<what evidence is missing>"}`, stage no file.
```

Replace `curator.md:52` with: ``- Evidence check: each draft `quote` is a user quote (the claim's `quote`, or the `(user <date> "<quote>", ...)` tag of its log line), `commit <sha>`, or `<path>:<line>` whose path is not a session log, including the file:line or user quote a `Failures:` line cites (no `(source: ...)` tag needed); a `work/<p>/log/<f>:<n>` quote counts only when that log line carries its own `(source: ...)`, a plain log-line citation never does (skip `no-evidence`, non-empty `reason`).``

- [ ] **Step 4: Run, expect PASS**

Run: `node --test --test-reporter=dot bin/ adapters/ tools/` then `node bin/bank.mjs check`
Expected: all dots; `bank check` exit 0.

- [ ] **Step 5: Commit**

```bash
git add agent-skills/curate/agents/curate-drafter.md docs/spec/memory/curator.md bin/feature/context.test.mjs
git commit -m "curate drafter: accept user quote and untagged Failures evidence per protocol"
```

---

### Task 4: `covered` is a drafter skip value (F3 code)

**Files:**
- Modify: `bin/entity/ledger.mjs:10-12` (comment + `DRAFT_SKIPS`)
- Test: `bin/entity/ledger.test.mjs`, `bin/feature/curate/verify.test.mjs`, `bin/feature/curate/commit.test.mjs`, `bin/feature/check.test.mjs`

**Blocked by:** none

**Interfaces:**
- Consumes: nothing new.
- Produces: `DRAFT_SKIPS = ['no-evidence', 'not-rule', 'user-ordered', 'covered']` (exported, `bin/entity/ledger.mjs`). Consumers that read it and need no code change: `validateDecision` (`ledger.mjs:34`), `verify.mjs:214`, `eval/curate-roles/cases.mjs:399`. Consumers that print the value generically: `apply.mjs:40`, `commit.mjs:57`, `sliceFor` (`ledger.mjs:172`). No consumer branches on a specific skip value (checked: `grep -n "skip" bin/feature/curate/{apply,commit}.mjs`).

Line-by-line test changes (each new/changed assertion fails before the enum change):
- `bin/entity/ledger.test.mjs` (import `DRAFT_SKIPS` from `./ledger.mjs` if not imported): new test
  ```js
  test('DRAFT_SKIPS has covered: rule and skill skips accept it, note skips reject it, old no-evidence stays valid', () => {
    assert.ok(DRAFT_SKIPS.includes('covered'));
    assert.deepEqual(validateDecision(ruleSkip({ skip: 'covered', reason: 'covered by rules/p/x.md' })), []);
    assert.deepEqual(validateDecision(ruleSkip({ layer: 'skill', target: 'skills/p/s/SKILL.md', skip: 'covered' })), []);
    assert.ok(problem(noteSkip({ skip: 'covered' }), /covered/));
    assert.deepEqual(validateDecision(ruleSkip({ skip: 'no-evidence' })), []);
  });
  ```
- `bin/feature/curate/verify.test.mjs:477`: change the loop list to `['no-evidence', 'not-rule', 'user-ordered', 'covered']` (the loop asserts `skip <value> needs reason` then status 0; `covered` fails before with `bad skip reason`).
- `bin/feature/curate/verify.test.mjs:762` and `:764` stay unmodified (line 762 is the only verify test where a skill-layer `no-evidence` skip passes; the Global Constraint keeps it green). Add ONE new line after `:762`, before `:763`:
  ```js
  wDrafts(d, [skillSkipDraft('skills/global/implementer-brief-x/SKILL.md', 'covered', 'covered by implementer-brief')]);
  assert.equal(verify(b, id).status, 0);
  ```
  (a skill-layer `covered` skip; fails before with `bad skip reason 'covered'`, status 1). Line `:764` then still expects the `not under rules/ or skills/` error for the `agent-skills/` target.
- `bin/feature/curate/commit.test.mjs`: new test after the one at line 369, copied from it with `skip: 'covered', reason: 'covered by rules/p/other.md'`; asserts `verify` status 0 (fails before: `bad skip reason 'covered'`), `commitC` status 0, and the ledger row has `skip === 'covered'` and `kind === 'skip'`.
- `bin/feature/check.test.mjs`: new test after line 358's test: `put(bank, 'curate/decisions.jsonl', ledLine({ kind: 'skip', skip: 'covered', summary: '', reason: 'covered by rules/p/y.md', claims: [] }) + '\n')`; `run(bank, tmp(), 'check')` status 0 and stdout has no `curate/decisions.jsonl` (fails before: ledger line reported invalid).

**Steps:**

- [ ] **Step 1: Write the failing tests** exactly as listed above.

- [ ] **Step 2: Run, expect FAIL**

Run: `node --test --test-reporter=dot bin/ adapters/ tools/`
Expected: `Failed tests:` the new ledger test (`DRAFT_SKIPS.includes('covered')`), the verify skip loop test (`bad skip reason 'covered'` / status 1), the verify skill-layer `covered` skip line (same error), the new commit test, the new check test.

- [ ] **Step 3: Implement** `DRAFT_SKIPS = ['no-evidence', 'not-rule', 'user-ordered', 'covered']` in `bin/entity/ledger.mjs:12`.

- [ ] **Step 4: Run, expect PASS**

Run: `node --test --test-reporter=dot bin/ adapters/ tools/`
Expected: all dots, exit 0. Untouched `no-evidence` tests (Global Constraints list) stay green.

- [ ] **Step 5: Commit**

```bash
git add bin/entity/ledger.mjs bin/entity/ledger.test.mjs bin/feature/curate/verify.test.mjs bin/feature/curate/commit.test.mjs bin/feature/check.test.mjs
git commit -m "ledger: add covered to DRAFT_SKIPS; old no-evidence lines stay valid"
```

---

### Task 5: Drafter files "already covered" as `covered` (F3 prompt)

**Files:**
- Modify: `agent-skills/curate/agents/curate-drafter.md` (Destination line 34, Which skill line 35, Worth line 38, Output JSON example ~line 59)
- Test: `bin/feature/context.test.mjs`

**Blocked by:** Task 3 (same files), Task 4 (enum exists)

**Interfaces:**
- Consumes: `DRAFT_SKIPS` value `covered` (Task 4).
- Produces: drafter output entry `{"target": "<path>", "claims": [...], "skip": "covered", "reason": "covered by <path>", "decline_hint": "<covering path>"}`. `target` for a skill-moment lesson stays the learned-skill path the lesson would have taken (unchanged rule).

- [ ] **Step 1: Write the failing test** in `bin/feature/context.test.mjs`:

```js
test('curate-drafter: an already-covered lesson skips as covered, never no-evidence', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const dr = readFileSync(join(root, 'agent-skills/curate/agents/curate-drafter.md'), 'utf8');
  const bullet = n => dr.split('\n').find(l => l.startsWith(`   - ${n}:`));
  assert.match(bullet('Worth'), /"skip": "covered"/);
  assert.match(bullet('Worth'), /a path you did not read is not a cover/, 'drafter reads the covering path before citing it');
  assert.match(bullet('Which skill'), /"skip": "covered"/);
  assert.doesNotMatch(dr, /"skip": "no-evidence", "reason": "covered/);
  assert.doesNotMatch(bullet('Worth'), /no-evidence/);
  assert.match(dr, /\{"target": "rules\/<scope>\/<slug>\.md", "claims": \[[^\]]*\], "skip": "covered", "reason": "covered by <path>"/, 'Output example has a covered entry');
});
```

- [ ] **Step 2: Run, expect FAIL**

Run: `node --test --test-reporter=dot bin/feature/context.test.mjs`
Expected: `Failed tests:` the new test on `assert.match(bullet('Worth'), /"skip": "covered"/)`. Check the new-phrase guard is not already satisfied: `node -e "console.log(/a path you did not read is not a cover/.test(require('fs').readFileSync('agent-skills/curate/agents/curate-drafter.md','utf8')))"` prints `false` before the change (the current bullet's "already covers -> skip citing the covering" does not match it).

- [ ] **Step 3: Implement** in `curate-drafter.md`, line by line:
  - Line 34 (Destination): end `else skip.` becomes `else skip (`covered` per Worth, else `not-rule`).`
  - Line 35 (Which skill): in the framework/system-owner clause replace `{"skip": "no-evidence", "reason": "covered by <skill>"}` with `{"skip": "covered", "reason": "covered by <skill>"}`.
  - Line 38 (Worth): replace `skip citing the covering path (`skip: "no-evidence"`, reason `covered by <path>`; ...` with `skip citing the covering path (`"skip": "covered"`, reason `covered by <path>`; read that rule or skill file first: a path you did not read is not a cover; ...`; keep the rest of the bullet.
  - Output JSON example (after the skill-draft row, before the `no-evidence` row): add `{"target": "rules/<scope>/<slug>.md", "claims": ["<log>:<line>:<k>"], "skip": "covered", "reason": "covered by <path>", "decline_hint": "<covering path>"},`; keep the existing `no-evidence` row (its reason is `<what evidence is missing>`).

- [ ] **Step 4: Run, expect PASS**

Run: `node --test --test-reporter=dot bin/ adapters/ tools/` then `node bin/bank.mjs check`
Expected: all dots (the old assertion at `context.test.mjs:239`, Membership has no `no-evidence`, stays green); `bank check` exit 0.

- [ ] **Step 5: Commit**

```bash
git add agent-skills/curate/agents/curate-drafter.md bin/feature/context.test.mjs
git commit -m "curate drafter: file already-covered lessons under skip covered, cite a path it read"
```

---

### Task 6: Eval case `d-dup` expects `covered`

**Files:**
- Modify: `eval/curate-roles/cases.mjs:198,206,213` (case `d-dup`)
- Test: `eval/curate-roles/cases.test.mjs:129,190`

**Blocked by:** Task 4, Task 5

**Interfaces:**
- Consumes: `DRAFT_SKIPS` with `covered` (Task 4); drafter contract from Task 5.
- Produces: `d-dup.check` fails a draft whose `skip !== 'covered'` with message `skip '<x>', want covered`; `d-dup.good` returns `skip: 'covered'`.

Line-by-line:
- `cases.test.mjs:129`: replace `/want no-evidence/` with `/want covered/`; add after it `assert.match(own({ ...good, drafts: [{ ...good.drafts[0], skip: 'no-evidence' }] }).join('|'), /want covered/);` (fails before: check wants `no-evidence`, message differs).
- `cases.test.mjs:190`: change `skip: 'no-evidence'` to `skip: 'covered'` (case `d-skill-sys`; its check only needs a skip value).

- [ ] **Step 1: Edit the tests** as above.
- [ ] **Step 2: Run, expect FAIL**

Run: `node --test --test-reporter=dot eval/curate-roles/`
Expected: `Failed tests:` `d-dup check: skip needs covering path and no staged body`, on `want covered` match.

- [ ] **Step 3: Implement** in `cases.mjs`: line 198 desc `skip no-evidence` -> `skip covered`; line 206 `d.skip !== 'covered'` and message `want covered`; line 213 `skip: 'covered'`.

- [ ] **Step 4: Run, expect PASS**

Run: `node --test --test-reporter=dot eval/curate-roles/` and `node --test --test-reporter=dot bin/ adapters/ tools/`
Expected: all dots, exit 0.

- [ ] **Step 5: Commit**

```bash
git add eval/curate-roles/cases.mjs eval/curate-roles/cases.test.mjs
git commit -m "eval curate-roles: d-dup expects skip covered"
```

---

### Task 7: Curate docs match the new contract (docs only; topic: quote field and `covered`)

**Files:** (docs-only, no cap)
- Modify: `agent-skills/curate/references/report-format.md:14`
- Modify: `agent-skills/curate/references/terms.md:11`
- Modify: `docs/spec/memory/curator.md:52, 57, 67`
- Modify: `docs/map.md:40`

**Blocked by:** Task 2, Task 3, Task 4

**Interfaces:**
- Consumes: `covered` (Task 4), `quote?` (Task 1), Evidence line already edited in Task 3.
- Produces: no code names.

No test; verification is grep plus `bank check`. Do not edit `docs/proposals/*` (history) or `docs/overview/*` (generated, Vietnamese overview; `/overview` regenerates).

Line-by-line:
- `report-format.md:14`: skip values list becomes `` `no-evidence` (evidence missing), `covered` (a rule, protocol heading or skill already holds it; reason names the path), `not-rule` (...unchanged...), `user-ordered` ``.
- `terms.md:11`: `drafter `skip`: `no-evidence|not-rule|user-ordered`` becomes `` `no-evidence|not-rule|user-ordered|covered` ``.
- `curator.md:52`: append one sentence after the Evidence check text: ``A lesson a rule, protocol heading or skill already holds skips `covered`, `reason` `covered by <path>` (a path the drafter read).``
- `curator.md:57` (Skill ownership): replace ``skips `no-evidence` with reason `covered by <skill>` `` with ``skips `covered` with reason `covered by <skill>` ``.
- `curator.md:67` (validate schema): `{line, section, claim, label, scope, keep}` becomes `{line, section, claim, label, scope, keep, quote?}` and add `; `quote` (optional, string) passes through to `claims-lesson.json``.
- `docs/map.md:40`: after `` `keep` boolean `` add `` , optional `quote` string passed to claims``.

- [ ] **Step 1: Apply the edits above.**
- [ ] **Step 2: Verify**

Run: `/usr/bin/grep -rn "no-evidence" agent-skills docs/spec docs/map.md`
Expected: remaining hits are only the evidence-missing meaning (drafter Evidence bullet and Output row, `curator.md:52`, `report-format.md:14`, `terms.md:11`); none says `covered` under `no-evidence`.

Run: `node bin/bank.mjs check`
Expected: exit 0, no `warn: context total` line.

- [ ] **Step 3: Commit**

```bash
git add agent-skills/curate/references/report-format.md agent-skills/curate/references/terms.md docs/spec/memory/curator.md docs/map.md
git commit -m "docs: curate quote field and covered skip value"
```

---

### Task 8: Condition 1 reads "recurs by its nature" (F4)

**Files:**
- Modify: `agent-skills/curate/agents/curate-drafter.md` (Destination bullet line 34, Membership bullet line 36)
- Test: `bin/feature/context.test.mjs`

**Blocked by:** Task 5

**Interfaces:**
- Consumes: current wording: only the Which skill bullet (line 35) says `a moment that recurs by the nature of the situation (one witness suffices)`; Destination restates condition 1 as `recurring self-hidden trigger`; Membership has no recurrence wording.
- Produces: the same sentence in Destination and Membership.

- [ ] **Step 1: Write the failing test** in `bin/feature/context.test.mjs`:

```js
test('curate-drafter: a situation that recurs by its nature meets rule condition 1 with one witness (Destination and Membership)', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const dr = readFileSync(join(root, 'agent-skills/curate/agents/curate-drafter.md'), 'utf8');
  for (const n of ['Destination', 'Membership']) {
    const b = dr.split('\n').find(l => l.startsWith(`   - ${n}:`));
    assert.match(b, /recurs by (its|the) nature[^.]*one witness/, `${n} bullet carries the recurrence reading`);
  }
});
```

- [ ] **Step 2: Run, expect FAIL**

Run: `node --test --test-reporter=dot bin/feature/context.test.mjs`
Expected: `Failed tests:` the new test, message `Destination bullet carries the recurrence reading`.

- [ ] **Step 3: Implement.** Destination: append `A situation that recurs by its nature (a shell or macOS gotcha, a hand-kept header that goes stale, a moment that returns every cycle) meets condition 1 with one witness.` Membership: append `One episode of a situation that recurs by its nature is not `not-rule` on that ground (one witness suffices).`

- [ ] **Step 4: Run, expect PASS**

Run: `node --test --test-reporter=dot bin/ adapters/ tools/` then `node bin/bank.mjs check`
Expected: all dots; `bank check` exit 0.

- [ ] **Step 5: Commit**

```bash
git add agent-skills/curate/agents/curate-drafter.md bin/feature/context.test.mjs
git commit -m "curate drafter: recurring-by-nature situation meets condition 1 with one witness"
```

---

## Final verification (user-run / orchestrator step, not an implementer task)

Live smoke before merge (live-smoke rule). Run on the 2026-11-01 and 2026-11-02 logs of `luna-bank-framework`.

1. In the worktree: `node --test --test-reporter=dot bin/ adapters/ tools/`, `node --test --test-reporter=dot eval/curate-roles/`, `node bin/bank.mjs check`. Expected: all pass.
2. Run `/curate` on those logs with the worktree's agent prompts. The symlinked `~/.claude/agents/curate-*.md` point at the main checkout and are not live until merge, so the smoke must spawn the extractor and drafter with the worktree's `agent-skills/curate/agents/` bodies. The logs carry `curated:` stamps from the earlier runs: use a scratch `$MEMORY_BANK` copy with those lines removed, or the user's chosen method.
3. Check `claims-lesson.json`: lessons from user-quoted `Lessons:` lines carry `quote` (`jq '[.[]|select(.quote)]|length'` is non-zero; `self` lessons have none).
4. Compare `drafts.json` against the 19 groups in the report's "Wrongly rejected groups" table (18 distinct lessons; the two `sed -i` rows are one lesson). Expect all 19 drafted; the 5 groups marked (b) may stay skipped (borderline, the redraft item puts each to the user). Judge against the audit tables, not the drafter's reasons.
5. Check no covered lesson is filed `no-evidence`, every `covered` reason names an existing path, and no cover path is hallucinated (`discussion-mode.md` and `rules/global/present-backlog-classified.md` must not appear as covers).
6. If a `Failures:` line with cmd+output only is still skipped `no-evidence`, record Ruling-candidate R1 (Review Focus) before merge.

Task 1: done c9d5e57
Task 4: done 835234c
Task 2: done 242fd5b
Task 3: done cec105a
Task 5: done ca19275
Task 6: done 2a1909e
Task 7: done ff9bb20
Task 8: done 5191693
Extra: eval cases d-quote d-recur done 388d766, count fix 2a5c120
