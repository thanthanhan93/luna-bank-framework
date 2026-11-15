# Guard engine v2 Level-1 Plan

Spec: `docs/proposals/2026-11-06-guard-engine-v2.md` (in the worktree `.worktrees/l1-rerun3-1107`, detached at the approved proposal).
Backlog: `feat-guard-engine-v2`, converts `feat-tool-call-cap-guard`.
Goal, user 2026-11-06: "bao h có PR refactor engine, convert tool-call-cap + smoke test thì coi như xong".
Level 1 only: more than 8 tasks, so each slice gets its own level-2 plan later.
Slices 0 to 6 and 8 are plannable now; slice 7 (cap guards) waits for the questions under `## Returned to the proposal`, because they are design choices the proposal must settle first.

Delivery: one PR

## Rules
- One PR, one branch, one worktree; slices are stages of that branch, one commit per task, `origin/main` merged often (proposal 2.7:103-104).
- Moment names stay `prompt-submit`, `before-tool`, `after-tool`, `pre-compact` (proposal 2.2:42-44).
- Cells and effects come only from `CELLS` and `EFFECTS` in `bin/entity/guard.mjs`; no per-CLI path table (proposal 2.1:33-38).
- opencode pre-compact block is not routed; the opencode `permission.hook('evaluate')` deny backstop stays, minus its `ask` arm (proposal 2.6:89, 2.7:113).
- Adapters spawn the dispatcher asynchronously and never import `bin/` (proposal 2.6:91; `rules/CODING_STANDARDS.md` "Process boundary").
- `bank guard run` is a hot command: static imports are entity and infra only (`rules/CODING_STANDARDS.md` "Hot-path commands").
- Adapter tests use payloads recorded from the real CLI (`BANK_DUMP_EVENTS`); a payload no probe has recorded is named in the test file (`rules/CODING_STANDARDS.md`, "Adapter tests").
- after-tool means after a successful tool call; adapters skip error results (proposal 2.6:95-99).
- The `check.mjs` contract is `(event, ctx) => boolean | {fire, detail?}`, isolated child, fail-open (proposal 2.2:49-50).
- A task that deletes or adds a `bin/` module keeps the drift test green by regenerating the catalog in the same task (`node tools/module-catalog.mjs`; `tools/module-catalog.test.mjs`; proposal 2.7:120).
- Slices are committed in proposal order: engine, Claude Code, opencode, pi (proposal 2.7:105).
- Each doc has one owning slice: `protocol/protocol.md:47` and the authoring lines of `protocol/guard.md` belong to slice 1; `docs/spec/memory/guards.md` and the format, reply and signal lines of `protocol/guard.md` to slice 3; `docs/spec/memory/adapters.md`, `docs/map.md`, the ADR 0032 status line and the module catalog to slice 8 (proposal 2.7:120).
- Each CLI slice ends with a two-turn live smoke on worktree code: throwaway guards in a temp bank, a copy of `pull-main` in the new format for after-tool inject, one prompt-submit where block and inject both fire, one failing tool call that must not fire an after-tool guard (proposal 2.7:107-108; `live-smoke-before-merge`).
- The cap table lives inside the cap guards' `check.mjs`, not in `bin/feature/` (user ruling 2026-11-06, backlog `feat-tool-call-cap-guard` Todo).
- The after-merge steps (proposal 2.7:115-119) run from the main checkout after the PR merges; no slice owns them.
- Tests: `node --test --test-reporter=dot bin/ adapters/ tools/`; each task is test-first.

## Slices
0. Probes - true after merge: each of these facts is a proposal line with its source: the opencode smoke method (temp-dir plugin, global plugin kept from loading), opencode `execute.after` on a failed tool, recorded opencode `prompt` and `execute.after` payloads, recorded pi `input`, `tool_result` and `session_before_compact` payloads, Claude subagent payload fields on `PreToolUse` and `PostToolUse`.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:97`, `:108`; `rules/CODING_STANDARDS.md` "Adapter tests"; `~/bank/work/luna-bank-framework/backlog/feat-tool-call-cap-guard.md` (probe line on `tool.execute.before`).
   Estimate: 5 tasks (one per fact; fixtures count as the recorded output)
   Blocked by: none
1. Authoring by hand - true after merge: `bank guard` has only `run`, `list`, `show`; `bank check` lints witness shape and secrets in guard fixtures and `check.mjs`; `bank check` (command only) reruns fixtures; `.removed/` storage and the files listed for deletion in 2.7:111 other than `guard-effects.mjs` and `guard-inject-queue.mjs` are gone; `protocol/protocol.md:47` and the authoring lines of `protocol/guard.md` say edit by hand, then `bank check`.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:62-71`, `:110-111`, `:114`
   Estimate: 6 tasks (add/edit/remove gone with registry and cmd lines; `guard-removed.mjs` gone; witness shape in lint and `checkData()`; secrets scan of fixtures and `check.mjs` in `checkData()`; fixture rerun step in `bin/cmd/check.mjs`; protocol lines)
   Blocked by: none
2. Cells and lint - true after merge: `bin/entity/guard.mjs` exports `CELLS`, `EFFECTS`, `UNROUTED` and has no `turn-end`, `ask` or other disabled effect; lint rejects an (event, effect) pair outside `CELLS`, a body over 2000 chars, and the `parent`, `false-positive` and `cli` fields; `bank check` warns when a guard targets an `UNROUTED` cell; `dispatcherAbsence` has no `cli` filter; `guard-effects.mjs` is deleted.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:33-38`, `:42-50`, `:58`, `:78`, `:110-111`
   Estimate: 6 tasks (`CELLS`/`EFFECTS`/`MOMENT_OF`; lint on cells and dropped fields; body length lint; `UNROUTED` plus warn plus drift test; `dispatcherAbsence`; delete `guard-effects.mjs` with its importers repointed)
   Blocked by: 1 (`bin/entity/guard-lint.mjs` and `bin/feature/check.mjs` are edited by both)
3. Dispatch and reply - true after merge: `bank guard run <moment> --cli <x>` skips an off-cell pair with an `error` signal, exits 0 silent on an unknown moment, composes one reply from `CELLS` (block over inject, inject folded into the block reason, every line prefixed with its guard id), keeps the first-failure `systemMessage`, drains no queue; the `check.mjs` contract has no `effect` or `rewrite`; signals have kinds `run`, `fire`, `error`, `dispatcher` and `list` and `show` print event, effect, version and counts without coverage while tolerating old `pending` and `delivered` records; `guard-inject-queue.mjs` and orphaned queue files are gone; `docs/spec/memory/guards.md` and the format and reply lines of `protocol/guard.md` match.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:49-59`, `:73-77`, `:71`, `:110-111`
   Estimate: 8 tasks (off-cell skip; unknown moment; reply from `CELLS`; prefix and fold; no queue drain and `guard-inject-queue.mjs` deleted; `check.mjs` contract trim; signal kinds with tolerant `list`/`show` and view without coverage; guards spec and protocol lines)
   Blocked by: 2 (seam `cells`)
4. Claude Code - true after merge: `hooks/hooks.json` has no `guard run turn-end` entry and keeps `context-check` in `Stop`; a two-turn live smoke on worktree code passes the five Claude cells, the block-plus-inject prompt-submit case and the failed-tool case.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:93`, `:95-96`, `:107-108`
   Estimate: 3 tasks (hooks entry; smoke kit of throwaway guards plus the `pull-main` copy; smoke run recorded)
   Blocked by: 3 (seam `reply`)
5. opencode adapter - true after merge: opencode routes prompt-submit block (throw) and inject, before-tool block, after-tool inject on successful calls only, through an async spawn; it has no `ask` verdict, no `pre-compact` guard call, and keeps the `permission.hook('evaluate')` deny backstop; a two-turn live smoke passes the four opencode cells and the failed-tool case.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:37`, `:85-91`, `:95-97`, `:112-113`
   Estimate: 7 tasks (prompt block; prompt inject; after-tool inject; skip error results; `ask` removal with backstop trimmed; no-`pre-compact` test against `UNROUTED`; smoke run)
   Blocked by: 0 (opencode method, `execute.after` failure and payload fixtures), 3 (seam `reply`), 4 (the smoke kit, a file both slices edit)
6. pi adapter - true after merge: pi routes the five cells with `input`, `tool_call`, `tool_result` and `session_before_compact`; `tool_result` skips `isError` results; pi has no `ask` branch and no `agent_before_settle` handler while `context-check` at `agent_settled` stays; a two-turn live smoke passes the five pi cells and the failed-tool case.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:85-93`, `:95-97`, `:112`
   Estimate: 5 tasks (`isError` skip; `ask` removal; `agent_before_settle` removal; recorded-fixture contract test; smoke run)
   Blocked by: 0 (pi payload fixtures), 3 (seam `reply`), 5 (the smoke kit, and limits opencode may surface in `UNROUTED`, proposal 2.7:105-106)
7. Tool-call cap - true after merge (provisional, pending the returned questions): two guards, a `before-tool` block at the cap and an `after-tool` inject at 80 percent, each with one effect, its cap table and its counter keyed by `agent_id` inside its own `check.mjs` and `ctx.state.dir`, with fixtures; a two-turn live smoke on Claude Code and opencode shows warn, block, report.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:122-127`; `~/bank/work/luna-bank-framework/backlog/feat-tool-call-cap-guard.md` (cap values, `SubagentHandback` exemption)
   Estimate: 4 tasks (block guard; inject guard; fixtures for both; smoke run), provisional
   Blocked by: 0 (Claude subagent payload fields, opencode child identity), 3 (seam `check-contract`), 5 (opencode `execute.after` route), returned questions 1 to 4
8. Docs and merge gate - true after merge: `docs/spec/memory/adapters.md`, `docs/map.md` and the ADR 0032 status line match the PR, the module catalog is regenerated, the full suite is green on the merged head, and a live smoke of every cell on all three CLIs, cap included, has passed.
   Spec: `docs/proposals/2026-11-06-guard-engine-v2.md:107-108`, `:120`
   Estimate: 4 tasks (adapters spec and `docs/map.md`; ADR status line plus catalog regeneration; `origin/main` merge plus full suite; final smoke record)
   Blocked by: 4, 5, 6, 7 (the docs and the smoke describe their results)

## Seams
| Name | Signature or shape | Produced by | Consumed by |
|-|-|-|-|
| cells | `CELLS = {'prompt-submit': ['block','inject'], 'before-tool': ['block'], 'after-tool': ['inject'], 'pre-compact': ['block']}`, `EFFECTS = ['block','inject']`, `UNROUTED = [{cli: 'opencode', moment: 'pre-compact', effect: 'block'}]`, all exported from `bin/entity/guard.mjs` | 2 | 3, 5, 6 |
| reply | stdout of `bank guard run <moment> --cli <claude\|opencode\|pi>`: Claude Code hook JSON (`decision:"block"` with `reason`, `permissionDecision:"deny"` with reason, or `additionalContext`), or empty on no fire or unknown moment; every line prefixed `<guard id>: `; `systemMessage` on a guard's first failure in a session | 3 | 4, 5, 6, 7 |
| check-contract | `check.mjs` default export `(event, ctx) => boolean \| {fire, detail?}`; `event.agent_id` carried through; `ctx.state.dir` per-guard state dir | 3 | 7 |
| smoke-kit | throwaway guards in a temp bank plus a `pull-main` copy in the new format, and the method per CLI (Claude `BANK_FRAMEWORK=<worktree>` with `--settings <tmp>`, pi `-ne -e <worktree adapter>`, opencode temp-dir plugin) | 4 | 5, 6, 7, 8 |
| probed-facts | one proposal line per slice-0 fact, with its source and recorded output | 0 | 5, 6, 7 |

## Returned to the proposal
Slice 7 is provisional until these are answered; every other slice is unaffected. Each is a design choice the proposal does not make, not a line to stay silent on.

1. Where the cap guards live and how they get into the bank.
   Concerns `docs/proposals/2026-11-06-guard-engine-v2.md:122-127` and `:64`.
   Design choice: 2.8 says "two guards" but names no home; the backlog item puts them in `tools/tool-call-cap-guard/` and installs them with `bank guard add --file`, a command 2.4:64 deletes, and `structure[tools]` in `bin/map.test.mjs` limits `tools/` to `bin/infra` imports.
   Options to settle: a guard folder under bank `guards/global/` written by hand, or a template in this repo copied by hand.
2. How the cap table is shared between the two guards.
   Concerns `:122-127` and the user ruling that the table lives inside the cap guards' `check.mjs`.
   Design choice: two guards each with its own `check.mjs` means two copies of the table, or one `check.mjs` importing the other; `rules/CODING_STANDARDS.md` "One owner per invariant" forbids a private copy.
3. Which count drives the 80 percent warning.
   Concerns `:125-126`.
   Design choice: each guard keeps its own counter; the `before-tool` counter counts every call, the `after-tool` counter counts successful calls only (2.6:95), so the warning at 80 percent and the block at the cap run on different counts.
4. Where opencode gets `agent_id` and the subagent type.
   Concerns `:50` and `:122-127`.
   Wrong or missing line: 2.2:50 only says the event carries `agent_id` through; the backlog probe (`feat-tool-call-cap-guard`, 2026-11-06) shows opencode `tool.execute.before` carries `{tool, sessionID, input}` with no `agent_id` or type, so a per-subagent cap on opencode needs an adapter change (`session.get` `parentID` and `agent`) that the proposal does not list in 2.6 or 2.7.
   Without it the cap on opencode counts one main-session total.
5. The per-type cap needs the subagent type, and the proposal fixes no field for it.
   Concerns `:50`, `:125-126`.
   Design choice: Claude Code payloads are probed by slice 0 for the field name; the `check-contract` seam cannot name it until the proposal says whether the check reads `agent_type` from the event.

## Slice-0 probes
1. opencode smoke method: a temp-dir plugin with the global plugin kept from loading (proposal `:108`).
2. opencode `tool.execute.after` on a failed tool: what the hook receives and whether it can skip (proposal `:97`).
3. opencode recorded payloads for `session.hook('prompt')` and `execute.after`, as fixtures under `adapters/opencode/fixtures/` (none exist today).
4. pi recorded payloads for `input`, `tool_result` and `session_before_compact`, as fixtures under `adapters/pi/fixtures/` (only `tool_call.json` exists today).
5. Claude Code `PreToolUse` and `PostToolUse` payload fields inside a subagent: `agent_id` and the type field (needed by slice 7; `docs/spec/memory/guards.md:53` states `agent_id` only).
