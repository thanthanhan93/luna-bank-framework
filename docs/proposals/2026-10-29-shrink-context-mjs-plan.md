# Shrink context.mjs (move check-only limits to check.mjs) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `bin/context.mjs` exports only symbols shared with the CLI/hooks (`bin/cmd/context.mjs`, tests); the two check-only symbols (`RULES_MAX`, `checkProtocolRefs`) move to `bin/check.mjs`.

**Architecture:** Pure refactor, no behaviour change. Importer audit (2026-10-29, by import line): only `RULES_MAX` and `checkProtocolRefs` have no consumer except `check.mjs` (plus `check.test.mjs` for `checkProtocolRefs`). `INDEX_MAX`, `OUT_WARN`, `OC_MAX`, `rulesOf`, `PROTOCOL`, `protocol`, `glossary` are used inside `context.mjs`'s own builders AND imported by `check.mjs`, so they stay exported from `context.mjs` (one definition, one owner). `ITEM_WARN`, `BACKLOG_MAX`, `CURATE_AT` have no external importer → unexport. The check→context dependency stays (check enforces caps by building the same outputs); only check-only code moves.

**Tech Stack:** Node.js ≥22.5 ESM `.mjs`, `node:test`, no npm deps.

**Spec:** `/Users/than.an/bank/work/luna-bank-framework/backlog/shrink-context-mjs-move-check-only-limits-to-check-mjs.md`

## Global Constraints

- Context output cap contract unchanged: `OUT_MAX` 10000 (paths.mjs), `OUT_WARN` 9000, `OC_MAX` 28000, `INDEX_MAX` 120 — same values, same behaviour, same enforcement.
- `bin/context.test.mjs` untouched (it imports only `OC_MAX`, which stays). `bin/check.test.mjs` changes only the `checkProtocolRefs` import path. No new tests, no edited assertions: the existing suites are the safety net, so there is no red-green cycle; every task verifies green.
- One definition per constant (no copies): a limit both context and check need stays defined once in `context.mjs` and is imported by `check.mjs`.
- `context` always exits 0 (untouched by this plan).
- Full suite green: `node --test --test-reporter=dot bin/ adapters/ tools/` (dots on pass, exit 0).
- Never commit on `main`; work happens in the worktree branch `shrink-context-mjs-1029`.

## Review Focus

1. `checkProtocolRefs` default `refDir` must still resolve `protocol/` from `check.mjs`'s own location (same `../protocol/` URL works only because both files sit in `bin/`) — pinned by Task 1 Step 4 (`check` runs `checkData` with the default).
2. `context.mjs`'s private `BANK_REF` is still needed by `resolve()` (protocol path printing) — do not delete it when moving the function; pinned by Task 1 Step 4 (`context protocol` tests).
3. Dead imports left behind (`readdirSync` in `context.mjs`, `RULES_MAX` in `check.mjs`'s import line) would pass tests silently — pinned by Task 1 Step 5 and Task 2 Step 3 greps.
4. A doc line still pairing `RULES_MAX` with `bin/context.mjs` (`eval/README.md:16`) would send a future session to edit the wrong file — pinned by Task 3 Step 2 grep.
5. `check.mjs` must not start importing `backlog.mjs`/`logs.mjs`/`recent.mjs` transitively beyond what it already gets via `context.mjs` — the moved code uses only `node:fs`, `node:path`, `node:url`; pinned by Task 1 Step 4 full suite (curate/setup tests import `checkData`).

---

### Task 1: Move `checkProtocolRefs` into `check.mjs`

**Files:**
- Modify: `bin/context.mjs` (delete `checkProtocolRefs`, lines 22-31; drop `readdirSync` import)
- Modify: `bin/check.mjs` (add the function + its imports; shrink the context import line)
- Test: `bin/check.test.mjs:7-8` (merge the `checkProtocolRefs` import into the existing `check.mjs` import)

**Interfaces:**
- Consumes: `checkProtocolRefs(rawProto, refDir = BANK_REF)` — same signature, same return (`string[]` of bad-lines), moved verbatim.
- Produces: `export const checkProtocolRefs` in `bin/check.mjs`; `bin/context.mjs` no longer exports it. `check.test.mjs` imports it from `./check.mjs`.

- [ ] **Step 1: Move the function to `check.mjs`**

In `bin/check.mjs`: extend the `node:fs` import to `import { existsSync, readdirSync } from 'node:fs';`, add `import { fileURLToPath } from 'node:url';` after the `node:child_process` import, and place above `lintLog`:

```js
const BANK_REF = fileURLToPath(new URL('../protocol/', import.meta.url)).replace(/\/$/, '');
export const checkProtocolRefs = (rawProto, refDir = BANK_REF) => { /* body moved verbatim from bin/context.mjs:22-31 */ };
```

`BANK_REF` here is private to `check.mjs` (same expression as `context.mjs`'s private one; identical value because both files are in `bin/`). Do NOT delete `context.mjs`'s private `BANK_REF` — `resolve()` (line 32) still uses it.

- [ ] **Step 2: Shrink both import lines**

`bin/check.mjs:8` becomes:
`import { protocol, protocolOutput, glossary, glossaryOutput, PROTOCOL, rulesOf, rulesOutput, indexOutput, RULES_MAX, INDEX_MAX, OUT_WARN, OC_MAX } from './context.mjs';`
(`RULES_MAX` stays until Task 2.)

In `bin/context.mjs`: delete `checkProtocolRefs` (lines 22-31) and change line 2 to `import { existsSync } from 'node:fs';` (`readdirSync` was used only by the moved function; `existsSync` stays for `rulesOutput`).

- [ ] **Step 3: Flip the test import**

`bin/check.test.mjs:7-8`: merge into `import { lintLog, checkProtocolRefs } from './check.mjs';` and delete the `from './context.mjs'` line. No other test line changes.

- [ ] **Step 4: Run the tests**

Run: `node --test --test-reporter=dot bin/check.test.mjs bin/context.test.mjs`
Expected: all pass (dots, exit 0). The `check: protocol refs named both ways` test and every `run(..., 'check')` call inside `context.test.mjs` exercise the moved function, including its default `refDir`.

- [ ] **Step 5: Verify no straggler importer**

Run: `grep -rn "checkProtocolRefs" bin/ | grep -v check.mjs`
Expected: only `bin/check.test.mjs` (importing from `./check.mjs`). Then run the full suite: `node --test --test-reporter=dot bin/ adapters/ tools/` → dots, exit 0.

- [ ] **Step 6: Commit**

```bash
git add bin/context.mjs bin/check.mjs bin/check.test.mjs
git commit -m "refactor: move checkProtocolRefs from context.mjs to check.mjs"
```

**Blocked by:** nothing (first task).

---

### Task 2: Move `RULES_MAX` to `check.mjs`; unexport internal budgets

**Files:**
- Modify: `bin/context.mjs:10-11` (drop `RULES_MAX` from the export line; unexport `ITEM_WARN`, `BACKLOG_MAX`, `CURATE_AT`)
- Modify: `bin/check.mjs` (define `RULES_MAX` locally; drop it from the context import line)

**Interfaces:**
- Consumes: Task 1's `check.mjs` import line.
- Produces: `const RULES_MAX = 100` local to `bin/check.mjs`. `bin/context.mjs` exports exactly: `INDEX_MAX`, `OUT_WARN`, `OC_MAX`, `rulesOf`, `PROTOCOL`, `protocol`, `glossary`, `glossaryOutput`, `protocolOutput`, `rulesOutput`, `indexOutput`. `ITEM_WARN`, `BACKLOG_MAX`, `CURATE_AT` become module-private in `context.mjs`.

- [ ] **Step 1: Split the constant line in `context.mjs`**

Replace `bin/context.mjs:11` with:

```js
export const INDEX_MAX = 120, OUT_WARN = 9000, OC_MAX = 28000;
const ITEM_WARN = 20, BACKLOG_MAX = 30, CURATE_AT = 5; // internal to rulesOutput
```

Update the line-10 comment to: `// Context budgets: one owner (check and bank import these). OUT_MAX (hard cap) lives in paths.mjs; RULES_MAX (check-only) lives in bin/check.mjs.`

- [ ] **Step 2: Define `RULES_MAX` in `check.mjs` and shrink the import**

In `bin/check.mjs`, after the import block, add: `const RULES_MAX = 100; // check-only rules-line budget (D16)`. The context import line becomes:
`import { protocol, protocolOutput, glossary, glossaryOutput, PROTOCOL, rulesOf, rulesOutput, indexOutput, INDEX_MAX, OUT_WARN, OC_MAX } from './context.mjs';`

- [ ] **Step 3: Verify no external importer of the unexported names**

Run: `grep -rnE "ITEM_WARN|BACKLOG_MAX|CURATE_AT" --include='*.mjs' bin/ adapters/ tools/ | grep -v "bin/context.mjs"`
Expected: no matches (docs/reports seeds are prose, not code). Run: `grep -n "RULES_MAX" bin/*.mjs`
Expected: only `bin/check.mjs`.

- [ ] **Step 4: Run the tests**

Run: `node --test --test-reporter=dot bin/ adapters/ tools/`
Expected: all pass, exit 0. The `check: rules over 100 lines warns` and `101/100 lines` tests pin `RULES_MAX = 100`; the D18 budget tests pin `OUT_WARN`/`OC_MAX` behaviour unchanged.

- [ ] **Step 5: Live smoke on the real bank**

Run: `node bin/bank.mjs check`
Expected: same output shape as before the refactor (info lines, exit 0 or 1 as the real bank dictates); no import/syntax errors.

- [ ] **Step 6: Commit**

```bash
git add bin/context.mjs bin/check.mjs
git commit -m "refactor: move RULES_MAX to check.mjs; unexport internal context budgets"
```

**Blocked by:** Task 1 (same import line and file regions).

---

### Task 3: Update docs to the new ownership

**Files:**
- Modify: `docs/map.md:85` (context.mjs inventory), `docs/map.md:91` (check.mjs inventory)
- Modify: `eval/README.md:16`, `docs/spec/memory/eval.md:31`, `docs/spec/memory/README.md:58`, `docs/spec/memory/adapters.md:7` (lines naming `RULES_MAX`'s or "budgets'" home)

**Interfaces:**
- Consumes: final state of Tasks 1-2 (symbol ownership).
- Produces: no code; docs only.

- [ ] **Step 1: Rewrite the two map.md module lines**

`docs/map.md:85` → `- bin/context.mjs`: SessionStart output: `rulesOutput()`, `indexOutput()`, `rulesOf()`, `protocol()`, `protocolOutput()`, `glossary()`, `glossaryOutput()`; budget constants `INDEX_MAX`, `OUT_WARN`, `OC_MAX` exported (check imports them; `OUT_MAX` is in `bin/paths.mjs`); `ITEM_WARN`, `BACKLOG_MAX`, `CURATE_AT` internal to `rulesOutput()`.
`docs/map.md:91` → `- bin/check.mjs`: bank validation: `check()`, `checkData()`, `lintLog()`, `checkProtocolRefs()` (exempts `glossary.md`, which is printed, from the "not named" rule); `RULES_MAX` defined here.

- [ ] **Step 2: Fix the four spec/eval doc lines that name the old home**

`eval/README.md:16`: "set it in `RULES_MAX` in `bin/check.mjs`" (was `bin/context.mjs`).
`docs/spec/memory/eval.md:31`: "The result goes to `RULES_MAX` in `bin/check.mjs`; the other budget constants in `bin/context.mjs`."
`docs/spec/memory/README.md:58` and `docs/spec/memory/adapters.md:7`: "budgets are constants in `bin/context.mjs`" → "…in `bin/context.mjs` and `bin/check.mjs`" (keep the "no config file" clause where present).

- [ ] **Step 3: Verify no stale pairing remains**

Run: `grep -rn "RULES_MAX" docs/ eval/ | grep -v check.mjs`
Expected: only lines that talk about the check command generically (e.g. `docs/map.md:100`, historical proposals under `docs/proposals/` are dated records — leave those).

- [ ] **Step 4: Run the tests**

Run: `node --test --test-reporter=dot bin/ adapters/ tools/`
Expected: all pass, exit 0 (`context.test.mjs` has a doc-content test on protocol/glossary; it must stay green).

- [ ] **Step 5: Commit**

```bash
git add docs/map.md eval/README.md docs/spec/memory/eval.md docs/spec/memory/README.md docs/spec/memory/adapters.md
git commit -m "docs: RULES_MAX and checkProtocolRefs now live in check.mjs"
```

**Blocked by:** Task 2 (docs state final ownership).
