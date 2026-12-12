# 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand

- **Status:** accepted (proposals [2026-11-01-guard-definition-and-management](../proposals/2026-11-01-guard-definition-and-management.md), [2026-11-06-guard-boundary-and-effect-model](../proposals/2026-11-06-guard-boundary-and-effect-model.md), [2026-11-06-guard-engine-v2](../proposals/2026-11-06-guard-engine-v2.md); all merged: merged = accepted, `docs/adr/0039-work-layer-derived-states.md:24`)
- **Date:** 2026-11-14
- **Source:** the three proposals; wayfinder `docs/wayfinder/guard-definition/`, `docs/wayfinder/guard-boundary/`, `docs/wayfinder/guard-self-producing-effects/`.

  > Update (2026-11-28): `docs/wayfinder/guard-definition/`, `docs/wayfinder/guard-boundary/`, and `docs/wayfinder/guard-self-producing-effects/` were removed in commit `e4608bcb` (lines 13, 26-27, 58, and 71 also cite these removed directories).

- **Relates to:** ADR 0032 holds the fifth layer `guards/<scope>/` (`docs/adr/0032-memory-bank.md:3`); the witness rule for `source` is at `prompts/prompts/protocol/glossary.md:125` and `docs/proposals/2026-11-01-guard-definition-and-management.md:108-109`.
- **Mechanics:** cells, lint, reply, signals and limits live in `docs/spec/memory/guards.md`; this ADR says why.

## Context
- Some instructions fail while their text is in the prompt: two skills fired 0 of 8 on sonnet (`docs/proposals/2026-11-01-guard-definition-and-management.md:12-13`).
- The framework shipped checks that steer behaviour but had no concept for them, and each new check meant framework code and a PR (`2026-11-01-guard-definition-and-management.md:14-15`).
- The first engine admitted 8 effects and silent background runs; `fix` brought child processes, hashing, races and silent failures (`docs/proposals/2026-11-06-guard-boundary-and-effect-model.md:14-17`).
- Automated guard drafting produced noise, because real guards carry domain exceptions and engine needs (`2026-11-06-guard-boundary-and-effect-model.md:19`; `docs/wayfinder/guard-boundary/07-passive-guard-writing.md:12`).
- The user then ordered the engine rebuilt, keeping only the definition (`docs/proposals/2026-11-06-guard-engine-v2.md:12-13`).

## Decisions

1. **Definition:** a guard is what passes the three conditions in `prompts/protocol/glossary.md` "Guard"; classify a check by those conditions, never by its mechanism, owner or the source of the behaviour (`prompts/protocol/glossary.md:120-123`; `2026-11-01-guard-definition-and-management.md:30-37`).
   - Rejected: hard/soft as the split - a reminder the agent may ignore still steers it, and "enforced" misclassified every inject case (`2026-11-01-guard-definition-and-management.md:59`).
   - Rejected: "no model judgment" - gates on implementation; determinism goes to admission (`:60`).
   - Rejected: "breaks the behaviour" - fits only "avoid" behaviours (`:62`).
   - Rejected: repeated failure as a condition - origin, not nature (`:65`).
   - Rejected: parent must be a rule or skill - a recurring bug or user order can be the parent (`:66`).
   - Rejected: "any hook that helps an instruction be done" - admits rule loading and unconditional sync (`:68`).
   - Rejected: guard as a field in the instruction's file, or framework code only - the parent may be a bug or order, and code means a PR per guard (`:70`).
2. **A guard changes agent behaviour; it never produces the outcome itself:** a check that runs a command to produce an outcome is a native git or CLI hook, not a guard (`docs/wayfinder/guard-self-producing-effects/map.md:32`; `prompts/protocol/glossary.md:123`; `2026-11-06-guard-engine-v2.md:128-129`).
   - Rejected: a `script` or self-producing effect - ""nếu vậy chạy script nằm ngoài guard vì nó ko change agent behavior" (user 2026-11-06, `docs/wayfinder/guard-self-producing-effects/map.md:32`).
3. **Two effects, `block` and `inject`:** a guard either stops the action or puts its message in the agent's context (`2026-11-06-guard-boundary-and-effect-model.md:50`; `docs/wayfinder/guard-boundary/03-effect-properties.md:23-34`).
   - Rejected: `fix` - made the engine disproportionately complex (child processes, timeout budgets, hashing, overlap detection, races, hidden changes) (`03-effect-properties.md:24-26`).
   - Rejected: `log` - acts on nothing before the next step (condition 3); transcripts already hold the telemetry (`2026-11-06-guard-boundary-and-effect-model.md:62-63`).
   - Rejected: silent effects - a guard must give feedback before the agent's next step (`2026-11-06-guard-boundary-and-effect-model.md:17`; `03-effect-properties.md:31-34`).
   - Rejected: `ask`, `continue`, `replace`, `rewrite`, `snapshot` - disabled in the boundary proposal (`2026-11-06-guard-boundary-and-effect-model.md:64-65`), then deleted with `DISABLED_EFFECTS` (`2026-11-06-guard-engine-v2.md:111`); rationale not recorded per effect.
4. **One effect per guard:** a need for both effects at one moment is two guards (`2026-11-06-guard-engine-v2.md:51`).
   - Rejected: several effects per guard with a check-chosen effect - existed only for the dropped before-tool inject (`2026-11-06-guard-engine-v2.md:135`).
5. **Parity: one declaration runs alike on every CLI:** a routed cell gives the same outcome everywhere, and a CLI that cannot route a cell is a recorded limit, not a per-guard choice (`2026-11-06-guard-engine-v2.md:25-26,48`).
   - Rejected: a `cli` field on the guard - alike is settled (`:48`).
   - Rejected: a lint error on a guard targeting an unrouted cell - would force the `cli` field back (`:137`).
   - Rejected: a per-CLI route table - rebuilds `PATHS` (deleted); adapter-only limits - `bank check` cannot warn (`:38`).
   - Rejected: opencode pre-compact block by throw - kills the run (`:136`).
   - Rejected: stacked PRs per CLI - main would hold unlike CLIs between merges (`:133`).
   - The sixth cell, `subagent-start` inject, was added 2026-11-07 (commit 29db1fc8); no proposal records it: rationale not recorded.
6. **Moment names are stable:** keep the existing moment names, because Claude Code runs hooks from a plugin copy refreshed only by `bank setup` (`2026-11-06-guard-engine-v2.md:42-43`).
   - Rejected: renaming to `pre-tool`, `post-tool`, `compact` - silent Claude outage until `bank setup` (`:134`).
7. **after-tool means after a successful tool call** (`2026-11-06-guard-engine-v2.md:95-98`).
   - Rejected: routing `PostToolUseFailure` to after-tool - extends the event format for no current guard (`:99`).
8. **One reply per event, delivered at once:** a dispatch gives the CLI one reply per event; fold and ordering rules live in `docs/spec/memory/guards.md` "4. Reply" (`2026-11-06-guard-engine-v2.md:57`).
   - Rejected: an inject queue drained at the next prompt (`2026-11-06-guard-engine-v2.md:6`): rationale not recorded.
9. **A check decides; the engine performs the effect** (`2026-11-01-guard-definition-and-management.md:176`; `2026-11-06-guard-engine-v2.md:49`).
   - Rationale not recorded beyond "decision fixtures need no side effect" (`2026-11-01-guard-definition-and-management.md:176`).
10. **Checks are trusted code:** `check.mjs` is allowed and trusted as bank write access, assuming a private single-writer bank (`2026-11-01-guard-definition-and-management.md:184,230`).
    - Rejected for now: data-only matchers - kept as the alternative if the bank becomes shared (`:184`).
11. **Fail open, record, tell once:** a failing check or dispatcher lets the action through, is recorded, and the user is told once per guard per session (`2026-11-01-guard-definition-and-management.md:126-128,231`; `2026-11-06-guard-engine-v2.md:59-60`).
    - Rejected for now: fail-closed - deferred until a guard needs it; cost accepted: a broken secret-blocking guard lets content through (`2026-11-01-guard-definition-and-management.md:129,231`).
    - Rejected: silent fail-open without logging (`2026-11-06-guard-boundary-and-effect-model.md:85`).
    - This holds as intent; today's gaps are in `docs/spec/memory/guards.md`: "Recorded CLI limits" (opencode shows no failure notice) and the gap that the error kind is not named.
12. **Declarations are read at run time:** one bank-owned dispatcher per moment reads the guard folders, so adding or removing a guard edits no harness config and no other guard (`2026-11-01-guard-definition-and-management.md:147,179`).
    - Rationale for the alternative's rejection not recorded beyond "framework code means a PR per guard" (`:70`).
13. **Guards are written only on the user's order, by hand, then `bank check`** (`2026-11-06-guard-engine-v2.md:64-70`; `docs/wayfinder/guard-boundary/07-passive-guard-writing.md:22-30`).
   - The user's order includes agreement to a guard the agent proposed in text (`prompts/protocol/protocol.md:47`).
    - Rejected: /curate drafting guards (PR 265 closed) - real guards carry exceptions and engine needs (`07-passive-guard-writing.md:12,26-27`).
    - Rejected: "propose when the user corrects the same behaviour twice" - a formulaic trigger (`07-passive-guard-writing.md:29`).
    - Rejected: `bank guard add`, `edit`, `remove`, removal records and atomic writes - no skill, agent or hook called them; bank git keeps history (`2026-11-06-guard-engine-v2.md:64,68`).
14. **A fire record names the guard and effect, never the fact's value** (`2026-11-01-guard-definition-and-management.md:157`; `docs/spec/memory/guards.md:34`); rationale not recorded.
    - Amended 2026-12-12 (LBF-265, A14): `detail` may carry the fact's value (a count, a path), clipped to 200 chars; the fire record copies `detail` (`bin/entity/guard-signal.mjs`).

15. **A check keeps its state only in `ctx.state`:** the bank owns declaration and policy, the engine owns the runtime state, and a check imports nothing from the framework (`2026-11-06-guard-boundary-and-effect-model.md:34,73-83`; `2026-11-06-guard-engine-v2.md:49`; `prompts/protocol/guard.md:33,43`).
    - Rejected: dynamic-import hacks (`import(join(BANK_FRAMEWORK, ...))`) - eliminated by the engine-owned state (`2026-11-06-guard-boundary-and-effect-model.md:83`).

## Superseded
- Condition 3 "or itself produces the outcome of that behaviour" (`2026-11-01-guard-definition-and-management.md:22`), and the silent effects admitted with it (`:35`): replaced by decisions 2 and 3.
- Proposal management: in-session and /curate proposing, `add`/`edit`/`remove`, `.removed/` records, coverage, `parent`, `false-positive`, `cli` fields (`2026-11-01-guard-definition-and-management.md:103-166,227`): replaced by decision 13 and v2 (`2026-11-06-guard-engine-v2.md:6`).
- Boundary proposal: `fix` kept (`docs/wayfinder/guard-boundary/map.md:48`), multi-effect declarations, inject queue, "write through bank guard CLI" (`2026-11-06-guard-boundary-and-effect-model.md:33,55,99-103,121`): replaced by decisions 3, 4, 8 and 13.
- Signal kinds `pending`, `delivered`, `cap`: dropped with the queue and an unwritten bound (`2026-11-06-guard-engine-v2.md:76`).

## Consequences
- A broken guard never blocks work; its protection is gone until fixed (`2026-11-01-guard-definition-and-management.md:231`).
- Some cells fall short of "alike" on some CLIs; the list lives in `docs/spec/memory/guards.md` "Recorded CLI limits".
- Running a command on an event is outside the guard layer and needs a native hook (decision 2).
