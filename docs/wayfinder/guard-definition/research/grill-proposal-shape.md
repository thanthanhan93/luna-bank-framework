# Grill: proposal shape and where the agent holds the definition, round 1

Process: `grilling-process.md`.
Settled, do not reopen: map destination (`../map.md`: an approved proposal defining Guard and its management, glossary entry plus a protocol section, ready for planning; nothing built); Guard definition (01); glossary entry and protocol section written only after the map is complete and the proposal approved (user 2026-11-01).
Inputs: resolutions of 06, 05, 04 (proposed, pending user); `remaining-questions.md` E1, E2 and sonnet Missing M4.

## P1. One proposal or two
Recommendation: one proposal, `docs/proposals/<date>-guard-definition-and-management.md`: definition, lifecycle, declaration and storage contract, moment by effect table; the engine (dispatcher, adapters, `bank guard` commands) is named as the build that planning takes, not designed.
Why: lifecycle, storage and moments are each other's inputs (06 routed to 05 and 04); splitting forces the user to approve half a contract.
User-only decision (remaining-questions E2).

## P2. Where the agent holds the definition
Recommendation: the glossary gets the Guard entry (one or two sentences plus the three conditions, Avoid terms); the protocol gets a `## Guards` section like `## Rules`: when a behaviour earns a guard (witness), who proposes (session, /curate), the commands, removal; the moment by effect table and field list live in a spec file (`docs/spec/memory/guards.md`) the protocol points to.
Why: glossary and protocol load every session, so every agent holds the definition and the proposing path (the user's "agent holds the definition, working together is easy"); the table is reference read at proposal time, so it stays out of the always-loaded budget.
User-only decision (remaining-questions M4).

## P3. /curate drafter knows guards
Recommendation: the proposal lists the curate-drafter change (fourth outcome "guard", reads removal records) as a planning item, not a protocol edit made now.
Why: the drafter prompt is a product prompt (`agent-skills/curate/agents/curate-drafter.md`), changed only through planning.

## P4. Rename `context-guard`
Recommendation: rename in the build, listed in the proposal's planning items (for example `context-check`); its checks stay guards tagged `framework` meanwhile.
Why: the word guard should name the concept; renaming now touches code and hooks outside this map's scope.

## P5. Existing framework checks
Recommendation: the proposal lists the `framework` guards found (git-guard's three checks, context-guard's checks, `turnNudge()`) with their behaviour, so `list --all` has its table from day one; their lifecycle stays PRs.

## P6. Order of writing after approval
Recommendation: proposal approved, then glossary entry and protocol section in one PR (editing-agent-files skill, `bank check`), then planning for the engine.
Why: user order 2026-11-01 ("dồng ý thực hiện sau hoàn thành map").

## Round 1 verdicts

### Reviewer (e4)
- Agree: P1, P3, P4, P6 (plus planning item: live smoke of the dispatcher, two turns per CLI, bank rule `live-smoke-before-merge`).
- P2 amend (cost): `protocol.md` 6469 and `glossary.md` 4986 chars count in the opencode budget (`bin/feature/context.mjs:16`, OC_MAX 28000), rules shed first; glossary entry about 600 chars, protocol `## Guards` only who proposes, commands, preview fields; table and fields in the spec.
- P5 amend: purpose is evidence that the definition classifies real hooks; drop the `list --all` tie.
- Missing: ADR 0032 amendment line (a new layer), glossary "four layers" change.

### Red-team (70)
- Agree: P1, P3, P4.
- P2 amend: every always-loaded line pushes rules toward shedding (`context.test.mjs:263`); give `## Guards` a size budget checked by `bank check`; keep the in-session trigger ("user corrects the same behaviour twice") there, it is self-hidden.
- P5 amend: also list harness guards and the infra-hook classification (`context`, `log-stub`, `sync`, `skills-sync`).
- P6 amend: a protocol section landing before the engine tells sessions to run commands that do not exist; agents improvise hand-made hooks; ship the section with the commands, or word it "propose in text only" until the engine merges.
- Missing: subagent events and session ids.

## Lead resolution, round 1

Taken:
- **P1:** one proposal; the engine is named as planning work.
- **P2:** glossary entry is the definition only (about 600 chars); protocol `## Guards` holds who proposes (including the in-session trigger), the witness, and the add and remove path in a few lines; the moment by effect table and field list go to `docs/spec/memory/guards.md`.
- **P3, P4:** planning items (curate-drafter outcome "guard" and removal records; rename `context-guard`).
- **P5:** the proposal lists framework guards, harness guards and infra hooks with verdicts, as evidence the definition classifies real hooks.
- **P6:** after approval: glossary entry plus a protocol section that says to propose guards in text and never add hooks by hand; the command lines join the protocol in the engine PR; planning item: live smoke of the dispatcher, two turns per CLI.
- **ADR 0032:** the proposal carries "amends ADR 0032" (fifth layer) if the user takes S1.

Disputed, sent to round 2:
- **P2 size check (70):** lead: no new `bank check` budget for one section; the context budget already warns `rules not loaded (budget)` when total load overflows, and the proposal states the section's target size.

## Round 2 verdicts

### Reviewer (e4)
- P2 agree, no new check: `bin/feature/check.mjs:106-111` already bounds glossary and protocol outputs (warn at `OUT_WARN` 9000), `bin/feature/context.mjs:58` subtracts them from `OC_MAX` 28000; protocol headroom about 2.5k chars; state the target size.

### Red-team (70)
- Concedes P2; P6 amend: "never add hooks by hand unless the user orders it" (bare "never" conflicts with the user-order path and `add --import`).

## Lead resolution, round 2 (final)
- **P2:** no new size check; the proposal states the target size of the protocol section (headroom about 2.5k chars under `OUT_WARN`).
- **P6:** the protocol section says to propose guards in text and not to add hooks by hand unless the user orders it; command lines join in the engine PR.
No dissent left.
