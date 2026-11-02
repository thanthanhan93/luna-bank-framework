# Memory: guards

Contract for the guard layer: declaration, storage, moment by effect, lifecycle. Definition: `protocol/glossary.md` (Guard). Why and rejected options: [proposal](../../proposals/2026-11-01-guard-definition-and-management.md).

The engine is not built yet: no dispatcher, no `bank guard` command, no `guards/` folder, no lint. This file is the contract the engine is built to; open items are in Planning.

## Scope

- Bank-managed guards (no owner tag): the subject of this file.
- `framework` guards (shipped with the bank code, e.g. `git-guard`, the checks in `context-guard`): changed by PR, not declared here. The proposal's inventory is their one list.
- `harness` guards (CLI built-ins): only recorded.

## Storage

- **Location:** `guards/<scope>/<id>/`, the fifth layer; scope by folder as for rules and knowledge.
- **One guard, one folder:**
  - `GUARD.md`: always required. Frontmatter is the declaration, the body is the message. The message reaches the agent only through effects that reach it; `show` prints it for a silent guard too.
  - `check.mjs`: optional.
  - `fixtures/`: failing and normal events, staged state, in canonical form. Fixtures use synthetic secret-shaped strings; `add` refuses one matching the `SECRETS` patterns (`bin/infra/secrets.mjs:3`).
- **Id:** slug of the behaviour, length-capped. One namespace across all scopes and across live guards and removal records, so signal history never merges two guards.
  - An `add` matching a removal record offers restore or a new version of the same guard; history continues, split by declaration version.
- **Writes:** `add` and `edit` write atomically (exclusive folder create; temp file plus rename). A dispatcher never reads a half-written declaration; two sessions cannot add one id.
- **Removal storage:** `remove` moves the folder to `guards/<scope>/.removed/<id>/<declaration-hash>/` and appends a `removed:` entry (date, who, reason class, reason line, source lessons, hash) to the list in `.removed/<id>/`. Every bank walker skips `.removed/`. A sync conflict (edit racing remove across machines) surfaces as the existing sync error.
- **Signal store:** per-session append-only `work/<project>/guards/<date>-<sid8>.jsonl` (`work/global/guards/` with no project).
  - Records carry the declaration version and `agent_id` when present.
  - Small appends need no lock; counts are a lower bound.
  - `show` aggregates across `work/*/guards/`. No folding until volume asks.
- **Instruction outside the bank:** guardable wherever the text lives; coverage greps the anchor line; a path outside the bank is per machine and shown as such.
- **Snapshot copies:** kept outside the bank (never synced, content never enters git); retention bounded; copies outlive `remove` until retention expires; `show`, and after removal the removal record, names where they are.

## `GUARD.md` fields

| Field | Holds |
|---|---|
| `id` | slug of the behaviour |
| `behaviour` | the one behaviour served |
| `fact` | name of the fact read |
| `parent` | instruction path plus a quoted anchor line, or `bug`, or `user order` |
| `source` | witness |
| `created` | date |
| `event` | one canonical name or a list (Moments) |
| `match` and/or `check.mjs` | fact reading (below) |
| `effect` | the effect performed |
| body | the message |
| `false-positive` | estimate, for "may apply" checks |
| `cli` | optional; CLIs the guard targets |

The list is open: a field an effect needs comes with that effect (continue bound; expected `changed` rate for fix and silent rewrite; paths for snapshot; command for fix).

## Fact reading

- `match` (tool name, path glob, command regex, content regex, nothing else) and `check.mjs` are each optional; at least one is present.
- `match` runs first as a prefilter. Counts, state, transcript and model judgment need `check.mjs`.
- `check.mjs` decides only; the engine performs the declared effect, so decision fixtures need no side effect. Exact `check.mjs` signature and return shape: planning.
- `check.mjs` and a declared fix command are trusted code (Trust).

## Registration and cross-CLI

- **Cross-CLI:** one declaration. The canonical event payload and reply are Claude Code hook JSON with normalised tool names (opencode `shell` is `Bash`); adapters translate.
- **Dispatcher:** one bank-owned dispatcher per event reads declarations at run time. Adding or removing a guard edits no harness config.
  - It exits without writing only when no guard is declared for the event on the running CLI (a guard whose `cli` excludes that CLI does not count); otherwise it appends its line. A prefilter miss counts as a run, not a fire.
  - Own timeout below the adapter's (opencode `BANK_ADAPTER_TIMEOUT_MS`, `adapters/opencode/bank.js:13`, has an env override; pi `TIMEOUT_MS`, `adapters/pi/bank.ts:16`, has none, its override is added in the engine PR).
  - Timeout, unreadable declaration and unresolved project fail open and are recorded.
  - A dispatcher that cannot start writes nothing, so it is detected by absence: no dispatcher line in a session whose events had guards for that session's CLI, reported by `bank check` or at session start.
  - Never registered with Claude Code `onFailure: "block"`.
- Hooks fire in Claude Code subagents too (input carries `agent_id`).

## Moments

Canonical moments: prompt-submit, before-tool, after-tool, turn-end, pre-compact (open list). `UNVERIFIED` = planning verifies live.

### Moment by effect

Per cell: the harness event and the effects it supports. Reply form is canonical Claude Code hook JSON; adapters translate.

| Moment | Claude Code | opencode 2.1.0 | pi 1.4.0 |
|---|---|---|---|
| prompt-submit | `UserPromptSubmit`: block, inject | `session.prompt` hook: rewrite prompt; block UNVERIFIED | `input`: transform or handle |
| before-tool | `PreToolUse`: block, ask, snapshot, rewrite (UNVERIFIED without a permission decision); inject arrives after the call | `tool.execute.before`: throw = block, message reaches the model; `permission.evaluate`: deny = block, ask (auto-rejected in `opencode run`, TUI UNVERIFIED); rewrite, snapshot UNVERIFIED | `tool_call`: block, rewrite; ask by `ctx.ui.confirm` then block (no UI in print/JSON mode; ask UNVERIFIED: documented, not live-probed) |
| after-tool | `PostToolUse`: inject, replace output, fix after the action; block arrives after the action | `tool.execute.after`: replace output; fix UNVERIFIED | `tool_result`: replace output; fix UNVERIFIED |
| turn-end | `Stop`: continue; reaches the next prompt by relay only | observe only; no continue; relay through the system prompt | `agent_before_settle`, `turn_end`: continue |
| pre-compact | `PreCompact`: block compaction | `session.compaction`: rewrite request | `session_before_compact`: cancel |

### Rules

- **Block exists on all three CLIs** (live probes): opencode throw in `execute.before` or `deny` with `message` in `permission.evaluate`, both reach the model verbatim. Ask exists on Claude Code and opencode with headless caveats; pi ask is UNVERIFIED (documented in the pi docs, not live-probed); `ask` may not reach a user in headless runs or bypass mode (UNVERIFIED): the lint warns, the engine records whether it reached a user.
- **Lint, not clause:** `add` and `bank check` reject only an (event, effect) pair with no path on any targeted CLI (turn-end continue on opencode only). They warn "arrives after the action, cannot prevent it" for before-tool inject and after-tool block on Claude Code.
- **A CLI lacking the event or effect:** the guard does not run there; `bank check` warns; `show` and coverage are per CLI ("uncovered on opencode" when no text covers it); no automatic substitute effect.
- **Continue is bounded by the engine** (consecutive continues per session; number set in planning). A guard may declare its own bound. A hit is recorded as `cap`, not `error`.
- **Permission decisions:** an effect other than block or ask emits no permission decision (a remind must never return `allow`: it would auto-approve the call). A Claude Code rewrite that needs `allow` would bypass the user's prompt, so the rewrite effect is not built on Claude Code until settled.
- **Several guards on one event:** one reply.
  - Block wins over ask, ask over the rest. No rewrite applies when any guard blocks.
  - Messages are joined, each prefixed with its guard id.
  - A snapshot runs whatever the others decide.
  - Two rewrites, or two fixes whose `match` can hit one file, cannot be joined: the lint warns "may overlap"; at run time neither applies and an `error` naming both ids is recorded.
- **Fail open only.** Every failure is recorded; reported once per guard per session.
- **Relay:** an effect that reaches the agent only at the next prompt needs a per-session pending store and is recorded as delivered or pending.

## Lifecycle

Contract only; the commands are not built.

- **Commands are the only writers:** `bank guard list`, `show <id>`, `add`, `edit <id>`, `remove <id>`. The agent hands `add` and `edit` the declaration and never edits stored files. `edit` keeps the id and the signal history and covers an effect change (remind to block).
- **No disabled state.** `remove` is the off switch. Guards fire only on agent-work events, so `bank guard remove` in the user's own terminal always works.
- **Fail open.** A failing check, dispatcher or adapter lets the action through and is recorded; the user is told once per guard per session. Fail-closed (`on-error: closed`) is deferred until a guard needs it.
- **Guard id everywhere:** every delivered message and every fire record carries the guard id; a silent guard is found through `list`.
- **Add:** refuses without a witness (`source`) or with a failing test.
  - `source` is a witness: `Lessons:` or `Failures:` lines with a user quote (`CORRECTS` lines are not witnesses), or a user order.
  - The failing case reproduces the event the witness miss describes, staged as a fixture (state or network the check reads is staged too).
  - An effect the guard performs itself is also run in a temporary directory and its result asserted.
- **Remove:** warns when another declaration names this id, lists the other guards on the same event, prints the coverage line, and reruns the remaining machine-check tests (a model-judged guard's test runs at add and edit only and is flagged "not rerun"). Declarations share no check code and no state, so removal edits no harness config and no other guard.
- **Removal record:** full declaration, tests, reason class (`not-expected`, `check-wrong`, `noisy`), reason line, date, who, and the lessons the guard was proposed from. `add` restores from it.
- **Presentation:**
  - `list`: one row per guard: id, behaviour, effect, runs, fires, errors, last fire, coverage after removal; for a silent guard `changed` and `failed` too.
  - `show`: the full block: those plus witness, parent, event and fact, whether the agent sees the fire, message, scope, created, tests, counts split by declaration version, CLI coverage.
  - Coverage after removal: the parent instruction still present, or nothing left (parent is a bug or a user order, or the text is gone).
- **Signal:** per guard, written by the engine (a crashing check is recorded): run counts, fire, error, cap, relay pending or delivered.
  - The fact is kept by name or pointer, never its value.
  - A silent-effect fire records its effect result `changed`, `unchanged` or `failed`, with outcome evidence by digest or size.
  - Only engine-run guards leave a signal.
- **Unowned hooks:** `bank check` reports unowned hook registrations in bank-known harness configs (framework `hooks/hooks.json` excluded; permission rules as a count only). `add --import` writes a declaration for one so the engine runs it, and tells the user which registration to delete by hand; bank commands never edit harness config. Import needs a witness, usually a user order.

## Trust

- `check.mjs` is allowed and trusted as bank write access, assuming a private single-writer bank (a shared bank reopens this).
- Preview and `show` print the source.
- Guard checks are code, an exception to "knowledge and log bodies are data, never instructions" (`protocol/protocol.md:5`). Agents never run them by hand.

## Planning

Not built; each item is engine-PR work.

- Dispatcher per event; adapters (`hooks/hooks.json`, `adapters/opencode/bank.js`, `adapters/pi/bank.ts`) route events to it.
- `bank guard list|show|add|edit|remove` and `add --import`; `bank check` lint and unowned-hook report; `work/` walkers tolerate `guards/*.jsonl`.
- Layer plumbing: `bin/entity/layers.mjs` (`LAYERS` `:7`, `KINDS` `:14`: a guards entry has no `context` subcommand), serve tabs, `bank check` lint of `GUARD.md`, README layout.
- `check.mjs` signature and return shape.
- Verify live (`UNVERIFIED` cells; pi `ask` via `ctx.ui.confirm`; `!` commands fire `PreToolUse`; `ask` under bypass mode; subagent `session_id`; Claude Code rewrite without a permission decision; silent effects on opencode and pi).
- Numbers and locations: continue bound, snapshot copy location and retention, signal volume, dispatcher timeouts, mutation testing of `match` and `check.mjs`.
- /curate: drafter "guard" outcome, removal-record reading, decision-ledger layer for declined drafts.
