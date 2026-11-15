# Guard Engine v2 Level-1 Plan (rerun draft)

> DRAFT held here because plan mode blocked the Write to `/Users/than.an/bank/docs/reports/2026-11-07-guard-engine-v2-level-1-rerun-plan.md`.
> On go-ahead, copy each section below to that path, one Write call per section, in order.
> Run under /orchestrate.

**Goal:** The guard engine is reworked in place so block at prompt-submit, before-tool, pre-compact and inject at prompt-submit, after-tool behave alike on Claude Code, opencode and pi, with the tool-call cap converted to two guards and a live smoke passing, in one PR.

**Architecture:** One `CELLS` map in `bin/entity/guard.mjs` owns which (moment, effect) pairs exist; the dispatcher, reply composer and lint read it, and the three adapters only route its five cells.
The management commands, `.removed/` storage, inject queue, coverage and the `parent`, `false-positive`, `cli` fields are deleted.
Slices are stages of one branch; each leaves the suite green.

**Spec:** `/Users/than.an/workspace/luna-bank-framework/.worktrees/l1-rerun-1107/docs/proposals/2026-11-06-guard-engine-v2.md` (approved 2026-11-06; cited below as `proposal:<lines>`).

Delivery: one PR

## Global Constraints

Every slice implicitly includes this section.

- One PR, one branch, one worktree; one commit per task; merge `origin/main` into the branch often (proposal:103).
- Moment names stay `prompt-submit`, `before-tool`, `after-tool`, `pre-compact`; `turn-end` is removed (proposal:42-44).
- `EFFECTS = ['block','inject']`; one effect per guard (proposal:33, 51).
- opencode pre-compact block is not routed; the opencode `permission.hook('evaluate')` deny backstop stays, minus its `ask` arm (proposal:30, 113).
- The cap table lives inside the cap guards' `check.mjs`, never in `bin/feature/` (user ruling 2026-11-06).
- Test command: `node --test --test-reporter=dot bin/ adapters/ tools/`; it is green at the end of every task.
- A task that adds or deletes a file under `bin/` also updates `docs/map.md` and runs `node tools/module-catalog.mjs` in the same commit: `tools/module-catalog.test.mjs` ("committed spec lists exactly the modules on disk") and `bin/map.test.mjs` (paths in `docs/map.md` must exist) fail otherwise.
- Adapters never import `bin/`; they spawn `bin/bank.mjs` (`rules/CODING_STANDARDS.md:16`).
- Hot-path commands import nothing cold (`rules/CODING_STANDARDS.md:15`).
- Adapter tests replay payloads recorded from the real CLI with `BANK_DUMP_EVENTS`, never hand-built ones (`rules/CODING_STANDARDS.md:17`).
- `verdictOf` in `adapters/opencode/bank.js` and in `adapters/pi/bank.ts` stay identical (comment at `adapters/opencode/bank.js:23`).
- Live smoke before merge, on worktree code (proposal:107): two turns per CLI on all five cells (four on opencode), throwaway guards in a temp bank plus a copy of `pull-main` in the new format.
  Required cases: block and inject firing on the same prompt-submit; one failing tool call that must not fire an after-tool guard.
- Plain "-", never the em dash; one full sentence per line in Markdown.

## Review Focus

Failure modes the proposal implies; each line has its test in the slice named.

- A stale Claude plugin cache still calls `guard run turn-end --cli claude`: exits 0, no output (slice 2, dispatcher test; proposal:44, 56).
- A stale Claude plugin cache still calls `guard run turn-end`: the existing `Stop` `context-check` entry must keep working after the `guard run turn-end` entry goes (slice 3; proposal:93).
- opencode skips after-tool inject for a failed tool, so `pull-main` does not remind after a failed `gh pr merge` (slice 4; proposal:97-98).
- pi `tool_result` with `isError: true` does not fire an after-tool guard (slice 5; proposal:97).
- Block and inject firing on one prompt-submit give one reply: block wins, inject folds into the reason, each line prefixed with its guard id (slice 2 reply test; slice 8 smoke; proposal:57, 107).
- Old `pending` and `delivered` signal records do not break `list` and `show` (slice 2; proposal:77).
- `UNROUTED` drifts from the opencode adapter: a test asserts the adapter has no `pre-compact` guard call (slice 4; proposal:37).
- A pi session without a UI (`-p`) drops the failure notice silently: a recorded limit, the signal still records the error (slice 5; proposal:59).
- A cap counter keyed by `agent_id` collides or resets when the CLI sends no `agent_id` (slice 6; proposal:126, Returned question 2).

## Slices

Work order follows proposal:105 (engine, Claude Code, opencode, pi); `Blocked by` lists only real edges.
Paths below are in `/Users/than.an/workspace/luna-bank-framework/.worktrees/l1-rerun-1107` terms; the checkout has no `CELLS`, `UNROUTED` or `tools/tool-call-cap-guard/` yet (verified by grep).

1. **Management out** - true after merge: `bank guard` has only `run`, `list`, `show`; `guard-add`, `guard-edit`, `guard-remove`, `guard-removed`, `guard-write` and their tests are gone; `witnessProblem` lives in `bin/entity/guard-lint.mjs`; `bank check` runs witness shape and a secrets scan of fixture `.json` and `check.mjs` inside `checkData()`, and a fixture rerun (`runFixtures`) only from `bin/cmd/check.mjs`; `guard list` and `show` print no coverage, `parent:` or `false-positive:`.
   Spec: `proposal:62-72`, `proposal:109-114`
   Estimate: 6 tasks (delete add/edit/remove with registry and `bin/cmd/guard.mjs` lines; move `witnessProblem` into the lint; secrets scan in `checkData()`; fixture rerun step in `bin/cmd/check.mjs`; trim `guard-view.mjs` and `guard-list.mjs`; trim `guard-show.mjs`)
   Blocked by: none

2. **Engine core** - true after merge: `bin/entity/guard.mjs` exports `CELLS`, `EFFECTS = ['block','inject']` and `UNROUTED`; `guard-effects.mjs` and `guard-inject-queue.mjs` are gone; lint errors on a pair outside `CELLS` and no longer requires `parent` or reads `cli`; the dispatcher skips an off-cell pair with an `error` signal, has no queue drain, and answers `turn-end` with exit 0 and no output; the reply composes block over inject, id-prefixed, from `CELLS`; signal kinds are `run`, `fire`, `error`, `dispatcher` with old `pending` and `delivered` records tolerated; `bank check` warns for a guard on an `UNROUTED` cell and `dispatcherAbsence` has no `cli` filter.
   Spec: `proposal:33-37`, `proposal:42-58`, `proposal:73-79`, `proposal:110-111`
   Estimate: 7 tasks (`CELLS`/`UNROUTED`; lint; reply; check.mjs contract without `effect?` and `rewrite?`; dispatcher; signals and orphaned queue files; `bank check` `UNROUTED` warn and `dispatcherAbsence`)
   Blocked by: Management out (shared files `bin/entity/guard-lint.mjs` and `bin/entity/guard-view.mjs`: slice 1 trims both, slice 2 changes the lint that `guard-view.mjs` imports `effectPath` from)

3. **Claude Code on the engine** - true after merge: `hooks/hooks.json` has no `guard run turn-end` entry and its `Stop` `context-check` entry stays; a two-turn live smoke passes on all five cells on Claude Code from worktree code.
   Spec: `proposal:93`, `proposal:107-108`, `proposal:83-89`
   Estimate: 2 tasks (`hooks.json` edit with a test that no hook names `turn-end`; Claude smoke, which also builds the smoke bank, see Returned question 7)
   Blocked by: Engine core (seam: Hook reply)

4. **opencode on the engine** - true after merge: `adapters/opencode/bank.js` routes prompt-submit block (throw in `session.hook('prompt')`) and inject (append to `e.prompt.text`), after-tool inject (push `{type:'text'}` to `e.result.content`, skipped on an error result), keeps the async before-tool route and the `permission.hook('evaluate')` deny backstop with no `ask` arm; it has no `pre-compact` guard call, asserted against `UNROUTED`; a two-turn smoke passes on four cells.
   Spec: `proposal:85-97`, `proposal:112-113`, `proposal:35-37`
   Estimate: 6 tasks (probe failed-tool `execute.after` and settle the smoke method, both open as Returned questions 6 and 7; prompt route; after-tool route; remove `ask`; `UNROUTED` drift test; smoke)
   Blocked by: Engine core (seams: Hook reply, Cells and limits), Claude Code on the engine (the smoke bank it builds)

5. **pi on the engine** - true after merge: `adapters/pi/bank.ts` has no `ask` verdict or `tool_call` `ask` branch and no `agent_before_settle` handler; `tool_result` skips `isError` results; pre-compact on `overflow` stays unrouted; a two-turn smoke passes on all five cells.
   Spec: `proposal:85-97`, `proposal:112`, `proposal:31`
   Estimate: 4 tasks (remove `ask`; remove `agent_before_settle`; `isError` skip; smoke)
   Blocked by: Engine core (seam: Hook reply), Claude Code on the engine (the smoke bank it builds)

6. **Tool-call cap as two guards** - true after merge: a `before-tool` guard blocks at the cap and an `after-tool` guard injects a warning at 80 percent, one effect each, each counting in its own `ctx.state.dir` by `agent_id`, with the cap table inside the guards' `check.mjs`; opencode child sessions send `agent_id`; `feat-tool-call-cap-guard` is rewritten on the five cells.
   Spec: `proposal:124-127`, `proposal:49-50`
   Estimate: 4 tasks (before-tool block guard; after-tool warn guard; opencode child-session `agent_id` in `adapters/opencode/bank.js`; rewrite backlog item) - NOT plannable at level 2 until the proposal answers Returned questions 1 to 5 and 8
   Blocked by: Engine core (seam: Check contract), opencode on the engine (`adapters/opencode/bank.js`, both edit it)

7. **Docs and catalog** - true after merge: `protocol/guard.md`, `protocol/protocol.md:47`, `docs/spec/memory/guards.md`, `docs/spec/memory/adapters.md` and `docs/map.md` describe the v2 engine and its recorded limits; ADR `docs/adr/0032-memory-bank.md` status line cites the proposal; `node tools/module-catalog.mjs` leaves no diff.
   Spec: `proposal:115-120`, `proposal:5`
   Estimate: 3 tasks (protocol files; spec files; ADR status line and final catalog check)
   Blocked by: Engine core (`docs/map.md` and `docs/overview/specs/09-module-catalog.json`: slices 1 and 2 edit both files too)

8. **Merge gate** - true after merge: the full live smoke of `proposal:107` has passed on worktree code on all three CLIs with the cap included, and `origin/main` is merged into the branch; the after-merge steps of `proposal:115-119` are left for the user, they edit the bank not the branch.
   Spec: `proposal:107-108`, `proposal:115-119`
   Estimate: 2 tasks (cross-CLI smoke cases: block and inject on one prompt-submit, one failing tool call; cap smoke on Claude Code and opencode)
   Blocked by: Tool-call cap as two guards (its guards are smoke inputs; it already follows opencode and Claude Code), pi on the engine (its adapter is smoked here)

## Seams

| Name | Signature or shape | Produced by | Consumed by |
|-|-|-|-|
| Cells and limits | `CELLS = {'prompt-submit':['block','inject'],'before-tool':['block'],'after-tool':['inject'],'pre-compact':['block']}`, `EFFECTS = ['block','inject']`, `UNROUTED = [{cli:'opencode', moment:'pre-compact', effect:'block'}]`, all exported from `bin/entity/guard.mjs` (`proposal:33-35`) | Engine core | opencode, Docs and catalog |
| Hook reply | stdout of `bank guard run <moment> --cli <claude\|opencode\|pi>` with Claude Code hook JSON on stdin: block at prompt-submit and pre-compact `{decision:'block', reason}`; block at before-tool `{hookSpecificOutput:{hookEventName:'PreToolUse', permissionDecision:'deny', permissionDecisionReason}}`; inject `{hookSpecificOutput:{hookEventName, additionalContext}}`; plus an optional top-level `systemMessage`; every line prefixed `<guard id>: `; an unknown moment exits 0 with no output (`proposal:45`, `proposal:55-59`; today's shapes in `bin/feature/guard-reply.mjs`) | Engine core | Claude Code, opencode, pi |
| Check contract | `check.mjs` default export `(event, ctx) => boolean \| {fire: boolean, detail?: string}`; `ctx.state.dir` is the guard's state dir; the event passed to the check and to signals carries `agent_id` when the CLI sends it (`proposal:49-50`) | Engine core | Tool-call cap |
| Check entry points | `witnessProblem(source: string \| string[]) => string` exported from `bin/entity/guard-lint.mjs`; `checkData()` in `bin/feature/check.mjs` stays synchronous and gains witness shape and the secrets scan; `runFixtures(guard) => Promise<{pass: boolean, failed: string[]}>` in `bin/feature/guard-check.mjs`, called only from `bin/cmd/check.mjs` (`proposal:66-67`) | Management out | Engine core, Tool-call cap |
| Smoke bank | a temp bank holding throwaway guards for the five cells and a copy of `pull-main` with no `cli` and no `parent` (`proposal:107`); location and builder fixed by the Claude Code slice plan and bound by a `Ruling:` (Returned question 7) | Claude Code on the engine | opencode, pi, Merge gate |

## Returned to the proposal

The skill stops a line that needs a design choice or a fact with no evidence.
Slice 6 (cap) and the opencode probe lines are drafted on the proposal's words only; each question below must be answered in the proposal before that slice gets a level-2 plan.
No decision is asked of the user in this file beyond the proposal edits.

1. **Where the cap guards live and how they are installed.**
   Concerns `proposal:64` (add/edit/remove deleted), `proposal:124-127` (cap fits as two guards), `CLAUDE.md` Purpose (this repo never holds bank data).
   Evidence lacked: guards are `GUARD.md` folders under `$MEMORY_BANK/guards/`; the checkout has no `tools/tool-call-cap-guard/` (the backlog item names it) and no installer once `guard add --file` is gone, so no file path in the PR can be a live guard.
2. **Cap table, threshold and counters.**
   Concerns `proposal:124-127`.
   Evidence lacked: the proposal gives only "the cap", "80 percent" and "counter in `ctx.state.dir` keyed by `agent_id`"; per-type values, the default, type normalisation, rounding of 80 percent, and warn-once per `agent_id` appear only in the backlog item, which the proposal does not cite.
3. **`agent_id` on Claude Code subagents.**
   Concerns `proposal:50`, `proposal:126`.
   Evidence lacked: `docs/spec/memory/guards.md:53` asserts it, but no probe or recorded payload in `docs/research/cli-effect-parity/` shows `agent_id` on `PreToolUse` or `PostToolUse` from a subagent; the dispatcher only copies `event.agent_id` when present (`bin/feature/guard-dispatch.mjs:26`).
4. **opencode `agent_id` for child sessions on both tool hooks.**
   Concerns `proposal:126` ("opencode gets the warning too").
   Evidence lacked: `adapters/opencode/bank.js` sends no `agent_id`; the backlog probe covered `tool.execute.before` only, so the after-tool warning on opencode has no recorded `execute.after` payload; the backlog item says opencode gets the block only, the proposal says the warning too.
5. **`SubagentHandback` exemption.**
   Concerns `proposal:124-127`.
   Evidence lacked: the string appears nowhere in `bin/`, `adapters/`, `hooks/`, `protocol/`, `agent-skills/` or `docs/` of the checkout; whether it is a tool name, an agent type or a hook event, and which CLIs have it, is unknown.
6. **opencode `execute.after` on a failed tool.**
   Concerns `proposal:97`.
   Evidence lacked: `docs/research/cli-effect-parity/opencode.md:103-106` records only a throw turning a result into an error; no payload field distinguishing an error result is recorded.
   The proposal defers this to "the plan's opencode step", which is drafted as slice 4 task 1, but the adapter line "skips error results" cannot be written without the field name.
7. **opencode smoke method and smoke bank.**
   Concerns `proposal:107-108`.
   Evidence lacked: `docs/research/cli-effect-parity/README.md:32` and `opencode.md:5` say plugins load only with `opencode run --standalone`; nothing records how the global plugin is kept from loading, or where the temp bank and the `pull-main` copy are built and whether the builder is committed.
8. **Cap in the smoke.**
   Concerns `proposal:107` against the user's goal ("convert tool-call-cap + smoke test").
   Evidence lacked: the smoke list in `proposal:107` names five cells and two cases but no cap case; slice 8 includes a cap smoke on Claude Code and opencode taken from the backlog item, not from the proposal.
