# 0045: Orchestrator picks per-unit effort; model stays fixed per role

- **Status:** accepted 2026-11-23
- **Date:** 2026-11-23
- **Source:** decision of the user 2026-11-23; [proposal](../proposals/2026-11-23-orchestrator-picks-model-tier.md); reverses the effort clause of [2026-11-22-orca-dispatch-design-proposal.md](../proposals/2026-11-22-orca-dispatch-design-proposal.md) (line 32)

## Context

`prompts/pstack/models.md` fixed the reasoning effort in each role's cell (claude `@level`, opencode `#variant`, agy name suffix), and `prompts/pstack/bank.md:9` plus `prompts/pstack/orca.md:11` forbade the agent from changing it. The owner found this too rigid: the orchestrator dispatched every unit at the cell's fixed variant without judging the unit, so routine work overpaid and hard work underpaid.

## Decision

- The orchestrator picks the effort per unit of work, starting from the `default effort` row in `prompts/pstack/models.md` (`medium`).
- Opencode is the exception: its default is the model's default variant, expressed by passing the bare `provider/model` with no `#variant` (glm variants are `low|high|max` only).
- The model stays the cell's fixed model per role. Per-unit model choice is out of scope for now.
- Every effort choice is recorded with its reason as one `DEFAULT:` bank backlog comment.
- Models cells hold the model only; the lint in `bin/entity/pstack-models.mjs` flags effort suffixes in role cells.

## Consequences

- Dispatch effort is agent-judged: an agent can spend more than the owner would on one unit. The default `medium`, the preset `cheap`, and the recorded reason bound this.
- `prompts/pstack/bank.md:9` and `prompts/pstack/orca.md:11` no longer forbid effort changes; poteto-mode's own "Match the model to the job" rule (SKILL.md:99) sets the adjustment scale.
- `bank setup` regenerates the three sheets with bare models and the `default effort: medium` line; a `bank setup` re-run after merge makes them live.
- Reversing back is a table edit plus a lint revert; no data migration.

## Alternatives considered

- **Keep effort locked in cells:** no code change, but the orchestrator cannot match effort to the job, which the owner rejected.
- **Per-unit model and effort:** rejected for now; the sheets give the parent no per-unit model menu, and the owner scoped this iteration to effort only.
