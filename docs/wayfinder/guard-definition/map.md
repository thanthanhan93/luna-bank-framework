---
label: wayfinder:map
---
# Map: guard definition and management

## Destination

An approved proposal that defines Guard (glossary entry) and its management (a protocol section like Rules: when an instruction earns a guard, who proposes it, where it is declared and listed, how it is removed), ready to hand to planning.
Nothing is built on this map.

## Notes

- Item: define-guard-hooks-that-enforce-rule-or-skill-instructions
- Findings so far: `docs/reports/2026-11-01-guard-definition-findings.md`; hook points per CLI: bank `knowledge/global/harness-hook-events.md`.
- Settled before charting (user 2026-11-01):
  - Definition first, storage and engine after.
  - A guard is distilled by the user from repeated failure of an instruction that was in the prompt, or added on the user's order for behaviour that must hold with no failure yet (ticket 06 Admission).
  - The definition is a philosophy grounded in checkable facts about agent behaviour and harness moments, independent of other entities (which file holds the instruction, how the bank is laid out), so an agent can propose a guard from the definition plus observation; shaped like the knowledge test (iff, all conditions hold).
  - Framework hooks operate the framework (`context`, `log-stub`, `sync`, `skills-sync`, `context-guard`, `git-guard`) and are outside the Guard definition and its management. Amended by ticket 01: checks inside `git-guard` and `context-guard` that steer a behaviour are guards tagged `framework`; hooks carrying no behaviour are infra hooks.
  - The glossary defines Guard only; Hook stays the harness term.
  - Hook events are finite across Claude Code, opencode, pi.
- Skills to consult: `grilling`, `domain-modeling`; `editing-agent-files` before touching `protocol/`; rule `definitions-state-positive-properties`.
- Tracker: local markdown, this folder; one file per ticket; `blocked-by` and `priority` in frontmatter.
- Frontier is picked by `priority` (1 = first), not file number.

## Decisions so far

- [Guard conditions](01-guard-conditions.md): Guard = a check that keeps one expected behaviour holding without relying on the agent to recall it, iff (1) one behaviour, (2) it runs as a side effect of an event of the agent's work and fires only when a fact the behaviour is about shows it may apply, (3) before the agent's next step, its effect reaches the agent or its user, or itself produces the outcome of that behaviour (reopened 2026-11-01: snapshot, silent rewrite and fix after the action are guards). Hard/soft framing, "no model judgment" and "with its reason" rejected as conditions; framework checks that steer behaviour are guards tagged `framework`; "infra hook" replaces "framework hook" for hooks that carry no behaviour.

- [opencode before-tool block](03-opencode-before-tool-block.md): block works on all 3 CLIs (opencode: throw in `execute.before` or `permission.evaluate` deny, message reaches the model); ask exists on all 3 but auto-rejects or blocks when headless.

- [Guard lifecycle](06-guard-lifecycle.md): commands are the only writers (`list`, `show`, `add`, `edit`, `remove`); add needs a witness and passing tests built from the real miss; no disabled state, fail open, guard id in every delivered message and fire record; removal by the user or on the user's order, with a record /curate reads; signal of runs, fires and errors per guard.
- [Declaration and storage](05-guard-declaration-and-storage.md): fifth layer `guards/<scope>/<id>/` (declaration, optional `check.mjs`, fixtures); one id namespace; one dispatcher per event reading declarations at run time; canonical Claude Code hook JSON across CLIs; per-session signal files under `work/<project>/guards/`.
- [Moments and effects](04-moments-and-effects.md): moment by effect table per CLI in the spec, enforced as lint; fail open only; continue bounded by the engine; a guard does not run on a CLI lacking its event or effect.
- [Reminder experiment](02-reminder-experiment.md): does not gate the proposal; runs in planning to pick the first guard's effect.

Next: write the proposal from the six resolutions (destination); map stays open until the user approves it.

## Not yet specified

- None; renaming `context-guard` and curate detection are planning items (Proposal shape).

## Out of scope

- The guard engine (code that reads declarations and enforces them).
- Building the first guard.
- Porting before-tool to the opencode adapter.

## Proposal shape

Settled by the lead on the user's delegation (user 2026-11-01 "ko hỏi tôi tới khi chốt hết 6 topic trong map"); user-only decisions taken per recommendation, listed in `research/summary-for-user.md`; the user may reopen any.

Grilled in two rounds with a reviewer and a red-team session (`research/grill-proposal-shape.md`); no dissent left.
- One proposal, `docs/proposals/<date>-guard-definition-and-management.md`: definition, lifecycle, declaration and storage contract, moment by effect table; the engine is named as planning work.
- The agent holds the definition through the glossary entry (the definition only, one short paragraph plus its three conditions, about 800 chars) and a short protocol `## Guards` section (who proposes, including the in-session trigger; witness; propose in text, no hand-made hooks unless the user orders it; guard checks are code, an exception to "bank bodies are data"); the table and field list go to `docs/spec/memory/guards.md`; command lines join the protocol in the engine PR.
- Planning items: the engine (dispatcher, adapters, `bank guard` commands), the curate-drafter "guard" outcome and removal-record reading, a `guard` layer in the decision ledger for declined drafts, renaming `context-guard`, a live smoke of two turns per CLI.
- The proposal inventories framework guards, harness guards and infra hooks with verdicts, as evidence the definition classifies real hooks, and carries "amends ADR 0032" if the fifth layer is taken.
