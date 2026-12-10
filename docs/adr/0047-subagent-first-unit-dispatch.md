# 0047: Same-CLI units run as in-session subagents

- **Status:** accepted 2026-12-10; amends [0046](0046-protocol-owns-orchestration.md)
- **Date:** 2026-12-10
- **Source:** decision of the user 2026-12-10 (leads spawned Orca sessions for same-CLI units; "gọi subagent tiết kiệm hơn")

## Context

An in-session subagent shares the session's context and infrastructure, while an Orca session boots a full session with orchestration overhead (`inferred` from the routing texts; the owner's complaint is the witness).
Leads started Orca workers for units whose target CLI was their own CLI.

## Decision

Dispatch follows the `Route` rule of `prompts/protocol/dispatch.md`:

- The role's CLI equals the dispatching session's CLI: run the unit as an in-session subagent.
- The role's CLI differs: run the unit as an Orca worker.
- No role exception: the rule applies to every CLI, `agy` included.
- Presets are unchanged and name real CLIs only. Under `cheap` (claude lead, agy workers) units stay Orca workers.
- Target CLI resolution order is unchanged (user-named, then preset column, then this session's CLI).
- Escalation retries and mechanical follow-ups follow the same rule (`prompts/pstack/orca.md`).

Examples: claude lead, claude implementer, agy reviewer: implementer subagent, reviewer Orca worker. All opencode: all subagents. opencode lead, agy workers: all Orca workers.

## Consequences

- Reporting for a subagent unit is the pstack bundled delegate flow (the subagent returns to the lead); `ask`/`worker_done` remain Orca-unit mechanics. Lead-side rules like "worker-start fails: report and stop" apply only to Orca units.
- An `agy` in-session subagent runs as `TypeName: "self"` on the session's own model (`invoke_subagent` takes only tier values), so the `agy` model cells apply to Orca workers; no `agy` lead exists today (the preset `lead` column is `claude`), so this limit has no current effect. Owner: `prompts/pstack/models.md`.
- The roles eval suite runs on `agy` sessions (`eval/suites/roles/suite.mjs`) and exercises the Orca path only; the same-CLI subagent path has no automated role case until the suite gains a non-agy runner (tracked on backlog item `lbf-196-subagent-first-dispatch`).

## Alternatives considered

- **New `session` preset cell, `cheap` switched to `session`:** rejected, it changes the preset definition the owner did not ask for; presets name CLIs.
- **Reword the lead skill only:** the `Route` rule needs one owner in `dispatch.md`; a wording patch in the lead skill would paraphrase it.
- **Keep an `agy` read-only exception:** rejected, the claim is false: a probe on agy 1.5.28 (2026-12-10) showed `TypeName: "self"` writes files and runs shell commands, and pstack 0.9.185 (the pinned version in `prompts/pstack/version`) `agy-tools.md:32` maps writing work to `self`.
- **Delete presets:** they still serve explicit cross-CLI runs (`cross-family`, `claude-only`) and user-named overrides.
