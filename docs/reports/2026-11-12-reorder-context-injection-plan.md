# Reorder Context Injection Implementation Plan

> Run under /orchestrate.

**Goal:** Inject session-start context blocks in the order `glossary, protocol, rules, skills, index, works` on opencode and pi, placing the volatile `works` block last. Claude Code `hooks.json` stays unchanged (user decision 2026-11-12: SessionStart hooks run in parallel there, so file order has no guaranteed effect; see Task 1 Ruling).

**Architecture:** Session-start context injection is reordered in `adapters/opencode/bank.js` and `adapters/pi/bank.ts` into the stable-to-volatile order.
Adapter arrays and tests for opencode and pi are updated in lockstep, the docs that state the order are aligned, and a two-turn smoke runs on opencode and pi.

**Spec:** `/Users/than.an/bank/work/luna-bank-framework/backlog/reorder-context-injection.md`

## Global Constraints

- Context blocks must inject in the exact order: `glossary`, `protocol`, `rules`, `skills`, `index`, `works` for full starts (`startup`, `clear`, `compact`).
- `hooks/hooks.json` is not edited: Claude Code runs SessionStart hooks in parallel (Task 1 probe), so its order is not controlled here.
- The reordering is an explicit user decision; do not cite the 2026-11-12 token probe as justification.
- Write plain dash "-", never the em dash (U+2014).
- Every sentence in Markdown files must sit on its own line.
- The entire test suite must stay green: `node --test --test-reporter=dot bin/ adapters/ tools/`.
- No new external npm dependencies; Node.js >=22.5 ESM.
- Live smoke requirement: probe at least two turns on opencode and pi before merge per `rules/HOOK_STANDARDS.md`.

## Review Focus

- Claude Code hook execution model: determine whether SessionStart hook commands run sequentially or in parallel, and record the outcome as a binding Ruling.
- Ordering parity across CLIs: ensure `adapters/opencode/bank.js` and `adapters/pi/bank.ts` match the exact sequence `glossary, protocol, rules, skills, index, works`.
- Documentation and comment drift: verify all references in `docs/map.md:53,54`, `docs/spec/memory/adapters.md:96,131`, and `adapters/pi/bank.test.mjs` are synchronized.
- Two-turn stability: ensure turn 2 in opencode and pi retains necessary context blocks without duplicates or crashes.

---

### Task 1: Probe Claude Code SessionStart Hook Execution Order

**Files:**
- Test: `/tmp/probe-claude-hook-order/.claude-plugin/plugin.json` (temporary scratch plugin)
- Test: `/tmp/probe-claude-hook-order/hooks/hooks.json` (temporary scratch plugin)

**Blocked by:** none

**Interfaces:**
- Consumes: Claude Code CLI headless execution capability (`claude -p --plugin-dir`)
- Produces: Binding Ruling on whether Claude Code preserves file order for SessionStart hook commands

- [ ] **Step 1: Set up scratch probe plugin under `/tmp`**

Create `/tmp/probe-claude-hook-order/.claude-plugin/plugin.json`:
```json
{
  "name": "probe-hook-order"
}
```

Create `/tmp/probe-claude-hook-order/hooks/hooks.json` matching the same five-group interleaved shape as the target implementation.
Configure groups with matchers `startup|clear|compact` and `startup|resume|clear|compact` interleaved.
Place six marker commands in the target order (`glossary, protocol`, `rules, skills`, `index`, `works`) with staggered delays making early markers slowest:
```json
{
  "hooks": {
    "SessionStart": [
      {
        "matcher": "startup|clear|compact",
        "hooks": [
          { "type": "command", "command": "perl -e 'select(undef,undef,undef,0.25)'; echo 'MARKER_1_GLOSSARY'" },
          { "type": "command", "command": "perl -e 'select(undef,undef,undef,0.20)'; echo 'MARKER_2_PROTOCOL'" }
        ]
      },
      {
        "matcher": "startup|resume|clear|compact",
        "hooks": [
          { "type": "command", "command": "perl -e 'select(undef,undef,undef,0.15)'; echo 'MARKER_3_RULES'" },
          { "type": "command", "command": "perl -e 'select(undef,undef,undef,0.10)'; echo 'MARKER_4_SKILLS'" }
        ]
      },
      {
        "matcher": "startup|clear|compact",
        "hooks": [
          { "type": "command", "command": "perl -e 'select(undef,undef,undef,0.05)'; echo 'MARKER_5_INDEX'" }
        ]
      },
      {
        "matcher": "startup|resume|clear|compact",
        "hooks": [
          { "type": "command", "command": "echo 'MARKER_6_WORKS'" }
        ]
      },
      {
        "matcher": "startup|resume|clear|compact",
        "hooks": [
          { "type": "command", "command": "true" }
        ]
      }
    ]
  }
}
```

- [ ] **Step 2: Run headless Claude Code probe across 3 samples**

Do not use `--bare` because `claude -p --bare` skips hooks entirely per `claude --help`.
Run the headless probe from a scratch cwd under `/tmp` with `perl -e 'alarm 120; exec @ARGV'` as time bound, outputting JSON and closing stdin `< /dev/null`:
```bash
mkdir -p /tmp/probe-claude-hook-order/scratch
cd /tmp/probe-claude-hook-order/scratch
for i in 1 2 3; do
  perl -e 'alarm 120; exec @ARGV' claude -p \
    "List only the MARKER names you received in your initial session context, in the exact order they appeared, separated by commas." \
    --output-format json \
    --model haiku \
    --plugin-dir /tmp/probe-claude-hook-order < /dev/null
done
```
Expected: Model outputs the marker sequence seen in its prompt context for each sample.

- [ ] **Step 3: Evaluate results and record Ruling**

Check whether all 3 samples show `MARKER_1_GLOSSARY, MARKER_2_PROTOCOL, MARKER_3_RULES, MARKER_4_SKILLS, MARKER_5_INDEX, MARKER_6_WORKS`.
If order varies or reflects completion time rather than declaration order:
Record Ruling:
`Ruling: Task 1: Claude Code executes SessionStart hooks concurrently and prompt context order reflects arrival time rather than file order. The file order change in hooks.json will be retained for consistency and intent, but the user must be informed that Claude Code context ordering cannot be strictly guaranteed at the harness level.`
If order is strictly preserved:
Record Ruling:
`Ruling: Task 1: Claude Code preserves hook command declaration order in SessionStart context injection.`

- [ ] **Step 4: Clean up scratch directory**

Run:
```bash
rm -rf /tmp/probe-claude-hook-order
```
Expected: PASS (directory removed).

---

### Task 3: Reorder Context Injection in `adapters/opencode/bank.js` and Update Tests

**Files:**
- Modify: `adapters/opencode/bank.js:3,97`
- Test: `adapters/opencode/bank.test.mjs:29-31,81-87,90-98`

**Interfaces:**
- Consumes: Reordered context specification
- Produces: Updated `names` execution array in `adapters/opencode/bank.js` and passing test suite

- [ ] **Step 1: Add project-skill test fixture in `adapters/opencode/bank.test.mjs`**

Per `bin/feature/context.mjs:152-162`, `skillsOutput(proj)` returns empty unless project skills exist under `<bank>/skills/<proj>/<name>/SKILL.md` with non-empty frontmatter `description:`.
In `adapters/opencode/bank.test.mjs:29-31`, staged fixtures currently create rules, backlog, and knowledge, but no project skill for repo `p4`.
Open `adapters/opencode/bank.test.mjs:30` and add a project-skill fixture right after the knowledge fixture:
```javascript
put('skills/p4/sk1/SKILL.md', '---\nname: sk1\ndescription: P4 test skill description\nsource: test:1\ncreated: 2026-01-01\n---\nbody\n');
```
This ensures `# SKILLS:` is populated in the rendered system prompt.

- [ ] **Step 2: Update existing `works` ordering test in `adapters/opencode/bank.test.mjs:81-87`**

In `adapters/opencode/bank.test.mjs:81-87`, line 86 currently asserts that `works` comes before `INDEX:` (`assert.ok(out.indexOf(W) < out.indexOf('# INDEX:'));`).
Update the test title and assertion to match the new order where `works` follows `INDEX:`:
```javascript
test('system prompt: works heading once, after the rules part, after INDEX; cached between', async () => {
  process.env.MEMORY_BANK = bank;
  const p = await load(), W = '# Bank works';
  const out = await p.system('sw1');
  assert.equal(count(out, W), 1); assert.match(out, /STATE P4/);
  assert.ok(out.indexOf('# Bank rules') < out.indexOf(W)); assert.ok(out.indexOf('# INDEX:') < out.indexOf(W));
  assert.equal(count(await p.system('sw1'), W), 1); // cached text pushed once per call, not accumulated
});
```

- [ ] **Step 3: Add explicit full-order test in `adapters/opencode/bank.test.mjs`**

Add an explicit test verifying all six sections in sequence:
```javascript
test('system prompt: context sections inject in exact order glossary, protocol, rules, skills, index, works', async () => {
  process.env.MEMORY_BANK = bank;
  const p = await load();
  const G = '# Bank glossary', H = '# Memory bank protocol';
  const out = await p.system('sg-order');
  const posG = out.indexOf(G);
  const posH = out.indexOf(H);
  const posR = out.indexOf('GLOBAL RULE');
  const posS = out.indexOf('# SKILLS:');
  const posI = out.indexOf('# INDEX:');
  const posW = out.indexOf('# Bank works');
  assert.ok(posG >= 0, 'glossary present');
  assert.ok(posH > posG, 'protocol after glossary');
  assert.ok(posR > posH, 'rules after protocol');
  assert.ok(posS > posR, 'skills after rules');
  assert.ok(posI > posS, 'index after skills');
  assert.ok(posW > posI, 'works after index');
});
```

- [ ] **Step 4: Run tests, expect FAIL**

Run:
```bash
node --test adapters/opencode/bank.test.mjs
```
Expected: FAIL on ordering assertions because `adapters/opencode/bank.js:97` currently places `works` before `index` and `skills`.

- [ ] **Step 5: Update `adapters/opencode/bank.js`**

Update line 3 comment:
```javascript
// Same script as Claude Code: glossary + protocol (once, first) + rules (incl. global) + skills + INDEX + works go into the system prompt. A child (worker) session, or a session in a process marked by `dispatched()` (Orca dispatch), gets the subagent group: `context subagent`.
```

Update line 97:
```javascript
const names = ['glossary', 'protocol', 'rules', 'skills', 'index', 'works'];
```

- [ ] **Step 6: Run tests, expect PASS**

Run:
```bash
node --test adapters/opencode/bank.test.mjs
```
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add adapters/opencode/bank.js adapters/opencode/bank.test.mjs
git commit -m "feat(opencode): reorder session context injection to put works last"
```

---

### Task 4: Reorder Context Injection in `adapters/pi/bank.ts` and Update Tests

**Files:**
- Modify: `adapters/pi/bank.ts:178`
- Test: `adapters/pi/bank.test.mjs:47-54`

**Interfaces:**
- Consumes: Reordered context specification
- Produces: Updated `parts` execution array in `adapters/pi/bank.ts`

- [ ] **Step 1: Write the failing test in `adapters/pi/bank.test.mjs`**

Update lines 47-54 of `adapters/pi/bank.test.mjs`:
```typescript
test('first run appends glossary, protocol, rules, skills, index, works to the system prompt', { skip: !canTs }, async () => {
  const h = await setup(cannedExec());
  const res = await h.run('s-order');
  const tail = ['# Bank glossary', '# Memory bank protocol', 'GLOBAL RULE', '# SKILLS:', '# INDEX:', 'WORKS'].join('\n\n');
  assert.ok(res.systemPrompt.startsWith('BASE\n\n'));
  assert.ok(res.systemPrompt.endsWith(tail), 'prompt must end with the six sections in order');
  assert.deepEqual(h.calls.map(c => c.args[2]), ['glossary', 'protocol', 'rules', 'skills', 'index', 'works']);
});
```

- [ ] **Step 2: Run it, expect FAIL**

Run:
```bash
node --test adapters/pi/bank.test.mjs
```
Expected: FAIL with `AssertionError: prompt must end with the six sections in order` and calls mismatch.

- [ ] **Step 3: Update `adapters/pi/bank.ts`**

Update line 178 in `adapters/pi/bank.ts`:
```typescript
      const parts = child
        ? [['context', 'subagent', '--cli', 'pi']]
        : [['context', 'glossary'], ['context', 'protocol'], ['context', 'rules', '--global'], ['context', 'skills'], ['context', 'index'], ['context', 'works']];
```

- [ ] **Step 4: Run it, expect PASS**

Run:
```bash
node --test adapters/pi/bank.test.mjs
```
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add adapters/pi/bank.ts adapters/pi/bank.test.mjs
git commit -m "feat(pi): reorder session context injection to put works last"
```

---

### Task 5: Align Comments, Sizing Logic, and Reference Documentation

**Files:**
- Modify: `adapters/pi/bank.test.mjs:21`
- Modify: `bin/feature/check.mjs:204,209`
- Modify: `bin/feature/check.test.mjs:500`
- Modify: `bin/feature/serve.test.mjs:326`
- Modify: `docs/map.md:53,54`
- Modify: `docs/spec/memory/adapters.md:96,131`
- Test: `bin/feature/check.test.mjs`, `bin/feature/serve.test.mjs`, `bin/bank-cli.test.mjs`

**Blocked by:** Task 3, Task 4

**Interfaces:**
- Consumes: Code and test changes from Tasks 3 and 4
- Produces: Fully synchronized documentation, comments, and size formulas

- [ ] **Step 1: Update `adapters/pi/bank.test.mjs:21` helper comment**

In `adapters/pi/bank.test.mjs:21`:
Update helper comment from:
`// Fake pi: records pi.on registrations; pi.exec stub answers per subcommand (args[2] = 'glossary'|'protocol'|'rules'|'works'|'index'|'skills').`
to:
`// Fake pi: records pi.on registrations; pi.exec stub answers per subcommand (args[2] = 'glossary'|'protocol'|'rules'|'skills'|'index'|'works').`

- [ ] **Step 2: Update `bin/feature/check.mjs` and related test helpers**

In `bin/feature/check.mjs:204`:
Update comment from `plain rules + works + index + skills` to `plain rules + skills + index + works`.
In `bin/feature/check.mjs:209`:
Update session sum term order:
`const session = shared.glossary + shared.protocol + gn + gd + parts.rules + parts.skills + parts.index + parts.works;`
In `bin/feature/check.test.mjs:500` and `bin/feature/serve.test.mjs:326`:
Align sum helper term order:
`const sum = (d, s) => d.shared.glossary + d.shared.protocol + d.shared.globalRules + d.shared.globalSkills + s.parts.rules + s.parts.skills + s.parts.index + s.parts.works;`

- [ ] **Step 3: Update `docs/map.md`**

In `docs/map.md:53`:
Update opencode context injection order to `context glossary, context protocol, context rules --global, context skills, context index and context works`.
In `docs/map.md:54`:
Update pi context injection order to `context glossary, context protocol, context rules --global, context skills, context index and context works`.

- [ ] **Step 4: Update `docs/spec/memory/adapters.md`**

In line 96 (opencode):
Update order to `context glossary + context protocol + context rules --global + context skills + context index + context works`.
In line 131 (pi):
Update order to `(glossary + protocol + rules --global + skills + index + works)`.

- [ ] **Step 5: Run full test suite and bank check**

Run:
```bash
node --test --test-reporter=dot bin/ adapters/ tools/
node bin/bank.mjs check
```
Expected: PASS (all tests pass, bank check reports ok).

- [ ] **Step 6: Commit**

```bash
git add adapters/pi/bank.test.mjs bin/feature/check.mjs bin/feature/check.test.mjs bin/feature/serve.test.mjs docs/map.md docs/spec/memory/adapters.md
git commit -m "docs: align documentation, comments, and parity diagrams with reordered context injection"
```

---

### Task 6: Two-Turn Smoke Verification on Opencode and Pi

**Files:**
- Test: Scratch directories under `/tmp`

**Blocked by:** Task 5

**Interfaces:**
- Consumes: Green codebase with updated adapters
- Produces: Verification evidence showing context blocks present on turn 2 across opencode and pi

- [ ] **Step 1: Execute live two-turn smoke on opencode**

Per the `run-opencode-headless` skill, close stdin (`< /dev/null`), bound the run time, use `--standalone` with scratch config, and specify a 9router model.

Create scratch config:
```bash
export XDG_CONFIG_HOME="/tmp/opencode-smoke-cfg-$$-$(date +%s)"
mkdir -p "$XDG_CONFIG_HOME/opencode"
```

Turn 1:
```bash
perl -e 'alarm 200; exec @ARGV' opencode run \
  --standalone \
  -m 9router/role-fast \
  --format json \
  --auto \
  "Confirm your memory bank context blocks. List their titles." < /dev/null > /tmp/opencode-t1.json
```
Extract `sessionID` from `/tmp/opencode-t1.json`.

Turn 2 (continuing session with `-s`):
```bash
perl -e 'alarm 200; exec @ARGV' opencode run \
  --standalone \
  -m 9router/role-fast \
  --format json \
  --auto \
  -s "$SES_ID" \
  "Confirm whether the works block is still present at the end of the context blocks." < /dev/null > /tmp/opencode-t2.json
```
Expected: Both turns exit 0; turn 2 confirms that context blocks are present and session continuity is preserved.

Clean up:
```bash
rm -rf "$XDG_CONFIG_HOME" /tmp/opencode-t1.json /tmp/opencode-t2.json
```

- [ ] **Step 2: Execute two-turn smoke on pi**

Per `docs/spec/memory/adapters.md:115-136` (pi section) and `docs/research/cli-effect-parity/pi.md:6`, pi loads extensions via absolute path `-e <abs_path>` and runs headless via `pi --provider 9router --model cc/claude-haiku-5-5 -p`.
In pi, `before_agent_start` runs context commands on the first run per session, caching the rendered prompt and appending it to `systemPrompt` on subsequent runs within the session.

Attempt live headless execution:
```bash
export BANK_FRAMEWORK="/Users/than.an/workspace/luna-bank-framework/.worktrees/reorder-context-injection-1112"
export PI_SESSION_DIR="/tmp/pi-smoke-session-$$"
mkdir -p "$PI_SESSION_DIR"
cd /tmp
perl -e 'alarm 120; exec @ARGV' pi \
  --provider 9router \
  --model cc/claude-haiku-5-5 \
  -ne -p --mode json \
  --session-dir "$PI_SESSION_DIR" \
  --session-id "smoke-pi-session-1" \
  -e "/Users/than.an/workspace/luna-bank-framework/.worktrees/reorder-context-injection-1112/adapters/pi/bank.ts" \
  "State the memory bank context blocks present in your prompt in order." < /dev/null > /tmp/pi-t1.txt
```

Turn 2 (continuing session with `-c`):
```bash
perl -e 'alarm 120; exec @ARGV' pi \
  --provider 9router \
  --model cc/claude-haiku-5-5 \
  -ne -p --mode json \
  --session-dir "$PI_SESSION_DIR" \
  --session-id "smoke-pi-session-1" \
  -c \
  -e "/Users/than.an/workspace/luna-bank-framework/.worktrees/reorder-context-injection-1112/adapters/pi/bank.ts" \
  "Confirm whether the works block is still present at the end of the context blocks." < /dev/null > /tmp/pi-t2.txt
```

If live headless execution cannot run in this environment, use the explicit fallback:
Replay through the adapter test harness (`adapters/pi/bank.test.mjs` setup harness) with two consecutive `run` calls on the same session ID:
```javascript
const h = await setup(cannedExec());
const turn1 = await h.run('pi-smoke-sid');
assert.ok(turn1.systemPrompt.endsWith(['# Bank glossary', '# Memory bank protocol', 'GLOBAL RULE', '# SKILLS:', '# INDEX:', 'WORKS'].join('\n\n')));
const turn2 = await h.run('pi-smoke-sid');
assert.ok(turn2.systemPrompt.endsWith(['# Bank glossary', '# Memory bank protocol', 'GLOBAL RULE', '# SKILLS:', '# INDEX:', 'WORKS'].join('\n\n')));
```
Record the outcome as a Ruling for user acceptance:
`Ruling: Task 6: pi smoke verification executed via live CLI (or adapter test harness two-turn replay fallback if live execution is unavailable in this environment), accepted by user.`

Clean up:
```bash
rm -rf "$PI_SESSION_DIR" /tmp/pi-t1.txt /tmp/pi-t2.txt
```

- [ ] **Step 3: Document smoke findings**

Record the smoke test outputs, session IDs, and rulings in the execution ledger.
Ensure no regressions or unexpected error logs were produced across opencode and pi.
