# 0050: Opencode default effort is `high`

- **Status:** accepted 2026-12-23
- **Date:** 2026-12-23
- **Source:** decision of the owner 2026-12-23 (LBF-349 ticket comment); revises the opencode exception in [ADR 0045](0045-orchestrator-picks-per-unit-effort.md)

## Context

ADR 0045 made opencode the exception among the three CLIs: its `default effort` cell in `prompts/pstack/models.md` was `-`, meaning the model's own default variant, expressed by passing the bare `provider/model` with no `#variant`. A probe on 2026-12-23 (opencode 2.6.6, `jet-general`, thinking tokens measured on 5 questions) found that for `jet-general/deepseek-v4p1-flash-1214` a bare call produced the same thinking-token counts as `#high` on all 5 questions, while for `glm-5p3` and `glm-5p3-flash` the probe could not settle which level a bare call runs (Z.ai's documentation states `max` for GLM-5.3; this record takes no position on what a bare `provider/model` call uses). A bare call therefore has no knowable starting level for the models this repo dispatches on, and the `-` cell gave the orchestrator nothing to start from.

## Decision

- The opencode `default effort` cell is `high`, passed as `provider/model#high`; claude and agy stay `medium`.
- The default only sets the starting level: the agent chooses freely within the CLI ladder (`low|high|max` on opencode) by the difficulty of the unit, without asking.
- The one-line `DEFAULT:` reason convention is kept for effort choices.
- No guard or check blocks a level.

## Consequences

- `bank setup` renders `default effort: high` and a `#high` default clause in the opencode sheet; a `bank setup` re-run after merge makes it live.
- A dispatched opencode model string now carries a `#variant`; the ledger and kanban store the model string verbatim (`shortenModel` only shortens known prefixes), so the name stays intact.
- Reversing is a one-cell table edit plus a `bank setup` re-run; no data migration.

## Alternatives considered

- **Keep the `-` cell (model's own default variant):** no change, but for the GLM models the repo dispatches the starting level is unknowable, and the probe showed it is not reliably `high` — routine units could silently run at a level the owner never chose.
- **Set `max` as the default:** rejected; the owner wants `high` as the starting level, with higher levels picked per unit.
- **Guard blocking a level:** rejected; the owner settled that no check blocks a level.
