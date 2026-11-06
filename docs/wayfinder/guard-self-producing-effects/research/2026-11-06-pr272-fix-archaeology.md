# PR 272 fix effect and opencode after-tool route: archaeology

Date: 2026-11-06. Ticket: 01 of the guard-self-producing-effects map. Read-only findings; all shas shown with `git show`.

## 1. What PR 272 was

PR 272 (`pull-main-bank-guard-1105`, closed unmerged) moved `pull-main` from a framework PostToolUse hook + ad-hoc adapter spawns to a bank guard `global/pull-main`: `event: after-tool`, `effect: fix`, `cli: [claude, opencode, pi]` (PR 272 body, `gh-axi pr view 272 --full`). The guard declaration as it lived in the bank (retired copy, `guards/global/.removed/pull-main/816e2324/GUARD.md`) carried:

```yaml
event: after-tool
effect: fix
command: node "${BANK_FRAMEWORK:-...}/bin/bank.mjs" pull-main --now
match-tool: Bash
match-command: (?:^|[;&|])\s*(?:gh|gh-axi)\s+pr\s+merge\b
cli: [claude, opencode, pi]
```

**Path-less, no `match-path`.** The original fix effect required `paths` (`match-path`): `if (!Array.isArray(paths) || paths.length === 0) return { result: 'failed', digest: '', detail: 'no-paths' }` (old `bin/feature/guard-effect-fix.mjs`, shown in the diff of commit `f71786e`). `f71786e` ("feat(guard): allow path-less fix effect and return stdout message", 2026-11-05 08:24) made paths optional and added stdout capture. There was no `check.mjs` on this guard: it fired purely on frontmatter matchers (`match-tool`, `match-command`).

## 2. What the engine ran, sync or detached

`bin/feature/guard-effect-fix.mjs` (final state on branch `pull-main-bank-guard-1105`, head `9580710`) ran the command via `spawn('/bin/sh', ['-c', command], { cwd, detached: true, stdio: ['ignore', 'pipe', 'ignore'] })`:

- **Detached process group** (`detached: true`, pid tracked in `activeGroups`) so the timeout can `kill(-pid, 'SIGKILL')` the whole group (`8fb8bb6` introduced group tracking; `885f4ab` killed the group on timeout).
- **Awaited, not fire-and-forget**: the dispatcher's `act()` awaited `mod.default(f, ...)` under the remaining `DISPATCH_TIMEOUT_MS` budget, capped by `BANK_GUARD_FIX_TIMEOUT_MS` (default 3000 ms) (`bin/feature/guard-dispatch.mjs` `flow`/`act`, commits `f71786e`, `885f4ab`). The command had to finish inside the hook lifecycle.
- **stdout captured** into a buffer capped at `BANK_GUARD_FIX_STDOUT_CAP` (2000 chars), with a 100 ms grace (`BANK_GUARD_FIX_GRACE_MS`) after the direct child's exit so a detached grandchild holding the pipe could flush.
- **The actual git pull was a second-level detach**: `bank pull-main --now` (the guard's `command`) probed the main checkout synchronously and spawned the `git pull` itself `detached: true` with ignored stdio (`bin/feature/pull-main.mjs:41-48` on the branch). So the hook waited only for the probes, not the network pull.

## 3. What result `ran` recorded

Before `f71786e`, fix verified its work by hashing the declared paths before/after and recording `changed` / `unchanged` / `failed` (`digestOf` fingerprinting, introduced in `fa3eccd`). Path-less fixes have no digest, so `f71786e` added `ran` to `SIGNAL_RESULTS` (`bin/entity/guard-signal.mjs:11` on the branch) and `perform` returned `{ result: 'ran', digest: '', ...message }` for path-less fixes. The dispatcher recorded it as a normal `fire` signal with `effect: 'fix', result: 'ran'` (`bin/feature/guard-dispatch.mjs` `act`: `const result = ['changed', 'unchanged', 'ran', 'failed'].includes(out?.result) ? { result: out.result } : {}`). PR 272's evidence: `guard show pull-main` → `runs=16 fires=6 ... ran=6 failed=0` (PR 272 body). "Not asked, but done" in the PR body attributes the `ran` addition to the coordinator during implementer blocker triage.

## 4. Where the fix stdout went, per CLI

The dispatcher wrapped fix stdout as a synthetic inject fire: `fixMessages = acted.filter(({f, out}) => f.effect === 'fix' && out?.message ...) .map(... => ({ id, effect: 'inject', message: out.message.trim(), version, drained: true }))`, then composed it into the reply (`bin/feature/guard-dispatch.mjs` `flow`, commit `f71786e`; later scoped by `f5a2aab` "fix message only for path-less fixes").

- **claude**: `hooks/hooks.json:129` ran `guard run after-tool --cli claude` on PostToolUse; `composeReply` put the fix message lines into `additionalContext` of the canonical Claude Code hook JSON (`bin/feature/guard-reply.mjs` `composeReply` on the branch: `reply = hookOut(event, { ...(lines && { additionalContext: lines }), ...fields })`; after-tool SUPPORT `['block', 'inject', 'replace']`). Live smoke: "additionalContext returned `pull-main: pulling main in the main checkout ... in the background`" (PR 272 body).
- **pi**: `adapters/pi/bank.ts` `tool_result` handler ran `guard run after-tool --cli pi` and appended `v.context` as one extra text block in the returned content (branch source, `:227-238`). So the fix stdout reached the model appended to the tool result.
- **opencode**: the route delivered nothing to the model (next section).

## 5. The opencode after-tool route

Added by `a8ed895` ("feat(guard): route after-tool fix on opencode and pi", 2026-11-05 08:36), final wording `9580710`. `adapters/opencode/bank.js` `execute.after` hook (branch state, `:106-116`):

```js
await ctx.tool.hook('execute.after', async e => {
  try {
    const cwd = await dir(e.sessionID);
    const tool = canonTool(e.tool), input = e.input ?? {};
    const guardOut = await bank(cwd, { hook_event_name: 'PostToolUse', session_id: e.sessionID, cwd, tool_name: tool, tool_input: canonInput(input), tool_response: String(e.result) }, 'guard', 'run', 'after-tool', '--cli', 'opencode');
    const v = verdictOf(guardOut);
    if (v.systemMessage) console.error(v.systemMessage);
  } catch (err) { console.error('bank: guard:', err.message); }
  ... // then the old direct pull-main spawn
});
```

**How the reply was (not) delivered**: `await bank(...)` ran synchronously inside the hook (subject to the adapter timeout), then `verdictOf` picked the verdict; only `v.systemMessage` (the first recorded error) went to stderr via `console.error`. The fix message itself arrived in the verdict as `context`/`additionalContext` — and the adapter dropped it: "A fix message (additionalContext) is dropped: opencode has no channel to the model. systemMessage (first error) goes to stderr" (`9580710` comment, `adapters/opencode/bank.js:106`). The guard still fired and the command still ran; only the note was lost. The route was marked "routed (live probe pending, UNVERIFIED)" in `docs/spec/memory/guards.md` Moment-by-effect table and `bin/entity/guard-lint.mjs` PATHS (`a8ed895`): opencode `after-tool: 'fix'`, pi `after-tool: 'fix relay'`.

## 6. The disabling change and the recorded reason

**Disabled by PR 291** (`refactor(guard): engine boundary per 2026-11-06 proposal`, merged 2026-11-06 16:39), implementing the approved proposal `docs/proposals/2026-11-06-guard-boundary-and-effect-model.md`:

- §5 item 4: "**PR 272 (`pull-main`):** Close without merging. Drop path-less fix and `ran` result mechanics. Re-implement `pull-main` as `inject`/`block`." (proposal `:104-106`; map `docs/wayfinder/guard-boundary/map.md:71-72`).
- §3.2: "`fix` is completely dropped: No background child processes, no hash diffing, no engine-side file modifications... The constant `SILENT_EFFECTS` and the fix execution module (`bin/feature/guard-effect-fix.mjs`) are removed."
- §1 records why: "The `fix` effect required child process execution, SHA256 file hashing (`digestOf`), overlap detection (`fixOverlaps`), and time-budgeting inside hook lifecycles. It produced race conditions, hidden environment mutations, and silent failures." And: silent background execution "violated the fundamental principle that guards must give synchronous feedback before the agent's next step" (guard condition 3).

Mechanically, PR 291's commit `7233b88` created `bin/entity/guard-effects.mjs` with `export const DISABLED_EFFECTS = ['ask', 'continue', 'replace', 'rewrite', 'snapshot', 'fix']` (`bin/entity/guard-effects.mjs:43` on main) and deleted `guard-effect-fix.*`; `231687d` made `guard-dispatch.mjs` record a quiet `error` `disabled-effect:fix` for any guard declaring it (`bin/feature/guard-dispatch.mjs:51`). The opencode after-tool route and the PATHS `after-tool: 'fix'` cell went with them: main's PATHS has opencode only `before-tool: 'block'` (`bin/entity/guard-effects.mjs:16-17`), and `c696ac0` (PR 294, 2026-11-06) removed the whole `execute.after` guard call from `adapters/opencode/bank.js` along with the detached pull-main machinery ("no detached children"). `a66fbb4` (PR 293) then dropped the dead `command`/`paths`/`rewrite` fields from `fireOf` ("the disabled effects that consumed them were removed in PR 291 and no reader of these fields remains").

Two recorded side notes (bank log `2026-11-06-1740-guard-engine-refactor-orchestrate.md`): PR 272 was "closed unmerged per proposal line 105 (nothing to migrate; pull-main retired)", and the live `pull-main` guard was "retired on 2026-11-06 by user order, class not-expected, instead of migrating to inject/block" (`guards/global/.removed/pull-main/removed.jsonl`: "user ordered removal on 2026-11-06; behaviour retired instead of migrating to inject/block"). The replacement inject guard (`guards/global/pull-main/GUARD.md`, `effect: inject`, `cli: [claude, pi]`) was re-added later the same day by PR 294; opencode is not targeted because "opencode has no after-tool channel".

## 7. Could / could not establish

- Established: all code excerpts above are from the actual branch `pull-main-bank-guard-1105` (head `9580710`) and merged commits on main; PR bodies from `gh-axi pr view 272/291 --full`; the retired guard declaration from the bank's `.removed/` copy.
- Not established from code: a live opencode run of the after-tool route — it was marked UNVERIFIED ("live probe pending") in the spec and tests at the time (`a8ed895` test header), and the recorded fixture `hook.tool.execute.after.json` it would have used was deleted by PR 294 (`c696ac0`). Whether the route was ever exercised on a real opencode session is not recorded anywhere I found; the bank logs of 2026-11-05 would be the place, and the guard's 6 `ran` fires are not per-CLI attributable from the surviving signals summary.
