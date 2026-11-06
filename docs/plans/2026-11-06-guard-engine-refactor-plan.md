# Guard Engine Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor the guard engine per the 2026-11-06 proposal: an Effect Descriptor Table, `ctx.state` injection into checks, automatic inject queuing (relay absorbed into inject), multi-effect dispatch cherry-picked from PR 271, and the dropped-effect cleanup (`fix` dropped, `SILENT_EFFECTS` removed).

**Architecture:** One new entity module (`bin/entity/guard-effects.mjs`) becomes the single owner of effect delivery data (moment × CLI paths, reply envelope, disabled list). The dispatcher (`bin/feature/guard-dispatch.mjs`) loses its silent-effect machinery and dynamic effect loader; queued inject takes over relay's role via a new feature module. `guard-check.mjs` passes `ctx.state` as the second argument of `check.mjs(event, ctx)` and stages ephemeral state dirs for fixtures.

**Tech Stack:** Node.js ≥22.5 ESM, no npm deps, `node --test`.

**Spec:** `docs/proposals/2026-11-06-guard-boundary-and-effect-model.md` — this plan implements Section 5 (lines 89-106) and Section 4.2 (lines 82-88) only. Sections 2-3 are context: kept effects are `block` and `inject` only.

## Global Constraints

- Worktree: `/Users/than.an/workspace/luna-bank-framework/.worktrees/feat-refactor-guard-engine-boundary-1106`, branch `feat-refactor-guard-engine-boundary-1106` (already at origin/main `3518046`).
- Tasks are sequential (same files recur); do not parallelize unless files are disjoint.
- One behaviour + its test per implementer call; ≤2 non-test files per call (deletions of dead files ride with the task that orphans them).
- Kept effects: `block`, `inject` only, enforced by `DISABLED_EFFECTS` in the descriptor (lint error + dispatcher run-time error). The name list `EFFECTS` in `guard.mjs` keeps the disabled names as known-but-disabled until the spec item trims the schema; no engine path runs them after Task 7.
- Out of scope (separate backlog items): pull-main guard migration (`feat-migrate-pull-main-bank-guard`), `protocol/guard.md` split and guards.md spec edits (`feat-split-protocol-guard-doc`), tool-cap bank guard authoring.
- PR #271 dependency: this plan re-applies only the engine commits listed in "Cherry-pick decisions" below; nothing else from that branch may be assumed present.
- Error contract (proposal 4.2): every fail-open `catch` in the guard engine logs one diagnostic line to stderr; silent `catch { return { fire: false } }` is forbidden. `guard run` keeps exit 0 and clean stdout (reply JSON only).
- Hot path: `bank guard run` imports nothing cold statically (dynamic `import()` for check, reply, limits, queue).
- Test command: `node --test --test-reporter=dot bin/ adapters/ tools/`; scope to the touched file while iterating.
- The live bank guard `pull-main` declares `effect: fix`, `event: after-tool`; from Task 7 the dispatcher targets it, records a `disabled-effect` error and logs one stderr line, failing open — never crashing, never blocking. Its re-implementation is the separate migrate item.

## Cherry-pick decisions (proposal line 104: pick from PR 271, then close it unmerged)

Source branch: `origin/tool-call-cap-guard-1105`. Literal `git cherry-pick` is used only where the diff touches files this refactor does not rewrite; the multi-effect engine semantics are re-applied by hand because their hunks sit in code this plan deletes.

| Commit | Decision | Reason |
|---|---|---|
| `b6201c6` guard-write fixture env + multi-effect docs | **Pick, code hunks only** (Task 1) | `guard-write.mjs` is untouched by the refactor; applies cleanly. Skip its `docs/spec/memory/guards.md` hunk: spec edits belong to the protocol-split item, and this refactor changes the effect tables again. |
| `f4768f1` multi-effect engine + fixture env | **Pick semantics, re-applied** (Tasks 7, 10) | Its `guard-dispatch.mjs` hunks patch the `targeted` filter and `step()` inside the flow this plan rewrites (`SILENT_EFFECTS`, continue cap, fix overlaps all deleted); its `guard-check.mjs` hunks (effect in `normalise`, `env` param) are re-applied in spirit. |
| `73c86db` fixture fire must name a declared effect | **Pick semantics** (Task 10) | One rule in `runFixtures`; its `import { list } from guard-lint` is replaced by a local helper (the branch exported `list` from guard-lint; this plan does not). |
| `713a4fa` fixture effect rule for single-effect guards | **Pick semantics** (Task 10) | Same rule unified; lands with Task 10. |
| `cd48a9c` fix dry-run for multi-effect | **Skip** | `fix` is dropped; the fix dry-run verify gate is deleted (Task 12). |
| `ed5431c`, `61a3dd8`, `65ea0a1`, `b4bfd2a` tool-cap domain + declaration | **Skip** | Tool-cap lands as a bank guard via the separate migrate item (proposal §7.4); engine mechanism only here. Note: `65ea0a1` also fixes guard-view/guard-edit for list effects — those two fixes are re-implemented natively in Task 8, not picked. |
| `731b1e3` opencode child-session event fields | **Skip** | Unrelated to the guard engine. |
| `7cfc1f1` module catalog regen | **Skip** | Regenerate once at the end of this branch (Task 13). |

## Review Focus

Failure modes the spec implies but no task's happy path exercises; each is pinned by the named test:

1. **Dropped-effect guard at run time:** the live `pull-main` guard (`effect: fix`, `event: after-tool`) must be targeted by the dispatcher and produce a `disabled-effect` error record plus one stderr line, failing open — never crash `guard run`, never deny the tool call. Test: `dispatch: a disabled-effect guard is targeted, records disabled-effect and fails open` (Task 7).
2. **Queued inject delivery, per-CLI truth:** on claude and pi (which route `prompt-submit`), an inject at a moment with no direct channel (e.g. `turn-end`) must be queued and delivered at the next `prompt-submit` exactly once, then removed from the queue. On opencode (which routes no prompt channel at all — `adapters/opencode/bank.js:74`), an inject can never drain: lint keeps it a bad error and the dispatcher records `no-channel` instead of queueing into a dead queue. Tests: queue drain consumes once (Task 2), `dispatch: an inject with no direct channel queues for the next prompt-submit` and `dispatch: an inject on a CLI with no prompt channel records no-channel` (Task 5).
3. **State dir unavailable:** when the per-guard state dir cannot be created (read-only disk), the check still runs with `ctx.state.dir === ''`, one stderr line is logged, the dispatcher fails open. Test: `decide: a missing state dir runs the check with an empty dir` (Task 9).
4. **Undeclared effect choice:** a multi-effect guard whose check returns an effect outside its declaration records a `check` error and applies nothing. Test: `dispatch: a chosen effect outside the declaration is a check error` (Task 7).
5. **Hot-path silence with diagnostics:** `guard run` stays exit 0 with reply JSON only on stdout; diagnostics go to stderr. Test: `dispatch: a failing guard logs one stderr diagnostic and still exits clean` (Task 11).

---

### Task 1: Fixture `env` in guard-write (pick `b6201c6` code hunks)

Task 1: done 8c7c9a2 (plus prerequisite 3bfe41a: minimal env plumbing `runChild(extraEnv)`/`decide({env})`/`runFixtures` env passthrough ported early from Task 9/10 scope — Task 1's picked tests run the full add flow which needs env consumption; Tasks 9/10 pick the remaining hunks only)

**Files:**
- Modify: `bin/entity/guard-write.mjs`
- Test: `bin/feature/guard-add.test.mjs`

**Interfaces:**
- Produces: fixture JSON shape `{ expect, event, env? }` where `env` is an object of string values; `storedParts(dir)` returns fixtures with `env` when present. Task 10's `runFixtures` relies on this shape.

- [ ] **Step 1: Cherry-pick the code hunks**

`git cherry-pick -x b6201c6` will conflict on `docs/spec/memory/guards.md`; resolve by taking only the `bin/entity/guard-write.mjs` and `bin/feature/guard-add.test.mjs` hunks, and `git checkout HEAD -- docs/spec/memory/guards.md` (spec edits are the separate protocol-split item). The hunks: `declProblems` validates `env` (object of string values, else `` `${tag}: env must be an object of string values` ``); `writeGuard` persists `env` into the fixture JSON; `storedParts` reads `env` back.

- [ ] **Step 2: Run guard-add tests**

Run: `node --test --test-reporter=dot bin/feature/guard-add.test.mjs bin/entity/guard-write.test.mjs`
Expected: PASS (the picked test hunks cover env validation, write and read-back).

- [ ] **Step 3: Commit**

```bash
git add bin/entity/guard-write.mjs bin/feature/guard-add.test.mjs
git commit -m "feat(guard): fixture env support in guard-write (from PR 271)"
```

### Task 2: Inject queue module (port of relay)

Task 2: done 63aa227 (merged into item branch, ort merge clean; scoped tests 44 dot pass)

**Files:**
- Create: `bin/feature/guard-inject-queue.mjs`
- Test: `bin/feature/guard-inject-queue.test.mjs`

**Interfaces:**
- Produces: `export const INJECT_MESSAGE_MAX = 2000`; `export const injectFile = sid => join(tmpdir(), 'bank-guard-inject-' + sidSafe(sid))`; `export default async function enqueue(fire, ctx)` returning `{ result: 'pending' }` or `{ result: 'failed', detail }`; `export function drain(sid, { bank, project, now } = {})` returning `[{ id, message }]`.
- Consumes: `appendSignal`, `sidSafe` from `bin/entity/guard-signal.mjs`.

- [ ] **Step 1: Write the failing test**

Port `bin/feature/guard-effect-relay.test.mjs` with the new names and two changed assertions: signals record `effect: 'inject'` (not `'relay'`); a queued message drains once (second `drain` returns `[]`). Keep the multi-line same-id dedupe test and the no-sid failure test.

- [ ] **Step 2: Run it to verify it fails**

Run: `node --test --test-reporter=dot bin/feature/guard-inject-queue.test.mjs`
Expected: FAIL with "Cannot find module".

- [ ] **Step 3: Implement**

Port `bin/feature/guard-effect-relay.mjs` as-is except: file name `bank-guard-inject-<sid>`; both `appendSignal` calls record `effect: 'inject'`; header comment states relay is absorbed into inject (proposal §5.3). Same queue file format and `pending`/`delivered` signal kinds.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test --test-reporter=dot bin/feature/guard-inject-queue.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add bin/feature/guard-inject-queue.mjs bin/feature/guard-inject-queue.test.mjs
git commit -m "feat(guard): inject queue module absorbs relay"
```

### Task 3: Dispatcher drains the queue; relay effect removed

Task 3: done 9932bdd (fix 0d2b93d: stale 'relay' constant in bin/entity/guard.test.mjs caught by orchestrator verify sweep, not in task's scoped command)

**Files:**
- Modify: `bin/feature/guard-dispatch.mjs`, `bin/entity/guard.mjs`
- Delete: `bin/feature/guard-effect-relay.mjs`, `bin/feature/guard-effect-relay.test.mjs`

**Interfaces:**
- Consumes: `enqueue`/`drain` from Task 2 (dynamic import in the dispatcher: `QUEUE = () => import('./guard-inject-queue.mjs')`).
- Produces: `EFFECTS = ['block', 'ask', 'inject', 'rewrite', 'snapshot', 'fix', 'continue', 'replace']` in `guard.mjs` (relay removed).

- [ ] **Step 1: Write the failing test**

In `bin/feature/guard-dispatch.test.mjs`, update the relay tests to the queue: at `prompt-submit`, a guard with `effect: relay` is now an unknown effect (no longer dispatched); a guard with `effect: inject` at `after-tool` whose message drains at the next `prompt-submit` keeps its existing behavior. Update the `T()` helper comment (relay queues are now inject queues).

- [ ] **Step 2: Run to verify it fails**

Run: `node --test --test-reporter=dot bin/feature/guard-dispatch.test.mjs`
Expected: FAIL on the changed assertions.

- [ ] **Step 3: Implement**

In `guard-dispatch.mjs`: replace the `RELAY` dynamic import and its `drain` call with the Task 2 module (`(await QUEUE()).drain`). In `guard.mjs`: remove `'relay'` from `EFFECTS`. Delete the relay module and its test. (Stale `relay` tokens in `guard-lint.mjs` `PATHS` cells are dead lookups until Task 4 rewrites the table.)

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test --test-reporter=dot bin/feature/guard-dispatch.test.mjs bin/feature/guard-inject-queue.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit (named paths only — deletions included)**

```bash
git add bin/feature/guard-dispatch.mjs bin/entity/guard.mjs bin/feature/guard-dispatch.test.mjs bin/feature/guard-effect-relay.mjs bin/feature/guard-effect-relay.test.mjs
git commit -m "feat(guard): dispatcher drains the inject queue; relay effect removed"
```

### Task 4: Effect Descriptor Table + lint trim

Task 4: done 7233b88 (merged into item branch 0a4c10f, ort clean; verify sweep green after 0d2b93d)

**Files:**
- Create: `bin/entity/guard-effects.mjs`
- Modify: `bin/entity/guard-lint.mjs`

**Interfaces:**
- Produces (Tasks 5, 7, 8 consume): `export const DISABLED_EFFECTS = ['ask', 'continue', 'replace', 'rewrite', 'snapshot', 'fix']`; `export const effectPath = (event, effect, cli) => 'ok' | 'late' | 'none'` (moved from guard-lint, same parseCell mechanics); `export const ENVELOPE = { 'prompt-submit': ['block','inject'], 'before-tool': ['block','inject'], 'after-tool': ['block','inject'], 'turn-end': [], 'pre-compact': ['block'] }` (what `composeReply` may carry directly per moment; Task 6 consumes).
- `guard-lint.mjs` keeps re-exporting `effectPath` from the descriptor: `bin/entity/guard-view.mjs` imports it from there permanently (one owner of the table, one named forwarding point, documented in both headers). `guard-dispatch.mjs` switches to the descriptor in Task 5.

- [ ] **Step 1: Write the failing test**

In `bin/entity/guard-lint.test.mjs`: a guard declaring `effect: fix` lints bad with `` effect 'fix' is disabled; kept effects: block, inject `` (same message for each disabled effect, checked on the raw listed values before the known-name check); an inject at a moment with `effectPath` `none` on a targeted CLI that routes `prompt-submit` (claude, pi) lints warn `inject is queued on <cli>, delivered at the next prompt-submit`; an inject on opencode at any moment keeps the existing bad error `has no path on any targeted CLI` (opencode routes no prompt channel). The `fix needs a command`, `ask may not reach a user` and `rewrite or fix without match-path` lints are gone.
Move the stale table tests out of `bin/entity/guard-lint.test.mjs` (they assert the old table): `effectPath: every cell of the table` and `effectPath: unknown event, effect or cli is none` move to `bin/entity/guard-effects.test.mjs` (the former rewritten against the trimmed table, which only has block and inject cells); `effectPath: claude rewrite is none on every moment` is deleted (rewrite is disabled); `effectPath: inject routes per CLI` is rewritten in `guard-effects.test.mjs` keeping the true cells: pi inject ok at prompt-submit and after-tool, none at before-tool and turn-end; opencode inject none everywhere; claude/pi turn-end inject none. `effectPath: every event, effect and cli name returns a known value` moves with its full-coverage assertion relaxed: every value is `ok`/`late`/`none`, every CLI has at least one `ok` cell; the every-event assertion is dropped (`turn-end` has no direct path for any kept effect — it queues).

- [ ] **Step 2: Run to verify it fails**

Run: `node --test --test-reporter=dot bin/entity/guard-lint.test.mjs bin/entity/guard-effects.test.mjs`
Expected: FAIL

- [ ] **Step 3: Implement**

Create `guard-effects.mjs` with the trimmed `PATHS` table (move `parseCell`/`PATHS_MAP` from guard-lint):

- claude: `prompt-submit 'block inject'`, `before-tool 'block inject:late'`, `after-tool 'inject block:late'`, `turn-end ''`, `pre-compact 'block'`
- opencode: `before-tool 'block'`
- pi: `prompt-submit 'block inject'`, `before-tool 'block'`, `after-tool 'inject'`, `turn-end ''`, `pre-compact 'block'`

In `guard-lint.mjs`: delete `PATHS`/`parseCell`/`PATHS_MAP`/`effectPath`, import and re-export `effectPath` from the descriptor; in `guardProblems` add the disabled-effect bad error, replace the inject no-path error with the queued warn only for CLIs where `effectPath('prompt-submit', 'inject', cli) !== 'none'` (claude, pi), and drop the `fix needs a command`, `ask` headless warn and `rewrite or fix without match-path` warn blocks.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test --test-reporter=dot bin/entity/ bin/feature/check.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add bin/entity/guard-effects.mjs bin/entity/guard-effects.test.mjs bin/entity/guard-lint.mjs bin/entity/guard-lint.test.mjs
git commit -m "feat(guard): effect descriptor table owns delivery paths and lint"
```

### Task 5: Dispatcher flow cleanup + inject queuing

Task 5: done 9b2e1c3 (deviations: no-channel test asserts systemMessage reply per kept `told` mechanism; 2 extra stale ask/replace tests deleted, pre-failed on Task 4's table; run() targets inject guards always — required for turn-end queue test. Known pre-existing failure left for Task 6: guard-reply.test.mjs EFFECTS-classification test)

**Files:**
- Modify: `bin/feature/guard-dispatch.mjs`, `bin/feature/guard-limits.mjs`

**Interfaces:**
- Consumes: `effectPath` imported from `bin/entity/guard-effects.mjs` (Task 4 — the dispatcher stops using the guard-lint re-export here), `enqueue`/`drain` (Task 2).
- Produces: `flow()` with no silent effects; `guard-limits.mjs` exports only `DISPATCH_TIMEOUT_MS`, `firstError`, `withDeadline` (continue cap removed).

- [ ] **Step 1: Write the failing test**

In `bin/feature/guard-dispatch.test.mjs`: delete tests exercising `fix`, `snapshot`, `continue` and the fix-overlap machinery; add `dispatch: an inject with no direct channel queues for the next prompt-submit` — a guard `effect: inject` firing at `turn-end` on claude writes a `pending` signal (effect `inject`) and returns no reply; a second dispatch at `prompt-submit` (same session) drains it into `additionalContext` and writes `delivered`; a third dispatch drains nothing. Add `dispatch: an inject on a CLI with no prompt channel records no-channel` — the same guard on `cli: 'opencode'` at `before-tool` records an error with detail `no-channel`, writes no queue file and returns no reply. Keep the existing direct-inject tests (claude `after-tool`) passing unchanged.

- [ ] **Step 2: Run to verify it fails**

Run: `node --test --test-reporter=dot bin/feature/guard-dispatch.test.mjs`
Expected: FAIL

- [ ] **Step 3: Implement**

In `guard-dispatch.mjs` `flow()`: remove `SILENT_EFFECTS`, `evidence()`, `act()`, `fixOverlaps()`, `capContinues()` and the errors/overlap loop; split `found` into direct fires (`f.effect !== 'inject' || effectPath(x.m, 'inject', x.cli) !== 'none'`) and injects without a direct channel; for each such inject: when the CLI routes `prompt-submit` (`effectPath('prompt-submit', 'inject', x.cli) !== 'none'` — claude, pi) `await (await QUEUE()).default(f, { bank, project, sid, now })` and on `{ result: 'failed', detail }` record `fail(x, f, 'queue:' + detail)`; otherwise (opencode) record `fail(x, f, 'no-channel')` and drop the fire; `shown = [...direct, ...drained]`; record `kind: 'fire'` for shown; `composeReply(x.m, shown)`; keep the `firstError` `told` mechanism. In `run()`: drop both `killActiveFixes()` calls and pass the queue's `drain` at `prompt-submit`. In `guard-limits.mjs`: delete `MAX_CONTINUES`, `bumpContinue`, `resetContinues` and the counter helpers.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test --test-reporter=dot bin/feature/guard-dispatch.test.mjs bin/feature/guard-limits.test.mjs bin/feature/guard-reply.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add bin/feature/guard-dispatch.mjs bin/feature/guard-dispatch.test.mjs bin/feature/guard-limits.mjs bin/feature/guard-limits.test.mjs
git commit -m "refactor(guard): drop silent-effect machinery; queue inject automatically"
```

### Task 6: Reply composes block and inject only

Task 6: done 9054cd3 (mid-green fix: composer orders block messages first, matching old precedence contract, caught by a block-beats-inject test)

**Files:**
- Modify: `bin/feature/guard-reply.mjs`

**Interfaces:**
- Consumes: `ENVELOPE` from `guard-effects.mjs` (Task 4).
- Produces: `export function composeReply(moment, fires)` returning `{ reply, errors: [] }` — `errors` kept in the shape for stability, always empty; `SILENT_EFFECTS` and `REPLY_EFFECTS` exports removed (Task 5 already removed the last importer).

- [ ] **Step 1: Write the failing test**

In `bin/feature/guard-reply.test.mjs`: delete the `ask`, `continue`, `rewrite`, `replace` and `SILENT_EFFECTS` tests (including the `REPLY_EFFECTS`/`SILENT_EFFECTS` equality test and the `for (const e of REPLY_EFFECTS)` loop test). Add: a `block` at `before-tool` denies; a `block` at `prompt-submit` composes `decision: 'block'`; an `inject` composes `additionalContext` with the `id: message` line; an unknown-effect fire at any moment composes no reply.

- [ ] **Step 2: Run to verify it fails**

Run: `node --test --test-reporter=dot bin/feature/guard-reply.test.mjs`
Expected: FAIL

- [ ] **Step 3: Implement**

Trim `guard-reply.mjs`: `ok = ENVELOPE[moment]`; `DEFAULT = { block: 'blocked' }`; delete the `asks`/`conts`/fields/overlap-error logic; reply branches reduce to: `before-tool` block → `hookOut` deny; any block → `{ decision: 'block', reason: lines }`; else lines → `hookOut` `additionalContext`. Update the header comment (no `allow`, no rewrite/replace overlap).

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test --test-reporter=dot bin/feature/guard-reply.test.mjs bin/feature/guard-dispatch.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add bin/feature/guard-reply.mjs bin/feature/guard-reply.test.mjs
git commit -m "refactor(guard): reply composes block and inject only"
```

### Task 7: Multi-effect dispatch, check-chosen effect, disabled-effect targeting (pick `f4768f1` semantics)

Task 7: done 231687d (deviation: guard-check.mjs effect carry-through in `normalise` landed as separate commit 55a57bf — required for chosen-effect tests; disabled-effect path is quiet on `told`, stderr lands in Task 11)

**Files:**
- Modify: `bin/feature/guard-dispatch.mjs`

**Interfaces:**
- Consumes: `DISABLED_EFFECTS` from `guard-effects.mjs` (Task 4).
- Produces: `step()` accepts `effect` as a scalar or list; `fireOf(g, d, event, chosenEffect)`; the check result may carry `effect` (the chosen one); the `targeted` filter targets disabled/unknown-effect guards so their error is recorded.

- [ ] **Step 1: Write the failing test**

In `bin/feature/guard-dispatch.test.mjs` (port the picked test hunks from `f4768f1`'s `guard-dispatch.test.mjs` — read them with `git show f4768f1 -- bin/feature/guard-dispatch.test.mjs`): a guard with `effect: '[block, inject]'` whose check returns `{ fire: true, effect: 'block' }` fires block; a check returning an effect outside the declaration records `check` error and fires nothing; a single-effect guard's check without `effect` fires the declared effect. Add `dispatch: a disabled-effect guard is targeted, records disabled-effect and fails open` — a guard with `effect: fix` and `event: after-tool` dispatched at `after-tool` records kind `error` detail `disabled-effect:fix`, returns `{ reply: null }`, and (with `console.error` captured, see Task 11 for the pattern) logs nothing yet — the stderr line lands in Task 11.

- [ ] **Step 2: Run to verify it fails**

Run: `node --test --test-reporter=dot bin/feature/guard-dispatch.test.mjs`
Expected: FAIL

- [ ] **Step 3: Implement**

In `step()`: `const declaredEffects = list(g.fm.effect);` — empty list fails `unknown-effect`; any declared effect in `DISABLED_EFFECTS` fails `disabled-effect:<name>` (checked before the `EFFECTS` membership check so the detail is stable); any declared effect outside `EFFECTS` fails `unknown-effect`. After a firing decide, `const chosenEffect = d.effect ?? (declaredEffects.length === 1 ? declaredEffects[0] : null);` — missing or undeclared choice fails `check`; else `fireOf(g, d, x.event, chosenEffect)`. Update the `targeted` filter to: event and cli match AND (`list(g.fm.effect).some(e => DISABLED_EFFECTS.includes(e) || !EFFECTS.includes(e))` — disabled/unknown guards are targeted so the error is recorded — OR `list(g.fm.effect).some(e => e === 'inject' || effectPath(x.m, e, x.cli) !== 'none')`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test --test-reporter=dot bin/feature/guard-dispatch.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add bin/feature/guard-dispatch.mjs bin/feature/guard-dispatch.test.mjs
git commit -m "feat(guard): multi-effect dispatch, check-chosen effect, disabled-effect errors (from PR 271)"
```

### Task 8: Guard-view and guard-edit read list effects natively

Task 8: done 8494c57 (merged into item branch, ort clean; deviation: change-line render via small `eff` helper to keep scalar format `block -> ask`. Known pre-existing failures left for Task 12: 2 guard-edit tests using fix effects)

**Files:**
- Modify: `bin/entity/guard-view.mjs`, `bin/feature/guard-edit.mjs`

**Interfaces:**
- Consumes: `effectPath` from the guard-lint re-export (unchanged import in guard-view), `DISABLED_EFFECTS` from `guard-effects.mjs` (Task 4).
- Produces: `cliCoverage(guard, cli, cov)` correct for scalar and list `effect`; `guard edit` compares effect lists, not scalars.

- [ ] **Step 1: Write the failing test**

In `bin/entity/guard-view.test.mjs`: a guard with `effect: '[block, inject]'` shows `runs` on a CLI/moment where either declared effect has a path, and `does not run (no path for block/inject on ...)` where neither has one — the current scalar `effectPath(e, fm?.effect, cli)` renders the list string and reports `does not run` on every CLI. In `bin/feature/guard-edit.test.mjs`: editing a guard from `effect: block` to `effect: '[block, inject]'` prints the `effect: block -> [block, inject]` change line; editing with an unchanged list effect prints none (the current `cur.fm?.effect !== merged.fm.effect` is always true for list values after a round-trip through the decl).

- [ ] **Step 2: Run to verify it fails**

Run: `node --test --test-reporter=dot bin/entity/guard-view.test.mjs bin/feature/guard-edit.test.mjs`
Expected: FAIL

- [ ] **Step 3: Implement**

In `guard-view.mjs` `cliCoverage`: `const effects = <local list helper>(fm?.effect);` and `const paths = events.flatMap(e => effects.map(x => effectPath(e, x, cli)));` — runs when any path is not `none`; the late line names the events of late paths; the `why` line reads `no path for ${effects.join('/')}`. In `guard-edit.mjs`: compare `JSON.stringify(<list>(cur.fm?.effect)) !== JSON.stringify(<list>(merged.fm.effect))` for the change line and print the joined list. Same local `list` helper in both files (scalar or array → string array).

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test --test-reporter=dot bin/entity/guard-view.test.mjs bin/feature/guard-edit.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add bin/entity/guard-view.mjs bin/entity/guard-view.test.mjs bin/feature/guard-edit.mjs bin/feature/guard-edit.test.mjs
git commit -m "fix(guard): guard-view and guard-edit handle list effects"
```

### Task 9: `ctx.state` injection

Task 9: done 427de0e (assumption: state dir created only after match check, so a missing check-bearing guard creates no dir; builds on Task 1 prereq env plumbing)

**Files:**
- Modify: `bin/feature/guard-check.mjs`, `bin/feature/guard-dispatch.mjs`

**Interfaces:**
- Produces: `check.mjs` author contract becomes `export default (event, ctx) => ...` with `ctx = { state: { dir } }`; `decide(guard, event, { timeoutMs, env = {} })` — `env` merges over `process.env` in the child spawn (the `f4768f1` `runChild` hunk).
- State root (one owner, here): `join(cacheRoot(bank), 'guard-state', <scope>, <id>)` with `cacheRoot` from `bin/entity/cache.mjs` (`cacheRoot(bank)` → `<bank>/.cache`).

- [ ] **Step 1: Write the failing test**

In `bin/feature/guard-check.test.mjs`: a check `export default (event, ctx) => ({ fire: !!ctx?.state?.dir })` fires only when the dispatcher passed a state dir; the dir equals `join(bank, '.cache', 'guard-state', 'global', '<id>')` and exists. In `bin/feature/guard-dispatch.test.mjs`: a state dir is created per guard with `hasCheck` and passed to the check; a match-only guard (no `check.mjs`) creates nothing.

- [ ] **Step 2: Run to verify it fails**

Run: `node --test --test-reporter=dot bin/feature/guard-check.test.mjs bin/feature/guard-dispatch.test.mjs`
Expected: FAIL

- [ ] **Step 3: Implement**

In `guard-check.mjs`: `RUNNER` reads `process.env.BANK_GUARD_STATE_DIR` and calls `mod.default(event, { state: { dir: process.env.BANK_GUARD_STATE_DIR || '' } })`; `runChild(path, dir, event, timeoutMs, extraEnv = {})` merges env (the `f4768f1` hunk); `decide` takes `{ timeoutMs, env = {} }` and passes it through. In `guard-dispatch.mjs` `step()`: when `g.hasCheck`, build `stateDir = join(cacheRoot(x.bank), 'guard-state', g.scope, g.id)`, `mkdirSync(stateDir, { recursive: true })` best-effort (failure: proceed with no env, stderr line lands in Task 11), and call `decide(g, x.event, { timeoutMs, env: { BANK_GUARD_STATE_DIR: stateDir } })`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test --test-reporter=dot bin/feature/guard-check.test.mjs bin/feature/guard-dispatch.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add bin/feature/guard-check.mjs bin/feature/guard-check.test.mjs bin/feature/guard-dispatch.mjs bin/feature/guard-dispatch.test.mjs
git commit -m "feat(guard): ctx.state injection into check.mjs"
```

### Task 10: Fixture env, effect rule, ephemeral staging (pick `f4768f1`/`73c86db`/`713a4fa` semantics)

Task 10: done 8a79e14 (deviations: staging test asserts the exact stage dir gone, not a global tmpdir scan — concurrent test processes flake a global scan; guard-edit.test.mjs multi-effect fixture fixed to return a declared effect, same pattern as picked 73c86db)

**Files:**
- Modify: `bin/feature/guard-check.mjs`

**Interfaces:**
- Consumes: fixture `env` shape (Task 1), `decide`'s `env` param (Task 9).
- Produces: `runFixtures(guard)` stages an ephemeral state dir per guard run and applies the dispatcher's effect rule to fixtures.

- [ ] **Step 1: Write the failing test**

In `bin/feature/guard-check.test.mjs` (port the picked test hunks from the three commits — read them with `git show f4768f1 73c86db 713a4fa -- bin/feature/guard-check.test.mjs`): a fixture with `env` passes the values to the check (check asserts `process.env.MY_FLAG`); a fire fixture of a multi-effect guard fails when the check returns no declared effect; a named effect outside the declaration fails a single-effect guard's fixture too; after `runFixtures`, no `bank-guard-fixture-*` dir remains in `os.tmpdir()`.

- [ ] **Step 2: Run to verify it fails**

Run: `node --test --test-reporter=dot bin/feature/guard-check.test.mjs`
Expected: FAIL

- [ ] **Step 3: Implement**

In `runFixtures`: wrap the loop with `const stage = mkdtempSync(join(tmpdir(), 'bank-guard-fixture-'))` and `finally rmSync(stage, { recursive: true, force: true })`; per fixture `const env = { BANK_GUARD_STATE_DIR: stage, ...(isObj(f.env) ? f.env : {}) };` and `decide(guard, f.event, { env })`; `normalise` validates `effect` (non-empty string, else `bad-return`) and passes it through; apply the unified rule `const unnamed = r.fire && (r.effect !== undefined ? !declared.includes(r.effect) : declared.length > 1);` with a local `const list = v => ...` helper and `const declared = list(guard.fm?.effect)`. Update the header fixture comment to `{expect, event[, env]}` and the effect rule.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test --test-reporter=dot bin/feature/guard-check.test.mjs bin/feature/guard-add.test.mjs bin/feature/guard-edit.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add bin/feature/guard-check.mjs bin/feature/guard-check.test.mjs
git commit -m "feat(guard): fixture env, declared-effect rule, ephemeral state staging (from PR 271)"
```

### Task 11: Stderr diagnostics on every fail-open path (proposal 4.2)

Task 11: done bd2ab2a (deviations: check-throw test asserts first-dispatch systemMessage + second-dispatch null per existing firstError contract; dlog helpers duplicated locally, no new module; added outer-catch/state-dir/unreadable lines per proposal 4.2 "every fail-open catch")

**Files:**
- Modify: `bin/feature/guard-dispatch.mjs`, `bin/feature/guard-check.mjs`

**Interfaces:**
- Produces: one `console.error('bank guard: <where>: <detail>')` line per fail-open catch; stdout and exit code unchanged.

- [ ] **Step 1: Write the failing test**

In `bin/feature/guard-dispatch.test.mjs`: with `console.error` captured (save/restore in the test), a guard whose `check.mjs` throws yields at least one line matching `/^bank guard: /` while the reply is still null and exit semantics unchanged; the dispatcher-level crash path (deps that throw) logs too; the disabled-effect path from Task 7 logs one line naming the guard. In `bin/feature/guard-check.test.mjs`: a `spawn`-error `decide` logs one line.

- [ ] **Step 2: Run to verify it fails**

Run: `node --test --test-reporter=dot bin/feature/guard-dispatch.test.mjs bin/feature/guard-check.test.mjs`
Expected: FAIL

- [ ] **Step 3: Implement**

Add a one-line stderr diagnostic before each fail-open return: `step()`'s `crash`, the `disabled-effect`/`unknown-effect`/`check` fails, `run()`'s `read-declarations`, `timeout` and `crash`, the `prompt-submit` drain catch, the `no-channel` drop, and in `guard-check.mjs` the `spawnError` and outer `catch` of `decide`. Include the guard id or where-string and the error message; never print to stdout; never throw.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test --test-reporter=dot bin/feature/guard-dispatch.test.mjs bin/feature/guard-check.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add bin/feature/guard-dispatch.mjs bin/feature/guard-check.test.mjs bin/feature/guard-dispatch.test.mjs bin/feature/guard-check.mjs
git commit -m "feat(guard): stderr diagnostics on fail-open paths"
```

### Task 12: Remove the dropped effect modules

Task 12: done 000766e (deviation: only guard-effect-fix deleted — guard-effect-snapshot was not orphaned; completion fix 02779cf on t12 branch drops snapshot handling in guard-remove.mjs/guard-show.mjs and deletes the snapshot module + test, verified no references remain. Also fixed 2 pre-existing disabled-effect fixtures in guard-add.test.mjs per same ruling as guard-edit pair. Merged into item branch, ort clean, scoped verify exit 0)

**Files:**
- Modify: `bin/feature/guard-add.mjs`
- Delete: `bin/feature/guard-effect-fix.mjs`, `bin/feature/guard-effect-fix.test.mjs`, `bin/feature/guard-effect-snapshot.mjs`, `bin/feature/guard-effect-snapshot.test.mjs`

**Interfaces:**
- Produces: no `guard-effect-*.mjs` modules remain; `guard-add`'s verify gate is fixtures-only.

- [ ] **Step 1: Write the failing test**

In `bin/feature/guard-add.test.mjs`: delete the fix-dry-run verify tests; assert `guard add` of a guard with `effect: fix` fails with the Task 4 lint error (disabled effect) and runs no dry-run.

- [ ] **Step 2: Run to verify it fails**

Run: `node --test --test-reporter=dot bin/feature/guard-add.test.mjs`
Expected: FAIL

- [ ] **Step 3: Implement**

In `guard-add.mjs`: delete the fix dry-run verify gate (the `effect !== 'fix'` early return, the `mkdtempSync` block and the `guard-effect-fix.mjs` dynamic import) so verify is fixtures + lint only. Delete the four effect-module files (orphaned in Task 5; `snapshot`'s re-enable path is documented by the protocol-split item).

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test --test-reporter=dot bin/feature/guard-add.test.mjs bin/feature/guard-edit.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit (named paths only — deletions included)**

```bash
git add bin/feature/guard-add.mjs bin/feature/guard-add.test.mjs bin/feature/guard-effect-fix.mjs bin/feature/guard-effect-fix.test.mjs bin/feature/guard-effect-snapshot.mjs bin/feature/guard-effect-snapshot.test.mjs
git commit -m "refactor(guard): remove fix and snapshot effect modules"
```

### Task 13: Docs, full verification, live smoke

Task 13: done a6d3ea4 (full suite 1332/1332 pass; bank check 0 error 6 warn; live smoke two-turn inject queue-drain-delivered-empty verified in real bank, smoke guard removed. Deviations: decl JSON adapted to implemented schema; pull-main live stderr not observable — user retired pull-main in a parallel session (removed.jsonl class not-expected), diagnostic covered by Task 11 tests; catalog committed as docs/overview/specs/09-module-catalog.json)

**Files:**
- Modify: `docs/map.md`

- [ ] **Step 1: Refresh docs**

Update `docs/map.md` guard lines (§Entry points `guard`, §Code architecture bullet on guard modules): descriptor module, inject queue, no effect modules, trimmed effects, guard-lint forwarding `effectPath` for guard-view. Regenerate the catalog: `node tools/module-catalog.mjs` (its drift test must pass).

- [ ] **Step 2: Full suite and bank check**

Run: `node --test --test-reporter=dot bin/ adapters/ tools/`
Expected: PASS. Run: `node bin/bank.mjs check` — Expected: no new errors beyond the known disabled-effect lint of the live `pull-main` guard.

- [ ] **Step 3: Live smoke — queue and drain a real inject (two turns)**

Stage a temporary inject guard in the live bank through the CLI (never by hand), as `/tmp/smoke-inject-decl.json`:

```json
{ "id": "smoke-inject-queue", "scope": "global",
  "behaviour": "temporary smoke guard for the engine refactor",
  "fact": "any Stop event", "parent": "smoke", "source": "user order: engine refactor smoke",
  "created": "2026-11-06", "event": "turn-end", "effect": "inject", "cli": "[claude]",
  "check": "export default () => ({ fire: true, effect: 'inject' });",
  "fixtures": [ { "name": "fires", "expect": "fire", "event": { "hook_event_name": "Stop", "session_id": "smoke" } } ] }
```

Then:

```bash
node bin/bank.mjs guard add --file /tmp/smoke-inject-decl.json
echo '{"session_id":"smoke-1106","cwd":"'$PWD'","hook_event_name":"Stop"}' \
  | node bin/bank.mjs guard run turn-end --cli claude
echo '{"session_id":"smoke-1106","cwd":"'$PWD'","hook_event_name":"UserPromptSubmit"}' \
  | node bin/bank.mjs guard run prompt-submit --cli claude
node bin/bank.mjs guard remove smoke-inject-queue --class noisy --reason 'temporary smoke guard for the engine refactor'
```

Expected: `guard add` passes (its fixture runs through the Task 10 ephemeral staging); the `turn-end` run returns no reply, queues the message (a `pending` signal with `effect: inject` in `~/bank/work/luna-bank-framework/guards/`) and logs one stderr line for the disabled `pull-main` guard when run at `after-tool` (dispatch the recorded PostToolUse payload once to see it); the `prompt-submit` run drains the queue into `additionalContext` and writes `delivered`; `guard remove` retires the guard. Repeat the `prompt-submit` run before removing: the queue is empty, no reply.

- [ ] **Step 4: Commit**

```bash
git add docs/map.md docs/overview/09-module-catalog.html
git commit -m "docs: refresh map and module catalog for the guard engine refactor"
```

## Post-merge (not a task of this plan)

After this item's PR merges: close PR #271 without merging (`gh-axi pr close 271`), re-implement `pull-main` as inject/block in the worktree of `feat-migrate-pull-main-bank-guard`, and record spec edits under `feat-split-protocol-guard-doc`. This plan depends on nothing else from PR 271.
