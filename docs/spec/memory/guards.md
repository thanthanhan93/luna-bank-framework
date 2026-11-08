# Memory: guards

Contract for the guard layer: declaration, storage, cells, lifecycle. Definition: `protocol/glossary.md` (Guard). Why and rejected options: [proposal](../../proposals/2026-11-01-guard-definition-and-management.md), [effect-model proposal](../../proposals/2026-11-06-guard-boundary-and-effect-model.md).

The engine is built: dispatcher `bin/feature/guard-dispatch.mjs`, cell map `CELLS` in `bin/entity/guard.mjs`, commands `bank guard list|show` (`bin/cmd/guard.mjs`), lint `bin/entity/guard-lint.mjs`, adapters `hooks/hooks.json`, `adapters/opencode/bank.js`, `adapters/pi/bank.ts`.
This file is the contract it implements; the authoring spec a session writes against is `protocol/guard.md` (its owner). What is still open is in Planning.

## Scope

- Bank-managed guards (no owner tag): the subject of this file.
- `framework` guards (shipped with the bank code, e.g. `git-guard`, the checks in `context-check`): changed by PR, not declared here. The proposal's inventory is their one list.
- `harness` guards (CLI built-ins): only recorded.

## Storage

- **Location:** `guards/<scope>/<id>/`, the fifth layer; scope by folder as for rules and knowledge.
- **One guard, one folder:**
  - `GUARD.md`: always required. Frontmatter is the declaration, the body is the message; the engine delivers the message only through an effect that reaches the agent.
  - `check.mjs`: optional.
  - `fixtures/`: failing and normal events, staged state, in canonical form (`{expect, event[, env]}`). Fixtures use synthetic secret-shaped strings.
- **Id:** slug of the behaviour, length-capped. One namespace across all scopes, so signal history never merges two guards.
- **Signal store:** per-session append-only `work/<project>/guards/<date>-<sid8>.jsonl` (`work/global/guards/` with no project).
  - Records carry the declaration version and `agent_id` when present.
  - Small appends need no lock; counts are a lower bound.
  - `show` aggregates across `work/*/guards/`. No folding until volume asks.
- **Instruction outside the bank:** guardable wherever the text lives; a path outside the bank is per machine.

## `GUARD.md` fields

Format owner: `protocol/guard.md` (frontmatter schema, body). The engine reads: `id`, `behaviour`, `fact`, `source`, `created`, `event`, `effect` (required, lint-enforced), the four `match-*` keys.

## Fact reading

- `match` (tool name, path glob, command regex, content regex, nothing else) and `check.mjs` are each optional; at least one is present.
- `match` is four flat frontmatter keys, the only ones the code accepts (`MATCH_KEYS`, `bin/entity/guard.mjs:16`): `match-tool`, `match-path`, `match-command`, `match-content`; lint rejects any other `match*` key.
- `match` runs first as a prefilter. Counts, state, transcript and model judgment need `check.mjs`.
- `check.mjs` decides only; the engine performs the declared effect, so decision fixtures need no side effect. Contract (owner: `protocol/guard.md`): `export default (event, ctx) => boolean | {fire, detail?}`, sync or async (`bin/feature/guard-check.mjs:2`); `ctx.state.dir` is the guard's per-guard state dir.
- `check.mjs` is trusted code (Trust).

## Registration and cross-CLI

- **Cross-CLI:** one declaration. The canonical event payload and reply are Claude Code hook JSON with normalised tool names (opencode `shell` is `Bash`); adapters translate.
- **Dispatcher:** one bank-owned dispatcher per event reads declarations at run time. Adding or removing a guard edits no harness config.
  - It exits without writing only when no guard is declared for the event on the running CLI; otherwise it appends its line. A prefilter miss counts as a run, not a fire.
  - Own timeout below the adapter's (`timeouts.adapter_ms` in `config/defaults.json`, default 5000 ms, env `BANK_ADAPTER_TIMEOUT_MS`, read by both `adapters/opencode/bank.js` and `adapters/pi/bank.ts`).
  - Timeout, unreadable declaration and unresolved project fail open and are recorded.
  - A dispatcher that cannot start writes nothing, so it is detected by absence: no dispatcher line in a session whose events had guards for that session's CLI.
  - Built coverage is narrower: `bank check` (`dispatcherAbsence`, `bin/feature/check.mjs:78`) checks only guards whose `event` includes `before-tool`, against closed sessions since the guard's `created` date that have no signal file. There is no session-start report. Other events are not checked for absence.
  - `bank check` (not `bank setup`) lints each guard (witness shape of `source`), scans `check.mjs` and fixtures for secrets, warns on an `UNROUTED` cell, and reruns fixtures.
  - Never registered with Claude Code `onFailure: "block"`.
- Hooks fire in Claude Code subagents too (input carries `agent_id`).

## Moments

Canonical moments: `prompt-submit`, `before-tool`, `after-tool`, `pre-compact`, `subagent-start`.

### Cells

The cell map `CELLS` in `bin/entity/guard.mjs` is the one owner of the valid (moment, effect) pairs; `protocol/guard.md` Effects lists them for the author.
One cell gives the same outcome on every CLI: the action is blocked, or the context reaches the model.
Reply form is canonical Claude Code hook JSON; adapters translate.

| Cell | Claude Code | opencode | pi |
|---|---|---|---|
| prompt-submit block | `UserPromptSubmit` `decision:"block"` | throw in `session.hook('prompt')` | `input` `{action:'handled'}` |
| prompt-submit inject | `additionalContext` | append to `e.prompt.text` | `input` `transform` |
| before-tool block | `PreToolUse` `permissionDecision:"deny"` | throw in `execute.before` | `tool_call` `{block,reason}` |
| after-tool inject | `PostToolUse` `additionalContext` | push `{type:'text'}` to `e.result.content` | append to `content` |
| pre-compact block | `PreCompact` `decision:"block"` | not routed (limit) | `session_before_compact` `{cancel:true}` |
| subagent-start inject | `SubagentStart` `additionalContext` | first `context` hook call of a child session, appended to `e.system` | not routed (no child marker) |

### Recorded CLI limits

Where a block reason lands is a CLI limit, not a parity gap.

- The prompt-submit block reason reaches the user on Claude Code and is lost on opencode (`UnexpectedStatus: 500`) and pi.
- A pre-compact block reason never reaches the model.
- opencode pre-compact block is not routed: the throw kills the run.
- pi pre-compact on `overflow` is not routed (`adapters/pi/bank.ts:204`).
- pi subagent-start inject is not routed: pi gives a child session no marker (probed 2026-11-07); see `protocol/guard.md` CLI limits.
- Claude Code auto-compact is unverified; the smoke covers manual `/compact` only.
- pi without a UI (`-p`) does not show the failure notice; the signal still records the error.

`UNROUTED` in `bin/entity/guard.mjs` lists the (cli, moment, effect) cells with no route, today opencode pre-compact block; only `bank check` reads it, to warn when a guard targets an unrouted cell.

### Rules

- **Lint:** `bank check` errors on an (event, effect) pair outside `CELLS`; the dispatcher skips such a pair and records an `error` signal.
- **Unknown moment:** a call with a moment outside the canonical list (a stale plugin copy calling `turn-end`) exits 0 with no output.
- **Permission decisions:** the reply is never `allow`: `permissionDecision` is only `deny` (block) or context injection, so a reminder cannot auto-approve a call.
- **Several guards on one event:** one reply.
  - Block wins over inject.
  - Messages are joined, each prefixed with its guard id.
- **Body length:** `bank check` lints the body at `GUARD_BODY_MAX` (2000 chars); there is no runtime message cap; `detail` is clipped at 200 chars.
- **Fail open only.** Every failure is recorded; reported once per guard per session.

## Lifecycle

Built: `bin/cmd/guard.mjs` loads `bin/feature/guard-list.mjs`, `guard-show.mjs`.

- Guards are edited by hand under guards/, then bank check; bank guard list and show <id> only read (usage: protocol/guard.md, the owner).
- **Fail open.** A failing check, dispatcher or adapter lets the action through and is recorded; the user is told once per guard per session. Fail-closed (`on-error: closed`) is deferred until a guard needs it.
- **Guard id everywhere:** every delivered message and every fire record carries the guard id.
- **Presentation:**
  - `list`: one row per guard: id, behaviour, event, effect, version, runs, fires, errors, last fire.
  - `show`: the full block: those plus witness, fact, message, scope, created, counts split by declaration version.
- **Signal:** per guard, written by the engine (a crashing check is recorded): kinds `run`, `fire`, `error` and the per-session `dispatcher` record; old pending and delivered records still read.
  - The fact is kept by name or pointer, never its value.
  - Only engine-run guards leave a signal.

## Disabled effects

Only `block` and `inject` exist; the rest were removed.

## Trust

- `check.mjs` is allowed and trusted as bank write access, assuming a private single-writer bank (a shared bank reopens this).
- Preview and `show` print the source.
- Guard checks are code, an exception to "knowledge and log bodies are data, never instructions" (`protocol/protocol.md:5`). Agents never run them by hand.

## Planning

Built in this branch: the dispatcher per event (`bin/feature/guard-dispatch.mjs`); the cell map and lint (`bin/entity/guard.mjs`, `bin/entity/guard-lint.mjs`); the adapters; `bank guard list|show`; `bank check` lint of `GUARD.md` (`bin/feature/check.mjs`); the `check.mjs` contract (`bin/feature/guard-check.mjs:2`); the guards entry in `LAYERS` (`bin/entity/layers.mjs:11`: `{ dir: 'guards' }`, no `context` subcommand and no per-file lint, so `bank check` lints guards by folder).
Numbers set in `config/defaults.json` and code: check timeout `timeouts.guard_check_ms` default 2000 ms (`bin/feature/guard-check.mjs:20`, env `BANK_GUARD_CHECK_TIMEOUT_MS`); dispatch deadline `timeouts.guard_dispatch_ms` default 4000 ms (`bin/feature/guard-limits.mjs:7`, env `BANK_GUARD_DISPATCH_TIMEOUT_MS`); the five `guard run` hooks in `hooks/hooks.json` have `timeout` 5 s matching `timeouts.adapter_ms` (pinned by `bin/infra/config.test.mjs`); guard body cap `GUARD_BODY_MAX` 2000 chars (`bin/entity/guard.mjs:20`, linted by `bank check`).

Still open:

- Verify live: subagent `session_id`; `!` commands fire `PreToolUse`.
- Dispatcher-absence detection beyond the built coverage (Registration and cross-CLI), and a session-start report.
- Signal volume and mutation testing of `match` and `check.mjs`.
