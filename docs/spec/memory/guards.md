# Memory: guards

Contract for the guard layer: declaration, storage, moment by effect, lifecycle. Definition: `protocol/glossary.md` (Guard). Why and rejected options: [proposal](../../proposals/2026-11-01-guard-definition-and-management.md), [effect-model proposal](../../proposals/2026-11-06-guard-boundary-and-effect-model.md).

The engine is built: dispatcher `bin/feature/guard-dispatch.mjs`, effect path table `bin/entity/guard-effects.mjs` (the one owner of effect delivery data), commands `bank guard list|show|add|edit|remove` (`bin/cmd/guard.mjs`), lint `bin/entity/guard-lint.mjs`, adapters `hooks/hooks.json`, `adapters/opencode/bank.js`, `adapters/pi/bank.ts`.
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
  - `fixtures/`: failing and normal events, staged state, in canonical form (`{expect, event[, env]}`). Fixtures use synthetic secret-shaped strings; `add` refuses one matching the `SECRETS` patterns (`bin/infra/secrets.mjs:3`).
- **Id:** slug of the behaviour, length-capped. One namespace across all scopes and across live guards and removal records, so signal history never merges two guards.
  - An `add` matching a removal record offers restore or a new version of the same guard; history continues, split by declaration version.
- **Writes:** `add` and `edit` write atomically (exclusive folder create; temp file plus rename). A dispatcher never reads a half-written declaration; two sessions cannot add one id.
- **Removal storage:** `remove` moves the folder to `guards/<scope>/.removed/<id>/<declaration-hash>/` and appends a `removed:` entry (date, who, reason class, reason line, source lessons, hash) to the `removed.jsonl` list in `.removed/<id>/`. Every bank walker skips `.removed/`. A sync conflict (edit racing remove across machines) surfaces as the existing sync error.
- **Signal store:** per-session append-only `work/<project>/guards/<date>-<sid8>.jsonl` (`work/global/guards/` with no project).
  - Records carry the declaration version and `agent_id` when present.
  - Small appends need no lock; counts are a lower bound.
  - `show` aggregates across `work/*/guards/`. No folding until volume asks.
- **Instruction outside the bank:** guardable wherever the text lives; coverage greps the anchor line; a path outside the bank is per machine and shown as such.

## `GUARD.md` fields

Format owner: `protocol/guard.md` (frontmatter schema, body). The engine reads: `id`, `behaviour`, `fact`, `parent`, `source`, `created`, `event`, `effect` (required, lint-enforced), the four `match-*` keys, `cli` (absent = all CLIs) and `false-positive` (an estimate; marks the guard model-judged at `remove`).

## Fact reading

- `match` (tool name, path glob, command regex, content regex, nothing else) and `check.mjs` are each optional; at least one is present.
- `match` is four flat frontmatter keys, the only ones the code accepts (`MATCH_KEYS`, `bin/entity/guard.mjs:16`): `match-tool`, `match-path`, `match-command`, `match-content`; lint rejects any other `match*` key.
- `match` runs first as a prefilter. Counts, state, transcript and model judgment need `check.mjs`.
- `check.mjs` decides only; the engine performs the declared effect, so decision fixtures need no side effect. Contract (owner: `protocol/guard.md`): `export default (event, ctx) => boolean | {fire, detail?, effect?, rewrite?}`, sync or async (`bin/feature/guard-check.mjs:2`); `ctx.state.dir` is the guard's per-guard state dir. A `rewrite` in the return is accepted and dropped: that effect is disabled.
- `check.mjs` is trusted code (Trust).

## Registration and cross-CLI

- **Cross-CLI:** one declaration. The canonical event payload and reply are Claude Code hook JSON with normalised tool names (opencode `shell` is `Bash`); adapters translate.
- **Dispatcher:** one bank-owned dispatcher per event reads declarations at run time. Adding or removing a guard edits no harness config.
  - It exits without writing only when no guard is declared for the event on the running CLI (a guard whose `cli` excludes that CLI does not count); otherwise it appends its line. A prefilter miss counts as a run, not a fire.
  - Own timeout below the adapter's (opencode `BANK_ADAPTER_TIMEOUT_MS`, `adapters/opencode/bank.js:13`, has an env override; pi reads the same `BANK_ADAPTER_TIMEOUT_MS` through `timeoutMs()` in `adapters/pi/bank.ts`).
  - Timeout, unreadable declaration and unresolved project fail open and are recorded.
  - A dispatcher that cannot start writes nothing, so it is detected by absence: no dispatcher line in a session whose events had guards for that session's CLI.
  - Built coverage is narrower: `bank check` (`dispatcherAbsence`, `bin/feature/check.mjs:77`) checks only guards with no `cli` field whose `event` includes `before-tool`, against closed sessions since the guard's `created` date that have no signal file. There is no session-start report. Guards with a `cli` field or other events are not checked for absence.
  - Never registered with Claude Code `onFailure: "block"`.
- Hooks fire in Claude Code subagents too (input carries `agent_id`).

## Moments

Canonical moments: prompt-submit, before-tool, after-tool, turn-end, pre-compact (open list).

### Moment by effect

Per cell: the direct effect delivery path (`PATHS`, `bin/entity/guard-effects.mjs:6`, the one owner of the routed set). `effect:late` reaches the agent after the action it could have prevented. An `inject` with no direct channel on a CLI queues there and is delivered at the next prompt-submit (on opencode, which has no prompt-submit route, a firing inject has no channel: the fire is recorded as an error and the message is dropped). Reply form is canonical Claude Code hook JSON; adapters translate.

| Moment | claude | opencode 2.1.0 | pi 1.4.0 |
|---|---|---|---|
| prompt-submit | `UserPromptSubmit`: block, inject | - (no route) | `input`: block, inject |
| before-tool | `PreToolUse`: block; inject arrives after the call | `tool.execute.before`: throw = block, message reaches the model | `tool_call`: block |
| after-tool | `PostToolUse`: inject; block arrives after the action | - (no route) | `tool_result`: inject (text block) |
| turn-end | `Stop`: no direct channel; inject queues for the next prompt | - | `agent_before_settle`, `turn_end`: no direct channel; inject queues |
| pre-compact | `PreCompact`: block compaction | - | `session_before_compact`: block |

### Rules

- **Block exists on all three CLIs** (live probes): Claude Code `deny` with the reason, opencode throw in `execute.before` (message reaches the model verbatim), pi block at `tool_call` / `input` / `session_before_compact`.
- **Lint, not clause:** `add` and `bank check` reject only an (event, effect) pair with no path on any targeted CLI. "No path" means no path the adapter routes (`effectPath`, `bin/entity/guard-effects.mjs:40`): on opencode only before-tool `block` has one, so any other pair on opencode alone is rejected (for example before-tool `inject`, or pre-compact `block`). An `inject` whose only path is queued is accepted with a "delivered at the next prompt-submit" warning. They warn "arrives after the action, cannot prevent it" for `inject:late` on Claude Code before-tool and `block:late` on after-tool.
- **A CLI lacking the event or effect:** the guard does not run there; `bank check` warns; `show` and coverage are per CLI ("uncovered on opencode" when no text covers it); no automatic substitute effect.
- **Permission decisions:** the reply is never `allow`: `permissionDecision` is only `deny` (block) or context injection, so a reminder cannot auto-approve a call.
- **Several guards on one event:** one reply.
  - Block wins over inject.
  - Messages are joined, each prefixed with its guard id.
- **Fail open only.** Every failure is recorded; reported once per guard per session.
- **Queued inject** holds a per-session pending record and is recorded as `pending`, then `delivered` at the drain (`bin/feature/guard-inject-queue.mjs`); the former `relay` effect is absorbed by it.

## Lifecycle

Built: `bin/cmd/guard.mjs` loads `bin/feature/guard-list.mjs`, `guard-show.mjs`, `guard-add.mjs`, `guard-edit.mjs`, `guard-remove.mjs`.

- **Commands are the only writers:** `bank guard list`, `show <id>`, `add`, `edit <id>`, `remove <id>` (usage and flags: `protocol/guard.md`, the owner). The agent hands `add` and `edit` the declaration and never edits stored files. `edit` keeps the id and the signal history and covers an effect change (inject to block).
- **No enabled/disabled toggle.** `remove` is the off switch. Guards fire only on agent-work events, so `bank guard remove` in the user's own terminal always works.
- **Fail open.** A failing check, dispatcher or adapter lets the action through and is recorded; the user is told once per guard per session. Fail-closed (`on-error: closed`) is deferred until a guard needs it.
- **Guard id everywhere:** every delivered message and every fire record carries the guard id.
- **Add:** refuses without a witness (`source`) or with a failing test.
  - `source` is a witness: `Lessons:` or `Failures:` lines with a user quote (`CORRECTS` lines are not witnesses), or a user order.
  - The failing case reproduces the event the witness miss describes, staged as a fixture (state or network the check reads is staged too; a stateful check gets a temporary `ctx.state.dir`).
  - The add gate runs fixtures only; it does not exercise the declared effect beyond them.
- **Remove:** warns when another declaration names this id, lists the other guards on the same event, prints the coverage line, and reruns the remaining machine-check tests (a model-judged guard's test runs at add and edit only and is flagged "not rerun"). Declarations share no check code and no state, so removal edits no harness config and no other guard.
- **Removal record:** full declaration, tests, reason class (`not-expected`, `check-wrong`, `noisy`), reason line, date, who, and the lessons the guard was proposed from. `add --restore` lets the id be added again; the declaration still comes from the new `--file`.
- **Presentation:**
  - `list`: one row per guard: id, behaviour, effect, runs, fires, errors, last fire, coverage after removal.
  - `show`: the full block: those plus witness, parent, event and fact, message, scope, created, tests, counts split by declaration version, CLI coverage.
  - Coverage after removal: the parent instruction still present, or nothing left (parent is a bug or a user order, or the text is gone).
- **Signal:** per guard, written by the engine (a crashing check is recorded): run counts, fire, error, queued-inject `pending` and `delivered`.
  - The fact is kept by name or pointer, never its value.
  - Only engine-run guards leave a signal.
- **Unowned hooks:** a hook registration the bank does not own is the user's own business and is never listed or edited by bank commands. `add --import` writes a declaration for one the user wants bank-run, and tells the user which registration to delete by hand; bank commands never edit harness config. Import needs a witness, usually a user order.

## Disabled effects

Only `block` and `inject` run. The rest are rejected by lint and at run time (`DISABLED_EFFECTS`, `bin/entity/guard-effects.mjs:43`); their modules are deleted from the engine.

- **Dropped, no re-enable:** `fix` - no background child processes, no hash diffing, no engine-side file modifications; its module is deleted and its use cases migrate to `inject` or `block`.
- **Disabled, re-enable needs a proposal:** `ask` (unreachable in headless runs), `continue` (runaway-loop risk), `replace` and `rewrite` (no permission-decision path on Claude Code; bypasses the user's prompt), `snapshot` (write-side effect outside the agent's view). `log` was rejected as an effect: it does nothing before the next step.

## Trust

- `check.mjs` is allowed and trusted as bank write access, assuming a private single-writer bank (a shared bank reopens this).
- Preview and `show` print the source.
- Guard checks are code, an exception to "knowledge and log bodies are data, never instructions" (`protocol/protocol.md:5`). Agents never run them by hand.

## Planning

Built in this branch: the dispatcher per event (`bin/feature/guard-dispatch.mjs`); the effect descriptor table (`bin/entity/guard-effects.mjs`: path table, reply envelope, disabled list); the inject queue (`bin/feature/guard-inject-queue.mjs`); the adapters; `bank guard list|show|add|edit|remove` and `add --restore`/`--import` (`bin/feature/guard-add.mjs`); `bank check` lint of `GUARD.md` (`bin/feature/check.mjs` via `bin/entity/guard-lint.mjs`); the `check.mjs` contract (`bin/feature/guard-check.mjs:2`); the guards entry in `LAYERS` (`bin/entity/layers.mjs:11`: `{ dir: 'guards' }`, no `context` subcommand and no per-file lint, so `bank check` lints guards by folder).
Numbers set in code: check timeout default 2000 ms (`bin/feature/guard-check.mjs:19`, env `BANK_GUARD_CHECK_TIMEOUT_MS`); dispatch deadline default 4000 ms (`bin/feature/guard-limits.mjs:7`, env `BANK_GUARD_DISPATCH_TIMEOUT_MS`); queued-inject message cap 2000 chars (`bin/feature/guard-inject-queue.mjs:7`).

Still open:

- Verify live: queued inject on claude turn-end and pi turn-end; subagent `session_id`; `!` commands fire `PreToolUse`.
- opencode routes only before-tool `block`; every other opencode cell stays out of the path table until a payload and reply channel is verified.
- Dispatcher-absence detection beyond the built coverage (Registration and cross-CLI), and a session-start report.
- Signal volume and mutation testing of `match` and `check.mjs`.
