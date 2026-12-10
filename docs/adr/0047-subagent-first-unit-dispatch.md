# 0047: Same-CLI units run as in-session subagents by default

- **Status:** accepted 2026-12-10; amends [0046](0046-protocol-owns-orchestration.md)
- **Date:** 2026-12-10
- **Source:** decision of the user 2026-12-10 (best solution, not the cheap patch, for leads spawning Orca sessions for same-CLI units; "gọi subagent tiết kiệm hơn")

## Context

Under the `cheap` preset, an item lead's units (implementer, reviewer, thinker, researcher) resolved to `agy` columns, so nearly every unit became a separate Orca session even though `dispatch.md` `Route` already preferred an in-session subagent on the same CLI.
The owner flagged leads never calling subagents when the CLI matched: an in-session subagent shares the session's context and infrastructure, while an Orca session boots a full session with orchestration overhead (`inferred` from the routing texts; the owner's complaint is the witness).
With `prompts/pstack/models.md` configuring capable opencode models for every role, the `agy` columns no longer matched the cheap path.

## Decision

Unit dispatch is subagent-first:

- The `cheap` preset (default) resolves implementer, reviewer, thinker and researcher to the cell value `session`: this session's CLI, run as an in-session subagent. The `lead` column stays `claude` (an item lead remains its own Orca session per item, `dispatch.md` `Route`).
- `Route` keeps one exception: a role whose work the session's subagents cannot do never runs in-session. On `agy` pstack subagents are read-only (`prompts/pstack/models.md`), so a write role on an agy session is an Orca worker.
- Target CLI resolution order is unchanged (user-named, then preset column, then this session's CLI); the change is what the default preset's columns name.
- Escalation retries and mechanical follow-ups follow the same rule: in-session subagent when the implementer's CLI is the session's CLI, else an Orca worker (`prompts/pstack/orca.md`).

The read-only-subagent fact moves to `prompts/pstack/models.md` as model-data; `orca.md` and `dispatch.md` cite it.

## Consequences

- Cross-CLI Orca workers now appear only when the user names a CLI or preset, a role has no model for the session's CLI, or the read-only exception fires.
- Reporting for a subagent unit is the pstack bundled delegate flow (the subagent returns to the lead); `ask`/`worker_done` remain Orca-unit mechanics. Lead-side rules like "worker-start fails: report and stop" apply only to Orca units.
- The roles eval suite runs on `agy` sessions (`eval/suites/roles/suite.mjs`), where the read-only exception keeps unit routing unchanged; the suite exercises the Orca path only, and the subagent-first path has no automated role case until the suite gains a non-agy runner (tracked on backlog item `lbf-196-subagent-first-dispatch`).

## Alternatives considered

- **Reword the lead skill only:** the preset columns would still route units to `agy`; a wording patch cannot beat a resolution-table cause.
- **Make the lead column `session` too:** an agy dispatcher would then have no lead model (`-` cell); keeping `claude` avoids a broken edge for no extra cost.
- **Delete presets:** they still serve explicit cross-CLI runs (`cross-family`, `claude-only`) and user-named overrides.
