# Unify Hook Behavior (`before-tool` first) Implementation Plan

**Superseded draft:** Do not execute this plan.
Revise it against `docs/proposals/2026-11-10-shared-hook-engine-proposal.md` in the item worktree.

> Run under /orchestrate.

**Goal:** Centralize `before-tool` hook orchestration (`git-guard`, `agent-isolation`, `guard run before-tool`) in `bin/` behind a single CLI entry point while CLI adapters (`hooks/hooks.json`, `adapters/opencode/bank.js`, `adapters/pi/bank.ts`) only normalize inputs and translate canonical replies.

**Architecture:** A new `bin/feature/hook-before-tool.mjs` module runs the applicable `before-tool` checks in-process and combines their outputs using the settled priority order, exposed via a new `bin/cmd/` descriptor and `bin/registry.mjs`. Adapters replace parallel `Promise.all` spawns with a single `before-tool --cli <cli>` call. Existing `git-guard`, `agent-isolation`, and `guard` commands remain intact for backward compatibility or until `hooks/hooks.json` consolidation is probed.

**Spec:** `docs/proposals/2026-11-10-unified-hook-behavior.md`

## Global Constraints

- **Process boundary:** `adapters/` and `hooks/` must spawn `node bin/bank.mjs` as a subprocess; never import `bin/` from adapters (`bin/map.test.mjs` `structure[boundary]`).
- **Preserve existing semantics:** Do not invent new semantics; preserve `git-guard` (`Bash` + non-empty `command`), `agent-isolation` (`cli === 'claude'`, `Agent` + `isolation !== undefined`), `guard run before-tool` (`session_id` present), and `systemMessage` propagation.
- **No fake parity:** `agent-isolation` (`updatedInput`) and `git-guard` `additionalContext` remain Claude-only.
- **Timeout & fail-open:** Each check in `beforeTool()` is isolated so a throw or invalid output from one check does not prevent others or crash the hook (exit 0). Adapters enforce `BANK_ADAPTER_TIMEOUT_MS` (5000 ms) and fail open on malformed JSON or spawn timeout.
- **Separate plugin cache:** `hooks/hooks.json` changes reach Claude Code only via the plugin cache (`bank setup` after merge), unlike `adapters/` symlinks.
- **Coding standards:** Read `rules/CODING_STANDARDS.md` before editing `bin/` or `adapters/`.

## Decisions & Required Live Probes (Blockers Before Execution)

The approved proposal leaves three unresolved choices and one unverified host behavior. Do not decide these during implementation; resolve them before executing the affected tasks:

1. **Command naming (blocks Task 1, Task 3, Task 4, Task 5):** `bank hook before-tool --cli <cli>` vs `bank before-tool --cli <cli>`.
2. **Claude Code `hooks/hooks.json` consolidation (blocks Task 5):** Collapse the 3 `PreToolUse` entries (`git-guard`, `agent-isolation`, `guard run before-tool`) into 1 entry, or keep 3 entries initially.
   - **Required live probe:** Verify in a live Claude Code session whether a single `PreToolUse` hook can return `updatedInput` + `additionalContext` + `permissionDecision: 'deny'` cleanly, and establish the actual priority behavior when 3 separate entries run.
3. **Priority configurability (blocks Task 2 if changed):** Keep `git-guard` `deny` > `guard` `block` > `agent-isolation` `updatedInput` > `git-guard` `additionalContext` fixed, or allow guards to declare priority later.

## Review Focus

- `git-guard` `permissionDecision === 'deny'` beats `guard` `block` when both fire on the same `Bash` call.
- `agent-isolation` strips `isolation` only when `cli === 'claude'` and never fires for `opencode` or `pi`.
- `git-guard` `additionalContext` (worktree reminder) is emitted only for `claude` and suppressed for `opencode`/`pi`.
- A throwing or malformed-output check does not abort sibling checks or exit non-zero, and `systemMessage` from `guard` is preserved.
- `opencode` `verdicts` cache and `permission.evaluate` deny path still work with the single-spawn reply.
- `pi` `tool_call` never throws (returns `undefined` on error/timeout) and skips guard dispatch when `session_id` is absent.

---

### Task 1: Register `before-tool` CLI entry point

**Files:**
- Create: `bin/cmd/hook.mjs` (or `bin/cmd/before-tool.mjs` per Decision 1)
- Modify: `bin/registry.mjs`
- Test: `bin/bank-cli.test.mjs`

**Blocked by:** Decision 1 (command naming)

**Interfaces:**
- Consumes: `beforeTool(input, { cli })` from `bin/feature/hook-before-tool.mjs` (can be stubbed/imported once Task 2 lands, or wired after Task 2)
- Produces: CLI command `node bin/bank.mjs hook before-tool --cli <claude|opencode|pi>` (or `before-tool --cli <cli>`) reading JSON from stdin and printing at most one JSON object to stdout, exiting 0.

- [ ] **Step 1: Write the failing test**
  Add a test in `bin/bank-cli.test.mjs` asserting `node bin/bank.mjs hook before-tool --cli claude` (with `{}` on stdin) exits 0 and prints nothing.
- [ ] **Step 2: Run it, expect FAIL**
  Run: `node --test bin/bank-cli.test.mjs`
  Expected: FAIL with unknown command.
- [ ] **Step 3: Implement `bin/cmd/hook.mjs` and register in `bin/registry.mjs`**
  Export `{ needsBank: true, stdin: true, run }` in `bin/cmd/hook.mjs`, parsing `--cli <claude|opencode|pi>` and calling `beforeTool()`. Register in `bin/registry.mjs` `COMMANDS`.
- [ ] **Step 4: Run it, expect PASS**
  Run: `node --test bin/bank-cli.test.mjs bin/map.test.mjs`
  Expected: PASS (including `structure[cmd-thin]` and `structure[hotpath-registry]`).
- [ ] **Step 5: Commit**
  `git add bin/cmd/hook.mjs bin/registry.mjs bin/bank-cli.test.mjs && git commit -m "feat(hook): register before-tool CLI command"`

---

### Task 2: Implement `bin/feature/hook-before-tool.mjs` orchestration

**Files:**
- Create: `bin/feature/hook-before-tool.mjs`
- Test: `bin/feature/hook-before-tool.test.mjs`

**Blocked by:** Decision 3 (priority configurability, if non-fixed)

**Interfaces:**
- Consumes: `gitGuard` (`bin/feature/git-guard.mjs`), `agentIsolation` (`bin/feature/agent-isolation.mjs`), `dispatch` (`bin/feature/guard-dispatch.mjs`)
- Produces: `beforeTool(input, { cli })` returning canonical `PreToolUse` JSON object or `null`.

- [ ] **Step 1: Write the failing tests**
  In `bin/feature/hook-before-tool.test.mjs`, test:
  1. `git-guard` `deny` beats `guard` `block` on `Bash`.
  2. `agent-isolation` strips `isolation` for `cli: 'claude'` only, not `opencode` or `pi`.
  3. `git-guard` `additionalContext` on `git worktree add` is emitted for `claude` only.
  4. Fail-open: when one check throws or returns invalid JSON, sibling checks still run and `beforeTool()` does not throw.
  5. `systemMessage` from `guard` is preserved in the combined output.
- [ ] **Step 2: Run it, expect FAIL**
  Run: `node --test bin/feature/hook-before-tool.test.mjs`
  Expected: FAIL with module not found.
- [ ] **Step 3: Implement `beforeTool(input, { cli })` in `bin/feature/hook-before-tool.mjs`**
  Run applicable checks with per-check `try/catch` isolation; combine results in priority order: `git-guard` `deny` > `guard` `block` > `agent-isolation` `updatedInput` (Claude-only) > `git-guard` `additionalContext` (Claude-only), preserving `systemMessage`.
- [ ] **Step 4: Run it, expect PASS**
  Run: `node --test bin/feature/hook-before-tool.test.mjs bin/map.test.mjs`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add bin/feature/hook-before-tool.mjs bin/feature/hook-before-tool.test.mjs && git commit -m "feat(hook): add beforeTool orchestration in bin/feature"`

---

### Task 3: Migrate `adapters/opencode/bank.js` to single-spawn `before-tool`

**Files:**
- Modify: `adapters/opencode/bank.js:138-158`
- Test: `adapters/opencode/bank.test.mjs` (or existing adapter test file)

**Blocked by:** Task 1, Task 2

**Interfaces:**
- Consumes: `node bin/bank.mjs hook before-tool --cli opencode`
- Produces: Single `bank()` spawn in `execute.before`, translating `permissionDecision === 'deny'` to `throw new Error(reason)` and caching in `verdicts`.

- [ ] **Step 1: Write the failing test**
  Verify `execute.before` spawns `hook before-tool --cli opencode` once (no `Promise.all` of `git-guard` + `guard run`), throws on `permissionDecision === 'deny'`, caches `verdicts` for `permission.evaluate`, logs `systemMessage` to stderr, and fails open on malformed JSON or timeout.
- [ ] **Step 2: Run it, expect FAIL**
  Run: `node --test adapters/opencode/`
  Expected: FAIL on spawn count / command args.
- [ ] **Step 3: Update `adapters/opencode/bank.js:138-158`**
  Replace the `Promise.all([git-guard, guard run])` with a single `bank(cwd, { hook_event_name: 'PreToolUse', session_id: e.sessionID, cwd, tool_name: tool, tool_input: canonInput(input), ...who(e.sessionID, s) }, 'hook', 'before-tool', '--cli', 'opencode')` call.
- [ ] **Step 4: Run it, expect PASS**
  Run: `node --test adapters/opencode/ bin/map.test.mjs`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add adapters/opencode/bank.js adapters/opencode/ && git commit -m "refactor(opencode): use unified hook before-tool"`

---

### Task 4: Migrate `adapters/pi/bank.ts` to single-spawn `before-tool`

**Files:**
- Modify: `adapters/pi/bank.ts:288-306`
- Test: `adapters/pi/bank.test.mjs`

**Blocked by:** Task 1, Task 2

**Interfaces:**
- Consumes: `node bin/bank.mjs hook before-tool --cli pi`
- Produces: Single `bankFn()` spawn in `on('tool_call')`, translating `permissionDecision === 'deny'` to `{ block: true, reason }`.

- [ ] **Step 1: Write the failing test**
  In `adapters/pi/bank.test.mjs`, verify `tool_call` spawns `hook before-tool --cli pi` once, omits `session_id` when `sid` is absent, returns `{ block: true, reason }` on `deny`, calls `tell(ctx, systemMessage)` when present, and returns `undefined` (never throws) on error/timeout/malformed JSON.
- [ ] **Step 2: Run it, expect FAIL**
  Run: `node --test adapters/pi/bank.test.mjs`
  Expected: FAIL on spawn count / command args.
- [ ] **Step 3: Update `adapters/pi/bank.ts:288-306`**
  Replace `Promise.all([gitGuard, guard])` with a single `bankFn(['hook', 'before-tool', '--cli', 'pi'], ...)` call.
- [ ] **Step 4: Run it, expect PASS**
  Run: `node --test adapters/pi/bank.test.mjs bin/map.test.mjs`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add adapters/pi/bank.ts adapters/pi/bank.test.mjs && git commit -m "refactor(pi): use unified hook before-tool"`

---

### Task 5: Update `hooks/hooks.json` (conditional on Decision 2 & live probe)

**Files:**
- Modify: `hooks/hooks.json:154-182`

**Blocked by:** Task 1, Task 2, Decision 2 + Live Probe

**Interfaces:**
- Consumes: `node bin/bank.mjs hook before-tool --cli claude`
- Produces: Consolidated `PreToolUse` entry (if Decision 2 chooses consolidation) or documented 3-entry preservation.

- [ ] **Step 1: Run live probe**
  Probe Claude Code `PreToolUse` with a single hook returning `updatedInput`, `additionalContext`, and `permissionDecision: 'deny'` to verify host behavior.
- [ ] **Step 2: Update `hooks/hooks.json:154-182`**
  If Decision 2 is consolidate, replace the 3 `PreToolUse` entries with 1 `hook before-tool --cli claude` entry (timeout 5 s). Note: requires `bank setup` after merge to update the plugin cache.
- [ ] **Step 3: Run tests**
  Run: `node --test --test-reporter=dot bin/ adapters/ tools/`
  Expected: PASS.
- [ ] **Step 4: Commit**
  `git add hooks/hooks.json && git commit -m "refactor(hooks): consolidate PreToolUse to hook before-tool"`

---

### Task 6: 2-Turn Live Smoke & Post-Implementation Docs

**Files:**
- Modify: `docs/spec/memory/adapters.md` (or new `docs/reference/` doc)

**Blocked by:** Task 3, Task 4, Task 5

**Interfaces:**
- Consumes: Updated `bin/`, `adapters/opencode/bank.js`, `adapters/pi/bank.ts`, `hooks/hooks.json`
- Produces: Verified 2-turn live smoke on all 3 CLIs and adapter parity authoring guide.

- [ ] **Step 1: Run 2-turn live smoke on Claude Code, opencode (`-m 9router/role-fast`), and pi**
  - Turn 1: trigger a `before-tool` block (e.g. `git checkout` in main checkout) and verify it is blocked with the expected reason.
  - Turn 2: run a normal tool call in the same session and verify the hook runs cleanly without stale block state.
- [ ] **Step 2: Add adapter parity authoring guide**
  Document in `docs/spec/memory/adapters.md` (or `docs/reference/`): normalizing CLI events to canonical JSON, preserving the process boundary, translating canonical replies, documenting CLI limits in `UNROUTED` / `guards.md`, and running the 2-turn live smoke.
- [ ] **Step 3: Run full test suite**
  Run: `node --test --test-reporter=dot bin/ adapters/ tools/`
  Expected: PASS.
- [ ] **Step 4: Commit**
  `git add docs/ && git commit -m "docs(adapters): add adapter parity authoring guide"`
