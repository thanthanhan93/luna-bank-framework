---
label: wayfinder:map
status: closed
---
# Map: guard boundary and effect model

## Destination

An approved proposal `docs/proposals/2026-11-06-guard-boundary-and-effect-model.md`, Status "spec edits pending".
It records:
- **Guard boundary:** what the guard engine supports today, whether tool-cap and pull-main meet the Guard definition, and how the engine supports them.
- **Effect properties:** the definition of each effect.
- **Tool-cap ownership.**
- **Engine refactor shape.**
- **`protocol/guard.md` split.**
- **Passive guard writing.**

Nothing is built on this map; implementation goes to backlog items.

## Notes

- Backlog item: `discuss-guard-boundary-and-effect-model` (branch `guard-boundary-1106`).
- Terms (user 2026-11-06):
  - **Guard declaration:** `GUARD.md`, `check.mjs`, `fixtures/`, the part a guard author writes.
  - **Guard engine:** the dispatcher, the effect modules, lint and `PATHS`, the part that runs guards.
  - Do not say "guard template".
- **Guard boundary** (user 2026-11-06): the engine's current capabilities, plus whether tool-cap and pull-main meet the Guard conditions and, when they do, how the engine supports them.
- **Evidence:**
  - PR 271 (`tool-call-cap-guard-1105`): list effect, check-chosen effect, fixture `env`, counter state in `bin/feature/tool-cap.mjs`, opencode `agent_id`.
  - PR 272 (`pull-main-bank-guard-1105`): path-less `fix`, result `ran`, fix stdout as a message, opencode after-tool route.
  - Diagram: bank `work/luna-bank-framework/docs/2026-11-06-guard-engine-limits-pr271-272-design.html`.
- **Prior map:** `docs/wayfinder/guard-definition/` (Guard conditions, lifecycle, moments and effects).
- **Settled specs:**
  - Spec: `docs/spec/memory/guards.md`.
  - Proposal: `docs/proposals/2026-11-01-guard-definition-and-management.md`.
- **Skills to consult:**
  - `grilling` and `domain-modeling` for every grilling ticket.
  - `editing-agent-files` before any proposal text about `protocol/`.
  - Rule `definitions-state-positive-properties`.
- **Tracker:** local markdown, this folder; one file per ticket; `blocked-by`, `assignee` and `priority` in frontmatter; the frontier is picked by `priority`.

## Decisions so far

- [Guard capability inventory](01-guard-capability-inventory.md):
  - All 7 existing guards meet the three conditions; caveats on condition 3 for the claim reminder and PR 272's pull-main.
  - `main` lacks state across events, framework access for checks, and opencode/pi routing.
- [Guard boundary](02-guard-boundary.md):
  - Tool-cap and pull-main are guards; pull-main's fix must finish inside the hook.
  - Effects kept: block, inject (engine queues to the next prompt where no path), fix; ask, continue, replace, rewrite, snapshot disabled with spec notes.
  - Boundary = what `main` has plus 4 capabilities, cherry-picked from PR 271/272; a 3-point test for a new guard.
- [CLI effect verification](08-cli-effect-verification.md):
  - opencode and pi have an inject path at every moment; `PATHS` and the comment `bank.js:74` are the gap, not the CLIs (pi needs `display:true`).
  - Block and fix work on opencode and pi; a guard needs no `cli` declaration for block, inject and fix once `PATHS` is fixed.
  - Unverified: PR 272's fix route, opencode turn-end `queue`, pi parallel tool calls.
- [Effect properties](03-effect-properties.md):
  - Effects kept: block and inject only (`fix` is dropped completely; `pull-main` moves to inject or block).
  - No engine-side background execution or child processes; `SILENT_EFFECTS` eliminated.
  - Log is not a guard effect (violates condition 3; post-hoc transcript analysis like `session-analysis` covers telemetry).
  - Check-chosen effect from a declared list (e.g. `[inject, block]`).
- [Tool-cap ownership](04-tool-cap-ownership.md):
  - Bank guard owns the declaration and cap table/budget configuration (resides in bank).
  - Framework engine provides standardized cross-event state service (counter store in `~/.cache/luna-bank/tool-cap/`).
  - Missing framework path or state failure is logged to diagnostics/stderr, no silent fail-open.
- [Passive guard writing](07-passive-guard-writing.md):
  - Guard creation is strictly passive; curate drafter will not propose guards; close PR 265.
  - Guards are considered only when user asks or when user and agent collaboratively identify an observation that violates rules, subject to technical feasibility.
  - Drop the formulaic "propose when user corrects twice" trigger from protocol.
- [Engine refactor shape](05-engine-refactor-shape.md):
  - Centralize effect logic into an Effect Descriptor Table; delete `SILENT_EFFECTS` and `fix` runner.
  - First-class runtime state: engine passes `ctx.state` to checks; auto-stages ephemeral `/tmp` state in fixtures.
  - PR 271: Cherry-pick multi-effect support (`list(effect)` in lint, check-chosen effect, fixture `env`), then close PR 271.
  - PR 272: Close without merging (no `fix` infrastructure needed); re-implement `pull-main` as `inject` or `block`.
  - Inject queuing: Engine buffers injects at moments lacking direct CLI delivery and drains at next `prompt-submit`.
- [Protocol guard.md split](06-protocol-guard-split.md):
  - Detailed guard authoring guide moves to `protocol/guard.md` (read on demand when writing guards).
  - Always-loaded `protocol.md`'s `## Guards` slimmed to minimal defensive lines (location, checks are code / do not run by hand, write on user order via CLI).
  - Automated guard proposal triggers removed completely.



## Not yet specified

- **Glossary entry Effect:** whether the glossary needs one waits on effect properties.
- **Curate drafting guards again:** whether curate may draft guards again after the engine refactor waits on engine refactor shape and passive guard writing.

## Out of scope

- **Merging PR 271 and 272 and resolving their conflicts:** each PR's own work; the map reads them as evidence.
- **Building the refactor:** handed to backlog items once the proposal is approved.
