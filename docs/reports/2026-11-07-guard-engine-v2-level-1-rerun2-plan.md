# Guard engine v2 Level-1 Plan

> Level 1 only. One level-2 plan per slice follows, written on the branch head when the slice is next. Run under /orchestrate.

**Goal:** User, 2026-11-06: "bao h có PR refactor engine, convert tool-call-cap + smoke test thì coi như xong".

**Spec:** `docs/proposals/2026-11-06-guard-engine-v2.md` (approved 2026-11-06).

Delivery: one PR (one branch, one worktree; slices are stages of that branch, one commit per task, `origin/main` merged often; spec `2.7:103-104`)

## Rules all slices follow

- Moment names stay `prompt-submit`, `before-tool`, `after-tool`, `pre-compact` (spec `42-44`).
- opencode pre-compact block is not routed; the opencode `permission.hook('evaluate')` deny backstop stays minus its `ask` arm (spec `89`, `112-113`).
- The cap table lives inside the cap guards' `check.mjs`, never in `bin/feature/` (user ruling 2026-11-06, backlog `feat-tool-call-cap-guard`).
- Code edits read `rules/CODING_STANDARDS.md` first; tests: `node --test --test-reporter=dot bin/ adapters/ tools/`.
- A slice that deletes or adds a `bin/` file runs `node tools/module-catalog.mjs` in the same task, so the drift test `tools/module-catalog.test.mjs` stays green (spec `120`).
- Slice order, engine then Claude Code then opencode then pi, is the spec order (spec `105-106`): opencode gains three routes and surfaces limits early. An edge below exists only for a seam, a shared file or a probed fact.
- Live smoke before merge, on worktree code (spec `107-108`); owned by slice 8, each CLI slice builds its own driver.
- Plain "-", one full sentence per line.

## Slices

0. Probes - true after merge: the two facts no code, doc or proposal line gives are proposal lines with their source (see "Slice 0 probes").
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:97`, `:108`, `:126`
   Estimate: 2 tasks
   Blocked by: none

1. Management out - true after merge: `bank guard add`, `edit` and `remove` no longer exist, and `witnessProblem` lives in `bin/entity/guard-lint.mjs`.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:64-69`, `:111`, `:114`
   Estimate: 4 tasks
   Blocked by: none

2. Engine core - true after merge: `bin/entity/guard.mjs` holds `CELLS`, `EFFECTS` and `UNROUTED` and no `turn-end`; lint rejects a pair outside `CELLS`; the dispatcher has no queue drain and composes one reply (block over inject, id-prefixed); `list` and `show` print no coverage; queue, `PATHS` and `.removed/` code is gone; the opencode adapter has no `pre-compact` guard call (test).
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:33-38`, `:42-60`, `:71`, `:73-79`, `:110-111`
   Estimate: 6 tasks
   Blocked by: 1 (`bin/entity/guard-lint.mjs` and `bin/cmd/guard.mjs` are edited by both)

3. Check and Claude Code - true after merge: `bank check` lints witness shape and the fixture secrets scan, `bank check` alone reruns fixtures, warns on a guard that targets an `UNROUTED` cell, and `dispatcherAbsence` has no `cli` filter; `hooks/hooks.json` has no `guard run turn-end` entry and its `context-check` Stop entry stays.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:36`, `:66-67`, `:78`, `:93`
   Estimate: 5 tasks
   Blocked by: 1 (`witnessProblem` in guard-lint), 2 (`CELLS` and `UNROUTED` seam)

4. opencode adapter - true after merge: opencode blocks and injects at `prompt-submit`, injects at `after-tool` after a successful call only, blocks at `before-tool`, spawns the dispatcher asynchronously, has no `ask` kind, and keeps the `permission.hook('evaluate')` deny backstop.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:83-92`, `:95-97`, `:108`, `:112-113`
   Estimate: 6 tasks
   Blocked by: 0 (probed fact: opencode failed-tool behaviour and temp-dir plugin method), 2 (reply shape seam)

5. pi adapter - true after merge: pi has no `ask` branch and no `agent_before_settle` guard handler, skips `isError` tool results at `after-tool`, and keeps `prompt-submit`, `before-tool` and `pre-compact` routes on the new reply shape.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:83-89`, `:92-97`, `:112`
   Estimate: 3 tasks
   Blocked by: 2 (reply shape seam)

6. Tool-call cap guards - true after merge: two guards in the new format (a `before-tool` block at the cap, an `after-tool` inject at 80 percent), each with its own counter in `ctx.state.dir` keyed by `agent_id`, caps in a table inside the guards' own `check.mjs`; the opencode adapter sends `agent_id` for a child session; backlog `feat-tool-call-cap-guard` is converted to this.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:124-127` (location of the guard files: see "Returned to the proposal" 1; opencode `agent_id` source: question 2)
   Estimate: 3 tasks (provisional until the questions are answered)
   Blocked by: 2 (check.mjs author contract), 4 (`adapters/opencode/bank.js` edited by both)

7. Docs and catalog - true after merge: `protocol/guard.md`, `protocol/protocol.md` line 47 (hand-edit then `bank check`), `docs/spec/memory/guards.md`, `docs/spec/memory/adapters.md`, `docs/map.md` describe the engine as built, ADR 0032 status line names this proposal, `node tools/module-catalog.mjs` output matches.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:5`, `:70`, `:120`
   Estimate: 3 tasks
   Blocked by: 3, 4, 5 (the docs record the limits found in those slices), 6 (the cap guards are named in the docs)

8. Merge gate - true after merge: a two-turn live smoke passed on Claude Code and pi (five cells) and opencode (four cells), with a same-prompt block plus inject case and a failing tool call that fires no after-tool guard, and the cap smoke passed on Claude Code and opencode; the PR is open with `origin/main` merged.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:107-108`, `:103-104`
   Estimate: 5 tasks (one smoke per CLI, the cap smoke, the PR)
   Blocked by: 3, 4, 5, 6, 7 (the smoke runs the whole branch)

After merge (outside the PR, by the user's bank, spec `:115-119`): pull main, edit `pull-main` (drop `cli: [claude, pi]` and `parent`), delete `guards/global/.removed/`, `bank setup`, `bank check`.

## Seams

| Name | Signature or shape | Produced by | Consumed by |
|-|-|-|-|
| Cell map | `CELLS = {'prompt-submit': ['block','inject'], 'before-tool': ['block'], 'after-tool': ['inject'], 'pre-compact': ['block']}`, `EFFECTS = ['block','inject']`, exported from `bin/entity/guard.mjs` (spec `33`) | 2 | 3, 4, 5 |
| Unrouted list | `UNROUTED = [{cli: 'opencode', moment: 'pre-compact', effect: 'block'}]`, exported from `bin/entity/guard.mjs`; read only by `bank check` (spec `35-37`) | 2 | 3, 4 (test: no `pre-compact` guard call in `adapters/opencode/bank.js`) |
| Witness check | `witnessProblem(source)` exported from `bin/entity/guard-lint.mjs`, moved unchanged from `bin/entity/guard-write.mjs` (spec `66`, `111`) | 1 | 3 |
| Dispatcher command | `bank guard run <moment> --cli <claude\|opencode\|pi>`, hook JSON on stdin, reply JSON on stdout; unknown moment exits 0 with no output (spec `55-56`) | 2 | 3, 4, 5, 6 |
| Reply shape | Claude Code hook JSON as today (spec `45`); block wins over inject; inject text folds into the block reason; each line prefixed with its guard id (spec `57`) | 2 | 3, 4, 5 |
| Check contract | `check.mjs` default export `(event, ctx) => boolean \| {fire, detail?}`; `ctx.state.dir`; `agent_id` carried from event to check and signals (spec `49-50`) | 2 | 6 |
| Declaration format | frontmatter keys `id`, `behaviour`, `fact`, `source`, `created`, `event`, `effect` (exactly one), the four `match-*` keys; no `parent`, `false-positive`, `cli` (spec `46-51`) | 2 | 3, 6 |
| opencode hook channel | `adapters/opencode/bank.js` sends `agent_id` in the hook JSON of a child session (shape fixed by the answer to question 2) | 4 | 6 |

## Slice 0 probes

Each probe's steps are the command, its recorded output and the proposal line it writes; no test.

1. **opencode failed tool call.** Fact: what `execute.after` receives for a failed tool (spec `97` says "unprobed, the plan's opencode step probes it first"). Writes: spec line `97` with the observed error-result shape. Read by slice 4.
2. **opencode temp-dir plugin method.** Fact: how to run a worktree plugin copy with the global plugin kept from loading (spec `108` says "the method is the plan's first opencode step"). Writes: spec line `108` with the working command. Read by slices 4 and 8.

Not probed: Claude Code subagent hooks carry `agent_id` (`docs/spec/memory/guards.md:53`); pi `isError` on `tool_result` (`adapters/pi/bank.ts:53`, spec `97`).

## Returned to the proposal

Slice 6 is blocked on these two; no slice 6 task can be written until the proposal answers them. Slices 0-5, 7 and 8 do not depend on them.

1. **Where the cap guards live and how they get into the bank.**
   Proposal lines: `docs/proposals/2026-11-06-guard-engine-v2.md:124-127` (§2.8), `:64-65` (§2.4).
   Why: design choice. §2.8 says the cap "fits as two guards" but names no source location, scope or ids.
   Guards live in the bank (`guards/<scope>/<id>/`), this repo never holds bank data (`CLAUDE.md` Purpose), and §2.4 deletes `guard add`, the only installer.
   The backlog names `tools/tool-call-cap-guard/` and `bank guard add --file`, both now stale.
   Needed: the repo path of the source (if any), the scope and ids of the two guards, and the install step (hand copy into the bank, then `bank check`).
2. **Source of `agent_id` on opencode.**
   Proposal lines: `docs/proposals/2026-11-06-guard-engine-v2.md:126` (§2.8) and `:50` (§2.2).
   Why: design choice. Both keep the counter "keyed by `agent_id`" and say opencode gets the warning, but opencode's `tool.execute.before` carries only `{tool, sessionID, input}` (backlog `feat-tool-call-cap-guard`, probe 2026-11-06).
   The adapter must supply the key; the proposal's §2.6 table and §2.7 adapter list do not say so.
   Needed: the rule, for example child session only, `agent_id` = `sessionID`, main session sends none, and the same for `after-tool`.

Also for the proposal author, not blocking: the cap numbers (50 and 60), the warn-once-per-`agent_id` rule and the block text 'budget spent: report now, what is done and what remains' exist only in the backlog item, not in §2.8; slice 6's level-2 plan takes them from the converted item.
