# Guard engine v2

Status: approved by the user 2026-11-06.
Date: 2026-11-06.
Amends: `docs/adr/0032-memory-bank.md` (add to its "amended by" list), `docs/spec/memory/guards.md`, `docs/spec/memory/adapters.md`, `protocol/guard.md`, `protocol/protocol.md`.
Supersedes: in `docs/proposals/2026-11-01-guard-definition-and-management.md` and `docs/proposals/2026-11-06-guard-boundary-and-effect-model.md`, the inject queue, the management commands, `.removed/` storage, coverage, and the `parent`, `false-positive` and `cli` fields.
Backlog: `feat-guard-engine-v2`.
Evidence: `docs/research/cli-effect-parity/matrix.md` (CLI capability per moment and effect, probed live).

## 1. Goal

User, 2026-11-06: "đập hết phần engine, guard làm lại chỉ giữ định nghĩa".
The guard definition in `protocol/glossary.md` (`Guard`) stays unchanged; the engine is rebuilt.
Claude Code, opencode and pi behave alike on five cells: block at prompt-submit, before-tool, pre-compact; inject at prompt-submit, after-tool.

**Parity gaps accepted (user signed off 2026-11-06).** Three cases fall short of "alike" in outcome, not only in where the reason lands:
- opencode pre-compact block: not routed, compaction proceeds (the throw kills the run, `matrix.md:35`).
- pi pre-compact block on `overflow`: not routed, compaction proceeds (`adapters/pi/bank.ts:205`).
- Claude Code pre-compact block on auto-compact: unverified (`matrix.md` Not verified).

## 2. Decisions

### 2.1 Parity

- **Alike.** The same cell gives the same outcome on every CLI: the action is blocked, or the context reaches the model.
  Where a block reason lands is a CLI limit, recorded, not a parity gap.
- **Recorded CLI limits.**
  The prompt-submit block reason reaches the user on Claude Code and is lost on opencode (`UnexpectedStatus: 500`) and pi (`matrix.md:38`).
  A pre-compact block reason never reaches the model (`matrix.md:52`).
  opencode pre-compact block is not routed: the throw kills the run (`matrix.md:35`).
  pi pre-compact on `overflow` is not routed (`adapters/pi/bank.ts:205`).
  These two, and Claude Code auto-compact (unverified; the smoke covers manual `/compact` only), are the outcome gaps of §1.
- **Cells in code.** One `CELLS` map in `bin/entity/guard.mjs`: `{'prompt-submit': ['block','inject'], 'before-tool': ['block'], 'after-tool': ['inject'], 'pre-compact': ['block']}`; `EFFECTS = ['block','inject']`.
  Lint errors on any (event, effect) pair outside `CELLS` (a dropped cell such as before-tool inject); the dispatcher skips such a pair and records an `error` signal.
- **Limits in code.** One small `UNROUTED` list beside `CELLS`, today one entry `{cli: 'opencode', moment: 'pre-compact', effect: 'block'}`.
  Only `bank check` reads it, to warn when a guard targets an unrouted cell.
  A test asserts the opencode adapter has no `pre-compact` guard call, so the list cannot drift.
  Rejected: a per-CLI route table (rebuilds `PATHS`); adapter-only (`bank check` cannot warn).

### 2.2 Guard format

- **Moment names stay** `prompt-submit`, `before-tool`, `after-tool`, `pre-compact`.
  Reason: Claude Code runs hooks from the plugin copy, refreshed only by `bank setup` (`pluginHookWarns`, `bin/feature/check.mjs:122`; `CLAUDE.md` Rules; cache dirs keyed by commit under `~/.claude/plugins/cache/luna-bank/luna-bank/`); a renamed moment would silently disable Claude guards until setup.
  `turn-end` is removed.
- **Event and reply format:** Claude Code hook JSON, as today; adapters normalise to it (`docs/spec/memory/guards.md:45`).
- **Frontmatter kept:** `id`, `behaviour`, `fact`, `source`, `created`, `event` (one or a list), `effect` (exactly one), the four `match-*` keys.
  At least one `match-*` key or a `check.mjs`.
- **Frontmatter dropped:** `parent`, `false-positive` (served `remove` and coverage), `cli` (alike is settled).
- **check.mjs:** `(event, ctx) => boolean | {fire, detail?}`; `effect?` and `rewrite?` dropped; `ctx.state.dir` stays; isolated child, timeout `BANK_GUARD_CHECK_TIMEOUT_MS`, fail-open.
  The event carries `agent_id` through to the check and the signals.
- **One effect per guard.** prompt-submit is the only cell with both effects; two guards cover it.

### 2.3 Dispatch and reply

- `bank guard run <moment> --cli <x>`: read guards, filter by event and `match-*`, run checks, compose one reply, record signals.
- An unknown moment (stale cache calling `turn-end`) exits 0 with no output.
- **Reply:** block wins over inject; inject messages fold into the block reason; every line is prefixed with its guard id.
- **No runtime message cap:** the cap belonged to the queue; `bank check` lints the body length instead (2000 chars); `detail` stays clipped at 200.
- **Failure notice kept:** the first failure of a guard in a session adds a `systemMessage` (`bin/feature/guard-dispatch.mjs:94-95`, marker `firstError` in `bin/feature/guard-limits.mjs:11`); all three CLIs already surface it (opencode stderr `adapters/opencode/bank.js:91`, pi `tell` `adapters/pi/bank.ts:90`), except pi without a UI (`-p`), where `tell` is silent: a recorded limit; the signal still records the error.
  Reason: keeping it is the smaller change.

### 2.4 Authoring

- `bank guard add`, `edit`, `remove` are deleted; no skill, agent or hook calls them (wired only in `bin/registry.mjs:15-17`, `bin/cmd/guard.mjs:7-9` and the protocol).
- Guards are edited by hand, then `bank check`.
- `bank check` gains: witness shape (`witnessProblem`, moved out of `bin/entity/guard-write.mjs:29-44`), fixture rerun (`runFixtures`, today called only from add/edit/remove), and a secrets scan of fixture `.json` and `check.mjs`.
  Witness shape and the secrets scan join the synchronous `checkData()` (`bin/feature/check.mjs:131`); the fixture rerun is async and runs guard code, so it is a separate step in `bin/cmd/check.mjs` only, not on the `setup` and curate-commit callers of `checkData()`.
- Atomic write, write-side versions and `.removed/` are dropped; bank git keeps history.
  The content-hash `version` stays in signals (`bin/entity/guard-signal.mjs:23`): it costs nothing and is the only per-edit tally.
- `protocol/protocol.md:47` becomes: on explicit user order only; edit `guards/` by hand, then `bank check`.
- `bank guard list` and `show` stay and print event, effect, version and signal counts; the coverage column, the per-CLI coverage lines, `parent:` and `false-positive:` output go (`bin/entity/guard-view.mjs:51-74`, `bin/feature/guard-list.mjs:15,19`, `bin/feature/guard-show.mjs:24-44`).

### 2.5 Signals

- Kinds kept: `run`, `fire`, `error`, and the per-session `dispatcher` record.
- Dropped: `pending`, `delivered` (written only by the inject queue, `bin/feature/guard-inject-queue.mjs:24,46`), `cap` (listed in `SIGNAL_KINDS`, `bin/entity/guard-signal.mjs:10`; no writer in `bin/`).
- `list` and `show` tolerate old `pending` and `delivered` records; orphaned queue files are deleted.
- `dispatcherAbsence` (`bin/feature/check.mjs:77-95`) keeps its before-tool scope and loses its `cli` filter.
  Rejected: widening it to after-tool; `pull-main` (`created: 2026-11-05`) would then warn for every opencode session before this PR, which had no after-tool route.

### 2.6 Adapters, per cell

| Cell | Claude Code | opencode | pi |
|---|---|---|---|
| prompt-submit block | `UserPromptSubmit` `decision:"block"` | throw in `session.hook('prompt')` | `input` `{action:'handled'}` |
| prompt-submit inject | `additionalContext` | append to `e.prompt.text` | `input` `transform` |
| before-tool block | `PreToolUse` `permissionDecision:"deny"` | throw in `execute.before` | `tool_call` `{block,reason}` |
| after-tool inject | `PostToolUse` `additionalContext` | push `{type:'text'}` to `e.result.content` | append to `content` |
| pre-compact block | `PreCompact` `decision:"block"` | not routed (limit) | `session_before_compact` `{cancel:true}` |

- opencode spawns the dispatcher asynchronously, never `execFileSync`.
- The `ask` path is removed from the opencode and pi adapters.
- Removed: the `guard run turn-end` entry of the `Stop` block in `hooks/hooks.json` (its sibling `context-check` entry stays) and the pi `agent_before_settle` handler (guard only; pi `context-check` runs at `agent_settled`).
- pi `-p` mode fires prompt-submit (`docs/research/cli-effect-parity/pi.md:72`): no limit to record.
- **after-tool means after a successful tool call.**
  Claude Code `PostToolUse` fires only on success; failures go to `PostToolUseFailure` ("Run after tool fails", Claude Code 2.1.318 binary), which stays unregistered.
  pi `tool_result` carries `isError` and today fires on failures too (`adapters/pi/bank.ts:228-238` has no `isError` check): the pi adapter skips `isError` results; the opencode adapter skips error results of `execute.after` (behaviour on a failed tool is unprobed: the plan's opencode step probes it first).
  Reason: the canonical event is Claude's `PostToolUse` (no failure payload to add), and `pull-main` should not remind after a failed `gh pr merge`.
  Rejected: routing `PostToolUseFailure` to after-tool; it extends the event format for no current guard.

### 2.7 Delivery

- **One PR:** engine reworked in place per the keep/delete list below, the three adapters switched, one commit per task, `origin/main` merged often.
  Reason: a merge is live on opencode and pi at once (`bin/feature/setup.mjs:69,77`), so a stacked series would leave the CLIs unlike between merges.
- **Order:** engine, Claude Code, opencode, pi.
  opencode first among the others: it gains three routes (prompt-submit block and inject, after-tool inject), so it surfaces new limits early; pi is mostly re-pointing.
- **Smoke before merge, on worktree code:** a two-turn live smoke per CLI on all five cells (four on opencode), with throwaway guards in a temp bank plus a copy of `pull-main` in the new format (no `cli`, no `parent`) for after-tool inject; one case where block and inject fire on the same prompt-submit; one failing tool call that must not fire an after-tool guard.
  Claude: `BANK_FRAMEWORK=<worktree>` and `--settings <tmp>`; pi: `-ne -e <worktree adapter>`; opencode: a temp-dir plugin, with the global plugin kept from loading (the method is the plan's first opencode step).
- **Keep and delete, by file:**
  - Keep and trim: `bin/entity/guard.mjs` (`CELLS`, `UNROUTED`, two effects, no `turn-end`), `guard-match.mjs`, `guard-lint.mjs` (drop `parent` from `REQUIRED`, the `cli` and route logic), `guard-signal.mjs`, `guard-view.mjs` (no coverage), `bin/feature/guard-dispatch.mjs` (no queue drain), `guard-reply.mjs` (envelope from `CELLS`), `guard-check.mjs`, `guard-limits.mjs`, `guard-list.mjs`, `guard-show.mjs`, `bin/cmd/guard.mjs` (run, list, show).
  - Delete: `bin/entity/guard-effects.mjs` (`PATHS`, `ENVELOPE`, `DISABLED_EFFECTS`), `guard-removed.mjs`, `guard-write.mjs` (after `witnessProblem` moves to the lint), `bin/feature/guard-add.mjs`, `guard-edit.mjs`, `guard-remove.mjs`, `guard-inject-queue.mjs`, their tests, and the `add`/`edit`/`remove` lines of `bin/registry.mjs:15-17`.
  - Adapters: delete the `ask` verdict kind (`adapters/opencode/bank.js:27-31,73,103`, `adapters/pi/bank.ts:51,79`) and the pi `ask` branch (`adapters/pi/bank.ts:282-286`; lines 280-281 are the block returns and stay).
    Keep the opencode `permission.hook('evaluate')` deny backstop for a swallowed throw (`adapters/opencode/bank.js:72,97-105`), minus its `ask` arm: it is block path, and no evidence shows the throw is never swallowed.
  - Delete the `add`/`edit`/`remove` dispatch in `bin/cmd/guard.mjs:7-9`.
- **After merge:**
  1. Pull main into the main checkout.
  2. Edit `pull-main`: drop `cli: [claude, pi]` and `parent`; delete `guards/global/.removed/` (`pull-main`, `smoke-inject-queue`).
  3. Run `bank setup`.
  4. Run `bank check`.
- **Docs in the same PR:** `protocol/guard.md`, `protocol/protocol.md:47`, `docs/spec/memory/guards.md`, `docs/spec/memory/adapters.md`, `docs/map.md`; regenerate the module catalog (`node tools/module-catalog.mjs`, drift test `tools/module-catalog.test.mjs`); ADR 0032 status line gains this proposal; no new ADR.

### 2.8 Out of scope

- The tool-call cap (backlog `feat-tool-call-cap-guard`) needs nothing more from the engine.
  It fits as two guards, one effect each: a `before-tool` block at the cap and an `after-tool` inject warning at 80 percent.
  Each guard keeps its own counter in `ctx.state.dir`, keyed by `agent_id`; opencode gets the warning too.
  The item is rewritten later on the five cells.
- Running a command from a hook belongs to git or CLI hooks; graphify is done there (backlog `done/feat-git-hooks-graphify-extract-2026-11-06`, "no pull main, no guard").
  `pull-main` only reminds the agent, so it stays a guard with no planned replacement.

## 3. Rejected

- **Stacked PRs per CLI:** main would hold unlike CLIs between merges.
- **Renaming moments to `pre-tool`, `post-tool`, `compact`:** silent Claude outage until `bank setup`.
- **Several effects per guard:** existed only for the dropped before-tool inject.
- **opencode pre-compact block by throw:** kills the run.
- **Lint error on a guard targeting an unrouted cell:** would force a `cli` field back onto cross-CLI guards.
